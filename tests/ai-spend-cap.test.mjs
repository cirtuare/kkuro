import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

// 사람마다·전체 AI 사용 예산(영구 누적, 마이크로달러)이 호출을 막고, 막힌 뒤에도 직접 작성·기록 모아보기 편지는 된다
const aiStub = (calls) => ({
  enabled: true,
  model: "test/model",
  questions: async () => (calls.n++, ["q1", "q2", "q3"]),
  letter: async () => (calls.n++, []),
});

async function reflect(call, who, recordId) {
  return call(
    "POST",
    "/reflection-sessions",
    { recordId, mode: "ai" },
    who.cookie,
  );
}

test("per-user cap blocks that user's AI only; manual reflection and others still work", async (t) => {
  const calls = { n: 0 };
  // 인당 47,000µ$: 회고 시작(1,000µ$)+편지 몫(45,000µ$)을 남기면 두 번까지, 세 번째는 거절
  const { call, user, record } = await setup(t, {
    noConsent: true, // 기록 저장 때 자동으로 시작되는 AI 회고가 예산을 쓰지 않게
    ai: aiStub(calls),
    aiCaps: { user: 47_000, total: 1_000_000 },
  });
  const alice = await user("alice"),
    bob = await user("bob");
  const a = [await record(alice), await record(alice), await record(alice)];
  const b = await record(bob);
  await call("PATCH", "/me/preferences", { aiConsent: true }, alice.cookie);
  await call("PATCH", "/me/preferences", { aiConsent: true }, bob.cookie);
  assert.equal((await reflect(call, alice, a[0].id)).statusCode, 201);
  assert.equal((await reflect(call, alice, a[1].id)).statusCode, 201);
  const blocked = await reflect(call, alice, a[2].id);
  assert.equal(blocked.statusCode, 429, blocked.body);
  assert.equal(blocked.json().error.code, "AI_USER_LIMIT");
  assert.equal(calls.n, 2, "막힌 호출은 모델에 가지 않는다");
  // 직접 회고는 계속 된다
  assert.equal(
    (
      await call(
        "POST",
        "/reflection-sessions",
        { recordId: a[2].id },
        alice.cookie,
      )
    ).statusCode,
    201,
  );
  // 다른 사람은 영향 없다
  assert.equal((await reflect(call, bob, b.id)).statusCode, 201);
});

test("total cap blocks everyone with AI_BUDGET_EXHAUSTED", async (t) => {
  const calls = { n: 0 };
  const { call, user, record } = await setup(t, {
    noConsent: true,
    ai: aiStub(calls),
    aiCaps: { user: 1_000_000, total: 1500 },
  });
  const alice = await user("alice"),
    bob = await user("bob");
  const ra = await record(alice),
    rb = await record(bob);
  for (const u of [alice, bob])
    await call("PATCH", "/me/preferences", { aiConsent: true }, u.cookie);
  assert.equal((await reflect(call, alice, ra.id)).statusCode, 201);
  const blocked = await reflect(call, bob, rb.id);
  assert.equal(blocked.statusCode, 503, blocked.body);
  assert.equal(blocked.json().error.code, "AI_BUDGET_EXHAUSTED");
  assert.equal(calls.n, 1);
});

test("a spent AI budget turns project letters into summary letters instead of failing", async (t) => {
  const calls = { n: 0 };
  const { app, call, user, record } = await setup(t, {
    ai: aiStub(calls),
    aiCaps: { user: 1_000, total: 1_000_000 }, // 편지 한 통(15,000µ$)도 못 쓴다
  });
  const alice = await user("alice");
  await call("PATCH", "/me/preferences", { aiConsent: true }, alice.cookie);
  const tag = (
    await call("POST", "/tags", { name: "물길" }, alice.cookie)
  ).json().tag;
  await record(alice, { tagIds: [tag.id], activityDate: "2026-11-02" });
  const done = await call(
    "POST",
    `/me/projects/${tag.id}/end`,
    {},
    alice.cookie,
  );
  assert.equal(done.statusCode, 201, done.body);
  await app.drain?.();
  const { letter } = (
    await call(
      "GET",
      `/letters/${done.json().letterId}`,
      undefined,
      alice.cookie,
    )
  ).json();
  assert.equal(letter.status, "ready");
  assert.equal(letter.generation, "summary");
  assert.equal(calls.n, 0);
});

test("a failed AI call gives its reserved budget back", async (t) => {
  let n = 0;
  const { call, user, record } = await setup(t, {
    noConsent: true,
    ai: {
      enabled: true,
      model: "test/model",
      questions: async () => {
        if (n++ < 2)
          throw Object.assign(Error("provider down"), { statusCode: 503 });
        return ["q1", "q2", "q3"];
      },
    },
    aiCaps: { user: 46_500, total: 1_000_000 }, // 환불이 없으면 첫 실패 한 번으로 한도에 걸린다
  });
  const alice = await user("alice");
  const rec = await record(alice);
  await call("PATCH", "/me/preferences", { aiConsent: true }, alice.cookie);
  assert.notEqual((await reflect(call, alice, rec.id)).statusCode, 201);
  assert.notEqual((await reflect(call, alice, rec.id)).statusCode, 201);
  assert.equal((await reflect(call, alice, rec.id)).statusCode, 201);
});

test("chat and questions leave room in the per-user cap for the letter", async (t) => {
  const calls = { n: 0 };
  // 회고 시작 1,000µ$ + 편지 몫 45,000µ$ 를 남겨야 한다 → 47,000µ$ 이면 두 번까지
  const { app, call, user, record } = await setup(t, {
    noConsent: true,
    ai: aiStub(calls),
    aiCaps: { user: 47_000, total: 1_000_000 },
  });
  const alice = await user("alice");
  const recs = [await record(alice), await record(alice), await record(alice)];
  await call("PATCH", "/me/preferences", { aiConsent: true }, alice.cookie);
  assert.equal((await reflect(call, alice, recs[0].id)).statusCode, 201);
  assert.equal((await reflect(call, alice, recs[1].id)).statusCode, 201);
  const blocked = await reflect(call, alice, recs[2].id);
  assert.equal(blocked.statusCode, 429, blocked.body);
  // 편지는 아직 AI 로 만들 수 있다
  const { aiRoom } = await import("../server/ai-budget.mjs");
  assert.equal(aiRoom(app.store, alice), true);
});

test("retrying a failed AI letter after the budget is spent builds a summary letter", async (t) => {
  let fail = true;
  const { app, call, user, record } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      questions: async () => ["q1", "q2", "q3"],
      letter: async () => {
        if (fail)
          throw Object.assign(Error("provider down"), { statusCode: 503 });
        return [];
      },
    },
  });
  const alice = await user("alice");
  const rec = await record(alice);
  const range = { from: rec.activityDate, to: rec.activityDate, mode: "ai" };
  const first = await call("POST", "/letters", range, alice.cookie);
  assert.equal(first.statusCode, 202, first.body);
  await app.drain();
  const get = async (id) =>
    (await call("GET", `/letters/${id}`, undefined, alice.cookie)).json()
      .letter;
  assert.equal((await get(first.json().letterId)).status, "failed");
  // 예산이 모두 소진된 상태에서 다시 만들기
  app.store.aiCaps = { user: 0, total: 0 };
  const retry = await call("POST", "/letters", range, alice.cookie);
  assert.equal(retry.statusCode, 202, retry.body);
  await app.drain();
  const done = await get(retry.json().letterId);
  assert.equal(done.status, "ready");
  assert.equal(done.generation, "summary");
});
