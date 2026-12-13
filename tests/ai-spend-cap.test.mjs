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
  // 인당 2,500µ$: 회고 시작(1,000µ$) 두 번까지, 세 번째는 거절
  const { call, user, record } = await setup(t, {
    noConsent: true, // 기록 저장 때 자동으로 시작되는 AI 회고가 예산을 쓰지 않게
    ai: aiStub(calls),
    aiCaps: { user: 2500, total: 1_000_000 },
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
