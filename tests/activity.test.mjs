import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setup, png } from "./helpers.mjs";

const gate = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const ok = (r, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};

test("activity: contracts cover preferences, profile photos, source filters, recovery", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  for (const patch of [
    { timezone: "wrong/zone" },
    { weekday: 7 },
    { localTime: "25:00" },
    { weeklyEnabled: "yes" },
  ])
    assert.equal(
      (await call("PATCH", "/me/preferences", patch, alice.cookie)).statusCode,
      422,
    );
  ok(
    await call(
      "PATCH",
      "/me/preferences",
      {
        weeklyEnabled: true,
        weekday: 3,
        localTime: "18:00",
        quietStart: null,
        quietEnd: null,
      },
      alice.cookie,
    ),
  );
  assert.equal(
    ok(await call("GET", "/me/preferences", undefined, bob.cookie)).preferences
      .weeklyEnabled,
    false,
  );
  const prepared = ok(
    await call(
      "POST",
      "/uploads",
      {
        purpose: "profile",
        filename: "me.png",
        mimeType: "image/png",
        sizeBytes: png.length,
      },
      alice.cookie,
    ),
    201,
  );
  assert.equal(
    (
      await call(
        "PUT",
        `/uploads/${prepared.uploadId}/content`,
        png,
        alice.cookie,
        { "content-type": "application/octet-stream" },
      )
    ).statusCode,
    204,
  );
  ok(
    await call(
      "POST",
      `/uploads/${prepared.uploadId}/complete`,
      {},
      alice.cookie,
    ),
  );
  const profile = ok(
    await call(
      "PATCH",
      "/me",
      { profileUploadId: prepared.uploadId },
      alice.cookie,
    ),
  );
  assert.ok(profile.user.profileImageUrl);
  assert.equal(
    (await call("GET", `/assets/${prepared.uploadId}`, undefined, bob.cookie))
      .statusCode,
    200,
  );
  await record(alice);
  for (const q of [
    "kinds=bogus",
    "from=2026-12-01&to=2026-01-01",
    "kind=bogus",
  ])
    assert.equal(
      (await call("GET", `/search?${q}`, undefined, alice.cookie)).statusCode,
      422,
    );
  assert.equal(
    (await call("POST", "/internal/notification-jobs", {}, alice.cookie))
      .statusCode,
    403,
  );
});

test("scheduled prompts respect timezone, quiet hours, pause, event deduplication and resume without duplicate messages", async (t) => {
  const { app, call, user, record } = await setup(t, {
    backgroundJobs: false,
    internalToken: "test-internal",
  });
  const alice = await user("alice");
  const r = await record(alice);
  await app.drain();
  const event = {
    eventId: "repeat-event",
    eventType: "record_created",
    recordId: r.id,
    recipientUserId: alice.id,
  };
  ok(
    await call(
      "PATCH",
      "/me/preferences",
      {
        weeklyEnabled: true,
        weekday: 3,
        localTime: "18:00",
        quietStart: "18:00",
        quietEnd: "20:00",
        timezone: "Asia/Seoul",
        pausedUntil: null,
      },
      alice.cookie,
    ),
  );
  const headers = { authorization: "Bearer test-internal" };
  const initial = ok(
    await call(
      "POST",
      "/internal/record-prompt-jobs",
      event,
      undefined,
      headers,
    ),
    202,
  );
  const repeat = ok(
    await call(
      "POST",
      "/internal/record-prompt-jobs",
      event,
      undefined,
      headers,
    ),
    202,
  );
  assert.equal(initial.jobId, repeat.jobId);
  await app.drain();
  const at = Date.parse("2026-11-12T10:00:00Z"); // Thursday 19:00 Seoul.
  app.jobs.tick(at);
  const p = app.store.get(`weekly:${alice.id}:2026-11-12`);
  assert.equal(p.status, "scheduled");
  app.jobs.tick(at + 2 * 3600000);
  const delivered = app.store.get(p.id);
  assert.equal(delivered.status, "delivered");
  app.jobs.tick(at + 2 * 3600000);
  assert.equal(
    app.store.list("message").filter((m) => m.promptId === p.id).length,
    1,
  );
  ok(
    await call(
      "PATCH",
      `/prompts/${p.id}`,
      { action: "snooze", resumeAt: "2030-01-01T04:00:00Z" },
      alice.cookie,
    ),
  );
  app.jobs.tick(Date.parse("2030-01-01T05:00:00Z"));
  assert.equal(
    app.store.get(p.id).deliveredMessageId,
    delivered.deliveredMessageId,
  );
  const session = ok(
    await call(
      "POST",
      "/reflection-sessions",
      { promptId: p.id },
      alice.cookie,
    ),
    201,
  );
  assert.equal(
    ok(
      await call(
        "POST",
        "/reflection-sessions",
        { promptId: p.id },
        alice.cookie,
      ),
      201,
    ).session.id,
    session.session.id,
  );
  assert.equal(
    (await call("PATCH", `/prompts/${p.id}`, { action: "skip" }, alice.cookie))
      .statusCode,
    409,
  );
  ok(
    await call(
      "PATCH",
      "/me/preferences",
      { pausedUntil: "2032-01-01T00:00:00Z" },
      alice.cookie,
    ),
  );
  app.jobs.tick(Date.parse("2031-01-02T12:00:00Z"));
  assert.equal(app.store.get(`weekly:${alice.id}:2031-01-02`), null);
});

test("growth letters save one DM card and mask lost evidence", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const r = await record(alice, {
    visibility: "participants",
    caption: "함께 실험했다",
  });
  await call(
    "POST",
    `/records/${r.id}/collaborations`,
    { userIds: [bob.id] },
    alice.cookie,
  );
  await call(
    "PATCH",
    `/records/${r.id}/collaborations/me`,
    { action: "accept" },
    bob.cookie,
  );
  const l = ok(
    await call(
      "POST",
      "/letters",
      { from: "2026-11-01", to: today(), mode: "summary" },
      bob.cookie,
    ),
    202,
  );
  await app.drain();
  const ready = ok(
    await call("GET", `/letters/${l.letterId}`, undefined, bob.cookie),
  ).letter;
  assert.equal(ready.status, "ready");
  assert.ok(ready.blocks[0].text.includes("함께 실험했다"));
  await app.jobs.run(Date.now() + 200000);
  assert.equal(
    app.store.list("message").filter((m) => m.letterId === l.letterId).length,
    1,
  );
  assert.equal(
    ok(await call("GET", "/letters", undefined, bob.cookie)).items[0].blocks,
    undefined,
  );
  await call(
    "PATCH",
    `/records/${r.id}/collaborations/me`,
    { action: "leave" },
    bob.cookie,
  );
  const lost = ok(
    await call("GET", `/letters/${l.letterId}`, undefined, bob.cookie),
  );
  assert.equal(lost.letter.blocks[0].text, "");
  assert.equal(lost.renderedSections.length, 0);
});

test("account closure requires matching proof, revokes sessions and shares immediately and retries durable cleanup", async (t) => {
  let deletes = 0;
  const { app, call, user, record } = await setup(t, {
    deleteIdentity: async (subject) => {
      assert.equal(subject, "alice");
      deletes++;
      if (deletes === 1) throw Error("offline");
    },
  });
  const alice = await user("alice"),
    bob = await user("bob"),
    r = await record(alice);
  assert.equal(
    (
      await call(
        "DELETE",
        "/me",
        { confirm: true, accountProof: "bob" },
        alice.cookie,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await call(
        "DELETE",
        "/me",
        { confirm: false, accountProof: "alice" },
        alice.cookie,
      )
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await call(
        "DELETE",
        "/me",
        { confirm: true, accountProof: "alice" },
        alice.cookie,
      )
    ).statusCode,
    202,
  );
  await app.drain();
  assert.equal(
    (await call("GET", "/me", undefined, alice.cookie)).statusCode,
    401,
  );
  assert.equal(
    (await call("GET", `/assets/${r.uploadIds[0]}`, undefined, bob.cookie))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await call("POST", "/auth/signup", {
        nickname: "again",
        accountProof: "alice",
      })
    ).statusCode,
    409,
  );
  assert.equal(
    app.store.list("job").find((j) => j.task === "cleanup").status,
    "queued",
  );
  await app.jobs.run(Date.now() + 120000);
  assert.equal(deletes, 2);
  assert.equal(
    app.store.list("job").find((j) => j.task === "cleanup").status,
    "ready",
  );
  assert.equal(
    ok(await call("GET", `/users?q=${alice.handle}`, undefined, bob.cookie))
      .items.length,
    0,
  );
});

test("removing a source deletes unused files but preserves files attached to another source", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice"),
    r = await record(alice);
  const second = ok(
    await call(
      "POST",
      "/records",
      {
        uploadIds: r.uploadIds,
        activityDate: r.activityDate,
        moods: ["신남"],
      },
      alice.cookie,
    ),
    201,
  ).record;
  assert.equal(
    (await call("DELETE", `/records/${r.id}`, undefined, alice.cookie))
      .statusCode,
    204,
  );
  await app.drain();
  assert.equal(
    (await call("GET", `/assets/${r.uploadIds[0]}`, undefined, alice.cookie))
      .statusCode,
    200,
  );
  assert.equal(
    (await call("DELETE", `/records/${second.id}`, undefined, alice.cookie))
      .statusCode,
    204,
  );
  await app.drain();
  assert.equal(
    (await call("GET", `/assets/${r.uploadIds[0]}`, undefined, alice.cookie))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/records",
        {
          uploadIds: r.uploadIds,
          activityDate: r.activityDate,
          moods: ["신남"],
        },
        alice.cookie,
      )
    ).statusCode,
    404,
  );
  assert.ok(
    app.store
      .list("job")
      .some((j) => j.task === "cleanup" && j.status === "ready"),
  );
});

// 답변에는 활동일이 없어 만든 날(오늘)이 기준이므로 기간 끝은 항상 오늘로 둔다 (고정 날짜는 달이 바뀌면 깨진다)
const today = () => new Date().toISOString().slice(0, 10);
test("letter blocks and evidence carry the question an answer responded to, and drop it when the answer is gone", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const r = await record(alice, { caption: "회의 사진" });
  ok(
    await call("PATCH", `/records/${r.id}`, { mood: "힘들어요" }, alice.cookie),
    200,
  );
  const start = ok(
    await call(
      "POST",
      "/reflection-sessions",
      { recordId: r.id },
      alice.cookie,
    ),
    201,
  );
  const questionText = start.question.text;
  assert.ok(questionText);
  const answered = ok(
    await call(
      "POST",
      `/reflection-sessions/${start.session.id}/answers`,
      {
        questionId: start.question.id,
        clientMessageId: randomUUID(),
        text: "내가 일정을 맡아서 정리했다",
      },
      alice.cookie,
    ),
    201,
  );
  const letter = ok(
    await call(
      "POST",
      "/letters",
      { from: "2026-11-01", to: today(), mode: "summary" },
      alice.cookie,
    ),
    202,
  );
  await app.drain();
  // 처음 열기 전에는 읽지 않은 편지, 열면 seenAt이 생긴다 (홈의 새 편지 표시)
  const unread = (
    ok(await call("GET", "/letters", undefined, alice.cookie)).items ?? []
  ).find((l) => l.id === letter.letterId);
  assert.equal(unread.status, "ready");
  assert.equal(unread.seenAt, undefined);
  const ready = ok(
    await call("GET", `/letters/${letter.letterId}`, undefined, alice.cookie),
  ).letter;
  assert.ok(ready.seenAt);
  // 편지 기간에 고른 감정 횟수 (U31)
  assert.deepEqual(ready.moods, { 힘들어요: 1 });
  assert.ok(
    ok(await call("GET", "/letters", undefined, alice.cookie)).items.find(
      (l) => l.id === letter.letterId,
    ).seenAt,
  );
  const block = ready.blocks.find((b) => b.text.includes("일정을 맡아서"));
  assert.ok(block, JSON.stringify(ready.blocks));
  assert.deepEqual(block.questions, [questionText]);
  // blocks without an answer behind them have no question
  for (const b of ready.blocks.filter((x) => x !== block))
    assert.deepEqual(b.questions, []);
  // saving the letter back never stores the extra field
  const saved = ok(
    await call(
      "PATCH",
      `/letters/${letter.letterId}`,
      { blocks: ready.blocks.map(({ id, text }) => ({ id, text })) },
      alice.cookie,
    ),
  ).letter;
  assert.ok(saved.blocks.every((b) => Array.isArray(b.questions)));
  const evidenceId = answered.answer.evidenceId;
  assert.equal(
    ok(await call("GET", `/evidence/${evidenceId}`, undefined, alice.cookie))
      .question,
    questionText,
  );
  // a record has no question
  assert.equal(
    ok(await call("GET", `/evidence/${r.evidenceId}`, undefined, alice.cookie))
      .question,
    undefined,
  );
  // someone else cannot read the evidence at all
  assert.notEqual(
    (await call("GET", `/evidence/${evidenceId}`, undefined, bob.cookie))
      .statusCode,
    200,
  );
  // deleting the answer removes its question from the letter
  assert.equal(
    (
      await call(
        "DELETE",
        `/reflection-answers/${answered.answer.id}`,
        undefined,
        alice.cookie,
      )
    ).statusCode,
    204,
  );
  const after = ok(
    await call("GET", `/letters/${letter.letterId}`, undefined, alice.cookie),
  ).letter;
  assert.ok(after.blocks.every((b) => !b.questions.includes(questionText)));
});
