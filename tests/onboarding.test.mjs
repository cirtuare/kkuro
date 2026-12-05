import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setup } from "./helpers.mjs";

const json = (r, code = 200) => {
  assert.equal(r.statusCode, code, r.body);
  return r.json();
};

test("accounts without onboarding state start at the first tutorial step", async (t) => {
  const { call, user } = await setup(t);
  const alice = await user("alice");
  const state = json(
    await call("GET", "/me/onboarding", undefined, alice.cookie),
  );
  assert.equal(state.enabled, true);
  assert.equal(state.status, "active");
  assert.equal(state.step, "project");
  assert.equal(state.answerCount, 0);
  assert.deepEqual(state.seenGuides, []);
  assert.equal(
    json(await call("GET", "/me/onboarding", undefined, alice.cookie)).step,
    "project",
  );
});

test("first project advances the tutorial from project to start, and cannot be skipped", async (t) => {
  const { call, user } = await setup(t);
  const alice = await user("alice");
  const stage = (step) =>
    call("PATCH", "/me/onboarding", { action: "stage", step }, alice.cookie);
  assert.equal(
    json(await call("GET", "/me/onboarding", undefined, alice.cookie)).step,
    "project",
  );
  for (const step of ["start", "photo", "save"])
    assert.equal((await stage(step)).statusCode, 409);
  json(await call("POST", "/tags", { name: "인터뷰연습" }, alice.cookie), 201);
  assert.equal(
    json(await call("GET", "/me/onboarding", undefined, alice.cookie)).step,
    "start",
  );
  assert.equal(json(await stage("photo")).step, "photo");
  // 이후 프로젝트를 더 만들어도 단계는 그대로
  json(await call("POST", "/tags", { name: "동아리" }, alice.cookie), 201);
  assert.equal(
    json(await call("GET", "/me/onboarding", undefined, alice.cookie)).step,
    "photo",
  );
});

test("accounts that already have a project start at the start step", async (t) => {
  const { call, user } = await setup(t);
  const alice = await user("alice");
  json(await call("POST", "/tags", { name: "인터뷰연습" }, alice.cookie), 201);
  const state = json(
    await call("GET", "/me/onboarding", undefined, alice.cookie),
  );
  assert.equal(state.status, "active");
  assert.equal(state.step, "start");
});

test("tutorial validates steps, persists a photo, and completes after three answers", async (t) => {
  const { call, user, photo } = await setup(t);
  const alice = await user("alice");
  const other = await user("bob");
  for (const u of [alice, other])
    json(await call("POST", "/tags", { name: "수업" }, u.cookie), 201);
  json(
    await call(
      "PATCH",
      "/me/onboarding",
      { action: "stage", step: "photo" },
      alice.cookie,
    ),
  );
  assert.equal(
    (
      await call(
        "PATCH",
        "/me/onboarding",
        { action: "stage", step: "save" },
        alice.cookie,
      )
    ).statusCode,
    409,
  );
  const image = await photo(alice);
  assert.equal(image.result.json().status, "ready");
  const mood = json(
    await call(
      "PATCH",
      "/me/onboarding",
      { action: "stage", step: "mood", uploadId: image.id },
      alice.cookie,
    ),
  );
  assert.equal(mood.uploadId, image.id);
  json(
    await call(
      "PATCH",
      "/me/onboarding",
      { action: "stage", step: "photo" },
      other.cookie,
    ),
  );
  assert.equal(
    (
      await call(
        "PATCH",
        "/me/onboarding",
        { action: "stage", step: "mood", uploadId: image.id },
        other.cookie,
      )
    ).statusCode,
    404,
  );
  json(
    await call(
      "PATCH",
      "/me/onboarding",
      { action: "stage", step: "save" },
      alice.cookie,
    ),
  );
  const attemptId = randomUUID();
  json(
    await call(
      "PATCH",
      "/me/onboarding",
      { action: "prepareRecord", attemptId },
      alice.cookie,
    ),
  );
  const recordBody = {
    uploadIds: [image.id],
    activityDate: "2026-11-24",
    moods: ["뿌듯해요"],
    onboardingAttemptId: attemptId,
  };
  assert.equal(
    (await call("POST", "/records", { ...recordBody, moods: [] }, alice.cookie))
      .statusCode,
    422,
  );
  const created = json(
    await call("POST", "/records", recordBody, alice.cookie),
    201,
  );
  const recordId = created.record.id;
  assert.equal(
    json(await call("POST", "/records", recordBody, alice.cookie), 201).record
      .id,
    recordId,
  );
  let state = json(
    await call("GET", "/me/onboarding", undefined, alice.cookie),
  );
  assert.equal(state.step, "reflect");
  assert.equal(state.recordId, recordId);
  assert.ok(state.sessionId);
  const sessionId = state.sessionId;
  json(
    await call(
      "POST",
      "/reflection-sessions",
      { recordId, mode: "manual" },
      alice.cookie,
    ),
    201,
  );
  state = json(await call("GET", "/me/onboarding", undefined, alice.cookie));
  assert.equal(state.step, "answer");
  for (let i = 0; i < 3; i++) {
    const refused = await call(
      "PATCH",
      `/reflection-sessions/${sessionId}`,
      { action: i === 0 ? "finish" : "skip_question", questionId: "ignored" },
      alice.cookie,
    );
    assert.equal(refused.statusCode, 403);
    const { sessions } = json(
      await call("GET", "/me/reflections", undefined, alice.cookie),
    );
    const session = sessions.find((s) => s.id === sessionId);
    assert.ok(session.question);
    json(
      await call(
        "POST",
        `/reflection-sessions/${sessionId}/answers`,
        {
          questionId: session.question.id,
          clientMessageId: randomUUID(),
          text: `회고 답변 ${i + 1}`,
        },
        alice.cookie,
      ),
      201,
    );
    state = json(await call("GET", "/me/onboarding", undefined, alice.cookie));
    assert.equal(state.answerCount, i + 1);
  }
  assert.equal(state.status, "complete");
  assert.equal(state.step, "complete");
  assert.deepEqual(state.seenGuides, ["overall-chat"]);
  const comments = json(
    await call("GET", `/records/${recordId}/comments`, undefined, alice.cookie),
  );
  assert.ok(comments.items.some((c) => c.system));
  const dismissed = json(
    await call(
      "PATCH",
      "/me/onboarding",
      { action: "dismissGuide", guideId: "letters" },
      alice.cookie,
    ),
  );
  assert.ok(dismissed.seenGuides.includes("letters"));
});

test("emergency enforcement switch disables onboarding without creating a state", async (t) => {
  const { call, user } = await setup(t, { onboardingEnabled: false });
  const alice = await user("alice");
  assert.deepEqual(
    json(await call("GET", "/me/onboarding", undefined, alice.cookie)),
    { enabled: false, status: "disabled" },
  );
  assert.equal(
    (
      await call(
        "PATCH",
        "/me/onboarding",
        { action: "stage", step: "photo" },
        alice.cookie,
      )
    ).statusCode,
    200,
  );
});

test("accounts that already have a record skip the tutorial and can keep recording", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  await record(alice); // 온보딩 도입 전부터 쓰던 계정
  const state = json(
    await call("GET", "/me/onboarding", undefined, alice.cookie),
  );
  assert.equal(state.status, "complete");
  assert.equal(state.step, "complete");
  await record(alice); // 일반 기록 저장이 막히지 않는다
  // 기록이 없는 새 계정은 그대로 튜토리얼을 시작한다
  const bob = await user("bob");
  assert.equal(
    json(await call("GET", "/me/onboarding", undefined, bob.cookie)).status,
    "active",
  );
});

test("save step can step back to mood once (reload lost the mood), but not other steps back, and not after the record exists", async (t) => {
  const { call, user, photo } = await setup(t);
  const alice = await user("alice");
  json(await call("POST", "/tags", { name: "수업" }, alice.cookie), 201);
  const stage = (body) =>
    call("PATCH", "/me/onboarding", { action: "stage", ...body }, alice.cookie);
  json(await stage({ step: "photo" }));
  const image = await photo(alice);
  json(await stage({ step: "mood", uploadId: image.id }));
  const saved = json(await stage({ step: "save" }));
  assert.equal(saved.recordGuideIndex, 0);
  // 저장 단계 → 기분 단계로 되돌리면 안내 순서가 처음으로 돌아간다
  const back = json(await stage({ step: "mood" }));
  assert.equal(back.step, "mood");
  assert.equal(back.recordGuideIndex, null);
  // 기분을 다시 고르면 저장 단계로 다시 간다
  assert.equal(json(await stage({ step: "save" })).step, "save");
  // 그 밖의 뒷걸음질은 여전히 막는다
  assert.equal((await stage({ step: "photo" })).statusCode, 409);
});
