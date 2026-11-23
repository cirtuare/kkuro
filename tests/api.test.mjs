import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLocalApp as createApp } from "../server/local-app.mjs";
import { setup, origin, png } from "./helpers.mjs";

test("identity proof, cookie flags, CSRF and private files", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const bob = await user("bob");
  assert.equal((await call("GET", "/me")).statusCode, 401);
  assert.equal(
    (
      await call("POST", "/auth/signup", {
        accountProof: "invalid",
        nickname: "bad",
      })
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await call("PATCH", "/me", { nickname: "forged" }, alice.cookie, {
        origin: "https://evil.invalid",
      })
    ).statusCode,
    403,
  );
  const login = await call("POST", "/auth/login", { accountProof: "alice" });
  assert.match(login.headers["set-cookie"], /HttpOnly; SameSite=Strict/);
  const source = await record(alice);
  assert.equal("schoolId" in alice, false);
  assert.equal("schoolId" in source, false);
  assert.equal(
    (
      await call(
        "PATCH",
        `/records/${source.id}/visibility`,
        { visibility: "school" },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/records",
        {
          uploadIds: source.uploadIds,
          activityDate: source.activityDate,
          moods: [],
        },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
  assert.equal(
    (await call("GET", `/records/${source.id}`, undefined, bob.cookie))
      .statusCode,
    404,
  );
  assert.equal(
    (await call("GET", `/assets/${source.uploadIds[0]}`, undefined, bob.cookie))
      .statusCode,
    404,
  );
  assert.equal(
    (await call("GET", "/feed", undefined, bob.cookie)).json().items.length,
    0,
  );
  await call("POST", "/auth/logout", {}, alice.cookie);
  assert.equal(
    (await call("GET", "/me", undefined, alice.cookie)).statusCode,
    401,
  );
});
test("upload verifies actual bytes, owner, size and repeated completion", async (t) => {
  const { call, user, photo } = await setup(t);
  const alice = await user("alice");
  const bob = await user("bob");
  const bad = await photo(alice, Buffer.from("<script>bad</script>"));
  assert.equal(bad.result.json().status, "failed");
  const good = await photo(alice);
  assert.equal(good.result.json().status, "ready");
  assert.equal(
    (
      await call("POST", `/uploads/${good.id}/complete`, {}, alice.cookie)
    ).json().status,
    "ready",
  );
  assert.equal(
    (await call("POST", `/uploads/${good.id}/complete`, {}, bob.cookie))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await call("PUT", `/uploads/${good.id}/content`, png, alice.cookie, {
        "content-type": "application/octet-stream",
      })
    ).statusCode,
    409,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/uploads",
        {
          purpose: "record_photo",
          filename: "huge",
          mimeType: "image/png",
          sizeBytes: 11 * 1024 * 1024,
        },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
});
test("record and artifact tags use one PATCH; omitted fields survive, [] clears, cross-owner tags rejected", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const other = await user("elsewhere");
  const tag = (
    await call("POST", "/tags", { name: "프로젝트" }, alice.cookie)
  ).json().tag;
  const tagAgain = (
    await call("POST", "/tags", { name: "프로젝트" }, alice.cookie)
  ).json().tag;
  assert.equal(tag.id, tagAgain.id);
  const foreign = (
    await call("POST", "/tags", { name: "다른사람" }, other.cookie)
  ).json().tag;
  let r = await record(alice, { tagIds: [tag.id] });
  let result = await call(
    "PATCH",
    `/records/${r.id}`,
    { caption: "수정한 이야기", expectedVersion: 0 },
    alice.cookie,
  );
  assert.equal(result.statusCode, 200, result.body);
  assert.deepEqual(result.json().record.tagIds, [tag.id]);
  result = await call(
    "PATCH",
    `/records/${r.id}`,
    { tagIds: [] },
    alice.cookie,
  );
  assert.equal(result.json().record.caption, "수정한 이야기");
  assert.deepEqual(result.json().record.tagIds, []);
  assert.equal(
    (
      await call(
        "PATCH",
        `/records/${r.id}`,
        { tagIds: [foreign.id] },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
  assert.equal(
    (await call("PATCH", `/records/${r.id}/tags`, { tagIds: [] }, alice.cookie))
      .statusCode,
    404,
  );
  const a = await call(
    "POST",
    "/artifacts",
    {
      title: "보고서",
      url: "https://example.com/report",
      activityDate: "2026-11-05",
      tagIds: [tag.id],
    },
    alice.cookie,
  );
  assert.equal(a.statusCode, 201, a.body);
  const a2 = await call(
    "PATCH",
    `/artifacts/${a.json().artifact.id}`,
    { tagIds: [] },
    alice.cookie,
  );
  assert.equal(a2.json().artifact.title, "보고서");
  assert.deepEqual(a2.json().artifact.tagIds, []);
  assert.equal(
    (
      await call(
        "POST",
        "/artifacts",
        {
          title: "잘못된 링크",
          url: "javascript:alert(1)",
          activityDate: "2026-11-05",
        },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
});
test("reroll swaps only the current question, has no cap, and rejects non-owners and old ids", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const r = await record(alice);
  const start = (
    await call("POST", "/reflection-sessions", { recordId: r.id }, alice.cookie)
  ).json();
  const url = `/reflection-sessions/${start.session.id}/reroll`;
  assert.equal((await call("POST", url, {}, bob.cookie)).statusCode, 404);
  let last = start.question;
  for (let i = 0; i < 8; i++) {
    const res = await call("POST", url, {}, alice.cookie);
    assert.equal(res.statusCode, 200, res.body);
    const q = res.json().question;
    assert.equal(q.id, last.id);
    assert.notEqual(q.text, last.text);
    last = q;
  }
  // 이전 질문 id로 보낸 답변은 막히지 않고, 같은 id의 새 질문에 답한다
  const answered = await call(
    "POST",
    `/reflection-sessions/${start.session.id}/answers`,
    { questionId: last.id, clientMessageId: randomUUID(), text: "답" },
    alice.cookie,
  );
  assert.equal(answered.statusCode, 201, answered.body);
  const next = answered.json().nextQuestion;
  const res = await call("POST", url, {}, alice.cookie);
  assert.equal(res.json().question.id, next.id);
  assert.equal(res.json().session.questions[0], last.text); // 답한 질문은 그대로
  // 끝난 회고는 다른 질문을 받을 수 없다
  await call(
    "PATCH",
    `/reflection-sessions/${start.session.id}`,
    { action: "finish" },
    alice.cookie,
  );
  assert.equal((await call("POST", url, {}, alice.cookie)).statusCode, 409);
});
test("reflection resend is idempotent, changed payload conflicts, answer and DM update together", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const r = await record(alice);
  const start = (
    await call("POST", "/reflection-sessions", { recordId: r.id }, alice.cookie)
  ).json();
  const key = randomUUID();
  const body = {
    questionId: start.question.id,
    clientMessageId: key,
    text: "내가 인터뷰 질문을 고쳤어.",
  };
  const a1 = await call(
    "POST",
    `/reflection-sessions/${start.session.id}/answers`,
    body,
    alice.cookie,
  );
  assert.equal(a1.statusCode, 201, a1.body);
  const a2 = await call(
    "POST",
    `/reflection-sessions/${start.session.id}/answers`,
    body,
    alice.cookie,
  );
  assert.deepEqual(a1.json(), a2.json());
  assert.equal(
    (
      await call(
        "POST",
        `/reflection-sessions/${start.session.id}/answers`,
        { ...body, text: "다른 답변" },
        alice.cookie,
      )
    ).statusCode,
    409,
  );
  const answer = a1.json().answer;
  await call(
    "PATCH",
    `/reflection-answers/${answer.id}`,
    { text: "친구와 질문지를 다듬었어." },
    alice.cookie,
  );
  const messages = (
    await call(
      "GET",
      `/conversations/kkuro-${alice.id}/messages`,
      undefined,
      alice.cookie,
    )
  ).json().items;
  assert.equal(messages.filter((m) => m.kindOfMessage === "answer").length, 1);
  assert.equal(
    messages.find((m) => m.kindOfMessage === "answer").text,
    "친구와 질문지를 다듬었어.",
  );
  await call("DELETE", `/records/${r.id}`, undefined, alice.cookie);
  assert.equal(
    (
      await call(
        "GET",
        `/evidence/${answer.evidenceId}`,
        undefined,
        alice.cookie,
      )
    ).json().evidence.sourceStatus,
    "unavailable",
  );
});
test("production rejects local demo auth and missing provider configuration", async () => {
  await assert.rejects(
    () => createApp({ production: true, devAuth: true }),
    /Production requires/,
  );
});
test("secret Supabase keys cannot be exposed through public config", async () => {
  const previous = process.env.SUPABASE_ANON_KEY;
  try {
    process.env.SUPABASE_ANON_KEY = "sb_secret_not-a-real-key";
    await assert.rejects(() => createApp({ production: false }), /public anon/);
  } finally {
    if (previous === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = previous;
  }
});

test("AI reflection is opt-in, checks ownership, saves three questions and never regenerates on reads or answers", async (t) => {
  const questions = [
    "어떤 질문을 먼저 바꿔봤어?",
    "네가 고른 표현은 뭐였어?",
    "다음 인터뷰에는 어떻게 물어보고 싶어?",
  ];
  const inputs = [];
  const { call, user, record } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      questions: async (source) => {
        inputs.push(source);
        return questions;
      },
    },
  });
  const alice = await user("alice");
  const bob = await user("bob");
  const source = await record(alice);
  const body = { recordId: source.id, mode: "ai" };
  assert.equal(
    (await call("POST", "/reflection-sessions", body, bob.cookie)).statusCode,
    404,
  );
  assert.equal(inputs.length, 0);
  const manual = await call(
    "POST",
    "/reflection-sessions",
    { recordId: source.id },
    alice.cookie,
  );
  assert.equal(manual.json().session.questionSource, "manual");
  assert.equal(inputs.length, 0);
  const generated = await call(
    "POST",
    "/reflection-sessions",
    body,
    alice.cookie,
  );
  assert.equal(generated.statusCode, 201, generated.body);
  assert.equal(generated.json().question.text, questions[0]);
  assert.equal(generated.json().session.questionSource, "ai");
  const { session, question } = generated.json();
  const answer = await call(
    "POST",
    `/reflection-sessions/${session.id}/answers`,
    {
      questionId: question.id,
      clientMessageId: randomUUID(),
      text: "질문을 더 구체적으로 바꿨어.",
    },
    alice.cookie,
  );
  assert.equal(answer.statusCode, 201, answer.body);
  assert.equal(answer.json().nextQuestion.text, questions[1]);
  const loaded = await call("GET", "/me/reflections", undefined, alice.cookie);
  assert.equal(
    loaded.json().sessions.find((s) => s.id === session.id).question.text,
    questions[1],
  );
  assert.equal(inputs.length, 1);
  for (let i = 0; i < 4; i++)
    assert.equal(
      (await call("POST", "/reflection-sessions", body, alice.cookie))
        .statusCode,
      201,
    );
  const limited = await call(
    "POST",
    "/reflection-sessions",
    body,
    alice.cookie,
  );
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.json().error.code, "AI_DAILY_LIMIT");
  assert.equal(inputs.length, 5);
  assert.equal(
    (await call("POST", "/reflection-sessions", {}, alice.cookie)).statusCode,
    201,
  );
});

test("concurrent AI starts do not double charge and changed records cannot receive stale questions", async (t) => {
  let finish;
  let started;
  const entered = new Promise((resolve) => {
    started = resolve;
  });
  const provider = new Promise((resolve) => {
    finish = resolve;
  });
  const { call, user, record } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      questions: () => {
        started();
        return provider;
      },
    },
  });
  const alice = await user("alice");
  const source = await record(alice);
  const body = { recordId: source.id, mode: "ai" };
  const pending = call("POST", "/reflection-sessions", body, alice.cookie);
  await entered;
  assert.equal(
    (await call("POST", "/reflection-sessions", body, alice.cookie)).json()
      .error.code,
    "AI_IN_PROGRESS",
  );
  await call(
    "PATCH",
    `/records/${source.id}`,
    { caption: "바뀐 기록" },
    alice.cookie,
  );
  finish(["질문 하나?", "질문 둘?", "질문 셋?"]);
  assert.equal((await pending).json().error.code, "RECORD_CHANGED");
  const loaded = await call("GET", "/me/reflections", undefined, alice.cookie);
  assert.equal(loaded.json().sessions.length, 0);
});

test("AI outages consume an attempt, create no partial session, and keep manual reflection working", async (t) => {
  let count = 0;
  const { call, user, record } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      questions: async () => {
        count++;
        throw Object.assign(Error("AI를 사용할 수 없어요."), {
          statusCode: 503,
          code: "AI_UNAVAILABLE",
        });
      },
    },
  });
  const alice = await user("alice");
  const source = await record(alice);
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await call(
          "POST",
          "/reflection-sessions",
          { recordId: source.id, mode: "ai" },
          alice.cookie,
        )
      ).statusCode,
      503,
    );
  assert.equal(
    (
      await call(
        "POST",
        "/reflection-sessions",
        { recordId: source.id, mode: "ai" },
        alice.cookie,
      )
    ).statusCode,
    429,
  );
  assert.equal(count, 5);
  assert.equal(
    (await call("GET", "/me/reflections", undefined, alice.cookie)).json()
      .sessions.length,
    0,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/reflection-sessions",
        { recordId: source.id },
        alice.cookie,
      )
    ).statusCode,
    201,
  );
});

test("AI reroll asks the model again with the record, beyond the daily start budget, and never duplicates another question of the session", async (t) => {
  let n = 0;
  const { call, user, record } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      // 첫 호출은 시작용, 이후엔 매번 새 질문 3개 (첫 질문은 직전과 같게 섞어 중복 필터 확인)
      questions: async () =>
        n++ === 0 ? ["a1", "a2", "a3"] : [`a1`, `n${n}-x`, `n${n}-y`],
    },
  });
  const alice = await user("alice");
  const source = await record(alice);
  const start = (
    await call(
      "POST",
      "/reflection-sessions",
      { recordId: source.id, mode: "ai" },
      alice.cookie,
    )
  ).json();
  const url = `/reflection-sessions/${start.session.id}/reroll`;
  let last = start.question.text;
  for (let i = 0; i < 7; i++) {
    const res = await call("POST", url, {}, alice.cookie);
    assert.equal(res.statusCode, 200, res.body);
    const text = res.json().question.text;
    assert.ok(!["a2", "a3"].includes(text), text); // 뒤 질문 자리와 겹치지 않음
    assert.notEqual(text, last);
    last = text;
  }
});
test("search filters by visibility and rejects unknown values", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const open = await record(alice),
    closed = await record(alice);
  const patched = await call(
    "PATCH",
    `/records/${open.id}/visibility`,
    { visibility: "participants" },
    alice.cookie,
  );
  assert.equal(patched.statusCode, 200, patched.body);
  const ids = async (v) =>
    (
      await call(
        "GET",
        `/search?kinds=record&visibility=${v}`,
        undefined,
        alice.cookie,
      )
    )
      .json()
      .items.map((s) => s.id);
  assert.deepEqual(await ids("participants"), [open.id]);
  assert.deepEqual(await ids("private"), [closed.id]);
  assert.equal(
    (await call("GET", "/search?visibility=all", undefined, alice.cookie))
      .statusCode,
    422,
  );
});
test("AI paths need explicit consent that can be revoked; manual paths never do", async (t) => {
  let calls = 0;
  const { call, user, record } = await setup(t, {
    noConsent: true,
    ai: {
      enabled: true,
      model: "test/model",
      questions: async () => (calls++, ["q1", "q2", "q3"]),
    },
  });
  const alice = await user("alice");
  const source = await record(alice);
  const ai = () =>
    call(
      "POST",
      "/reflection-sessions",
      { recordId: source.id, mode: "ai" },
      alice.cookie,
    );
  // 기본값은 미동의: AI는 막히고 모델은 호출되지 않는다
  assert.equal(
    (await call("GET", "/me/preferences", undefined, alice.cookie)).json()
      .preferences.aiConsent,
    false,
  );
  const blocked = await ai();
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.json().error.code, "AI_CONSENT_REQUIRED");
  assert.equal(calls, 0);
  // 직접 회고는 동의 없이 가능
  assert.equal(
    (
      await call(
        "POST",
        "/reflection-sessions",
        { recordId: source.id },
        alice.cookie,
      )
    ).statusCode,
    201,
  );
  // 동의 후 가능, 철회하면 다시 막힘
  await call("PATCH", "/me/preferences", { aiConsent: true }, alice.cookie);
  assert.equal((await ai()).statusCode, 201);
  assert.equal(calls, 1);
  await call("PATCH", "/me/preferences", { aiConsent: false }, alice.cookie);
  assert.equal((await ai()).statusCode, 403);
  assert.equal(calls, 1);
  // 잘못된 값은 거부
  assert.equal(
    (await call("PATCH", "/me/preferences", { aiConsent: "yes" }, alice.cookie))
      .statusCode,
    422,
  );
});
test("mood chips: free input up to 5, first one seeds the preset question, custom moods use the default question", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const source = await record(alice);
  const make = (moods) =>
    call(
      "POST",
      "/records",
      { uploadIds: source.uploadIds, activityDate: source.activityDate, moods },
      alice.cookie,
    );
  assert.equal((await make(undefined)).statusCode, 422);
  assert.equal((await make([])).statusCode, 422);
  assert.equal((await make(["가나다라마바사아자차카타파"])).statusCode, 422);
  assert.equal((await make(["a", "b", "c", "d", "e", "f"])).statusCode, 422);
  const ok = await make(["뿌듯해요", " 신남 ", "신남"]);
  assert.equal(ok.statusCode, 201, ok.body);
  const rec = ok.json().record;
  assert.deepEqual(rec.moods, ["뿌듯해요", "신남"]);
  assert.equal(rec.mood, "뿌듯해요");
  const start = (
    await call(
      "POST",
      "/reflection-sessions",
      { recordId: rec.id },
      alice.cookie,
    )
  ).json();
  assert.match(start.question.text, /뿌듯했구나/);
  // 프리셋이 아닌 첫 기분은 기본 첫 질문
  const custom = (await make(["신남"])).json().record;
  const plain = (
    await call(
      "POST",
      "/reflection-sessions",
      { recordId: custom.id },
      alice.cookie,
    )
  ).json();
  assert.match(plain.question.text, /그날 어떤 활동/);
});
test("project dashboard groups my records by tag, and a share link shows only the safe parts", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const tag = (
    await call("POST", "/tags", { name: "물길" }, alice.cookie)
  ).json().tag;
  const r = await record(alice, {
    caption: "첫 줄 제목\n본문은 공개되지 않는다",
    activityDate: "2020-01-01",
  });
  await call(
    "PATCH",
    `/records/${r.id}`,
    { tagIds: [tag.id], mood: "뿌듯해요" },
    alice.cookie,
  );
  const hidden = await record(alice, { caption: "태그 없는 기록" });
  const mine = (
    await call("GET", "/me/projects", undefined, alice.cookie)
  ).json().projects;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].tag.name, "물길");
  assert.equal(mine[0].count, 1);
  assert.deepEqual(mine[0].moods, { 뿌듯해요: 1 });
  assert.equal(mine[0].items[0].title, "첫 줄 제목");
  assert.match(mine[0].items[0].photo, /^\/api\/assets\//);
  assert.equal(mine[0].share, null);
  // 다른 사람의 기록·태그는 보이지 않고, 남의 태그로 공개 설정을 만들 수 없다
  assert.deepEqual(
    (await call("GET", "/me/projects", undefined, bob.cookie)).json().projects,
    [],
  );
  const put = (body, cookie = alice.cookie) =>
    call("PUT", `/me/projects/${tag.id}/share`, body, cookie);
  assert.equal((await put({ on: true }, bob.cookie)).statusCode, 404);
  assert.equal((await put({ on: "yes" })).statusCode, 422);
  // 설정만 바꾸고 공개는 꺼져 있으면 링크가 열리지 않는다
  const { token } = (await put({ showMoods: false })).json().share;
  assert.equal((await call("GET", `/p/${token}`)).statusCode, 404);
  assert.equal((await put({ on: true })).json().share.token, token);
  // 로그인 없이 공개 페이지를 본다: 제목·날짜·사진만, 본문·기록 id·(꺼 둔) 기분은 없다
  const open = await call("GET", `/p/${token}`);
  assert.equal(open.statusCode, 200);
  const pub = open.json();
  assert.equal(pub.owner.nickname, "alice");
  assert.equal(pub.project.tag.name, "물길");
  assert.equal(pub.project.items[0].title, "첫 줄 제목");
  assert.equal(pub.project.items[0].id, undefined);
  assert.equal(pub.project.items[0].mood, "");
  assert.deepEqual(pub.project.moods, {});
  assert.doesNotMatch(open.body, /본문은 공개되지/);
  const photo = pub.project.items[0].photo.replace(/^\/api/, "");
  assert.equal((await call("GET", photo)).statusCode, 200);
  // 기분 공개를 켜면 기분이 보인다
  await put({ showMoods: true });
  assert.deepEqual((await call("GET", `/p/${token}`)).json().project.moods, {
    뿌듯해요: 1,
  });
  // 프로젝트에 없는 사진은 공개 토큰으로 열리지 않는다
  assert.equal(
    (
      await call(
        "GET",
        `/assets/${hidden.uploadIds[0]}?project=${encodeURIComponent(token)}`,
      )
    ).statusCode,
    404,
  );
  // 기록을 숨기면 그 사진도 닫히고, 공개할 기록이 없으면 링크가 닫힌다
  await put({ hiddenIds: [r.id] });
  assert.equal((await call("GET", photo)).statusCode, 404);
  assert.equal((await call("GET", `/p/${token}`)).statusCode, 404);
  // 공개를 끄면 링크가 닫힌다
  await put({ hiddenIds: [], on: false });
  assert.equal((await call("GET", `/p/${token}`)).statusCode, 404);
  assert.equal((await call("GET", photo)).statusCode, 404);
});
