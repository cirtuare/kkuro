import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setup } from "./helpers.mjs";

const json = (r, code = 200) => {
  assert.equal(r.statusCode, code, r.body);
  return r.json();
};

test("saving a record starts its reflection in the project chat; 3 answers end it with a kkuro comment", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const bob = await user("bob");
  const tag = json(
    await call("POST", "/tags", { name: "캡스톤" }, alice.cookie),
    201,
  ).tag;
  const r = await record(alice, { tagIds: [tag.id] });
  assert.equal(r.reflectionDone, false);
  const chat = `kkuro-${alice.id}:${tag.id}`;
  // 세션이 자동으로 열리고 첫 질문이 프로젝트 채팅에 올라와 있다
  const { sessions } = json(
    await call("GET", "/me/reflections", undefined, alice.cookie),
  );
  const session = sessions.find((s) => s.recordId === r.id);
  assert.equal(session.tagId, tag.id);
  assert.equal(session.status, "active");
  let msgs = json(
    await call(
      "GET",
      `/conversations/${chat}/messages`,
      undefined,
      alice.cookie,
    ),
  );
  assert.equal(msgs.conversation.projectId, tag.id);
  assert.equal(msgs.items.length, 1);
  // 전체 채팅에는 섞이지 않는다
  assert.equal(
    json(
      await call(
        "GET",
        `/conversations/kkuro-${alice.id}/messages`,
        undefined,
        alice.cookie,
      ),
    ).items.length,
    0,
  );
  // 남의 프로젝트 채팅·없는 프로젝트 채팅은 열 수 없다
  assert.equal(
    (
      await call(
        "GET",
        `/conversations/${chat}/messages`,
        undefined,
        bob.cookie,
      )
    ).statusCode,
    404,
  );
  // Inbox: 전체 꾸로 + 대화가 있는 프로젝트 채팅
  const rows = json(
    await call("GET", "/conversations", undefined, alice.cookie),
  ).items;
  const row = rows.find((x) => x.id === chat);
  assert.equal(row.conversation.title, "꾸로 · 캡스톤");
  assert.equal(row.conversation.projectId, tag.id);
  assert.ok(row.lastMessage.text);
  assert.ok(rows.some((x) => x.id === `kkuro-${alice.id}`));
  // 빠져나왔다가 '이 기록 돌아보기'로 다시 들어와도 같은 세션
  json(
    await call(
      "PATCH",
      `/reflection-sessions/${session.id}`,
      { action: "finish" },
      alice.cookie,
    ),
  );
  const again = json(
    await call(
      "POST",
      "/reflection-sessions",
      { recordId: r.id },
      alice.cookie,
    ),
    201,
  );
  assert.equal(again.session.id, session.id);
  assert.equal(again.session.status, "active");
  assert.equal(again.conversationId, chat);
  // 3번 답하면 끝
  let question = again.question;
  for (let i = 0; i < 3; i++) {
    assert.ok(question, `question ${i}`);
    const res = json(
      await call(
        "POST",
        `/reflection-sessions/${session.id}/answers`,
        {
          questionId: question.id,
          clientMessageId: randomUUID(),
          text: `답 ${i}`,
        },
        alice.cookie,
      ),
      201,
    );
    question = res.nextQuestion;
  }
  assert.equal(question, null);
  assert.equal(
    json(await call("GET", `/records/${r.id}`, undefined, alice.cookie)).record
      .reflectionDone,
    true,
  );
  // 마무리 댓글은 "꾸로"가 단 것으로 보이고 고치거나 지우거나 신고할 수 없다
  const comments = json(
    await call("GET", `/records/${r.id}/comments`, undefined, alice.cookie),
  ).items;
  assert.equal(comments.length, 1);
  assert.equal(comments[0].author.nickname, "꾸로");
  assert.notEqual(comments[0].ownerId, alice.id);
  const cid = comments[0].id;
  assert.equal(
    (await call("PATCH", `/comments/${cid}`, { text: "바꿈" }, alice.cookie))
      .statusCode,
    403,
  );
  assert.equal(
    (await call("DELETE", `/comments/${cid}`, undefined, alice.cookie))
      .statusCode,
    403,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/reports",
        { targetType: "comment", targetId: cid, reason: "싫어요" },
        alice.cookie,
      )
    ).statusCode,
    403,
  );
  // 끝난 뒤 다시 들어와도 더 묻지 않고 댓글도 늘지 않는다
  const done = json(
    await call(
      "POST",
      "/reflection-sessions",
      { recordId: r.id },
      alice.cookie,
    ),
    201,
  );
  assert.equal(done.question, null);
  assert.equal(done.session.status, "completed");
  assert.equal(
    json(
      await call("GET", `/records/${r.id}/comments`, undefined, alice.cookie),
    ).items.length,
    1,
  );
  // 회고 답변은 검색에 나오지 않는다
  assert.equal(
    json(
      await call(
        "GET",
        "/search?q=" + encodeURIComponent("답"),
        undefined,
        alice.cookie,
      ),
    ).items.length,
    0,
  );
  // 프로젝트 채팅에도 자유 메시지를 보낼 수 있고 꾸로가 답한다
  const sent = json(
    await call(
      "POST",
      `/conversations/${chat}/messages`,
      { text: "안녕", clientMessageId: randomUUID() },
      alice.cookie,
    ),
    201,
  );
  assert.equal(sent.message.conversationId, chat);
  msgs = json(
    await call(
      "GET",
      `/conversations/${chat}/messages`,
      undefined,
      alice.cookie,
    ),
  );
  assert.ok(
    msgs.items.some((m) => m.sender === "kkuro" && m.kindOfMessage === "text"),
  );
});

test("records without a project use the overall kkuro chat, and skipping also counts toward the 3 questions", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const r = await record(alice);
  const overall = `kkuro-${alice.id}`;
  assert.equal(
    json(
      await call(
        "GET",
        `/conversations/${overall}/messages`,
        undefined,
        alice.cookie,
      ),
    ).items.length,
    1,
  );
  const { sessions } = json(
    await call("GET", "/me/reflections", undefined, alice.cookie),
  );
  let s = sessions.find((x) => x.recordId === r.id);
  assert.equal(s.tagId, null);
  for (let i = 0; i < 3; i++) {
    const res = json(
      await call(
        "PATCH",
        `/reflection-sessions/${s.id}`,
        { action: "skip_question", questionId: (s.question ?? {}).id },
        alice.cookie,
      ),
    );
    s = { ...res.session, question: res.question };
  }
  assert.equal(
    json(await call("GET", `/records/${r.id}`, undefined, alice.cookie)).record
      .reflectionDone,
    true,
  );
});

async function finishThree(call, user, r) {
  const { sessions } = json(
    await call("GET", "/me/reflections", undefined, user.cookie),
  );
  const session = sessions.find((s) => s.recordId === r.id);
  let q = session.question;
  for (let i = 0; i < 3; i++) {
    q = json(
      await call(
        "POST",
        `/reflection-sessions/${session.id}/answers`,
        { questionId: q.id, clientMessageId: randomUUID(), text: `답 ${i}` },
        user.cookie,
      ),
      201,
    ).nextQuestion;
  }
  return json(
    await call("GET", `/records/${r.id}/comments`, undefined, user.cookie),
  ).items;
}

test("closing comment is written by AI, falls back to the fixed text without consent or on failure", async (t) => {
  const seen = [];
  let down = false;
  const { call, user, record } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      closing: async (input) => {
        seen.push(input);
        if (down) throw Error("down");
        return "질문을 고른 네 선택이 멋졌어. 다음에도 남겨줘!";
      },
    },
  });
  const alice = await user("alice");
  const comments = await finishThree(call, alice, await record(alice));
  assert.equal(comments.length, 1);
  assert.equal(
    comments[0].text,
    "질문을 고른 네 선택이 멋졌어. 다음에도 남겨줘!",
  );
  assert.equal(comments[0].author.nickname, "꾸로");
  assert.equal(seen.length, 1);
  assert.deepEqual(
    seen[0].qa.map((x) => x.answer),
    ["답 0", "답 1", "답 2"],
  );
  // AI 실패: 고정 문구가 그대로 남는다
  down = true;
  const failed = await finishThree(call, alice, await record(alice));
  assert.match(failed[0].text, /세 가지 질문에 모두 답해줘서/);
  // 동의하지 않은 사용자는 AI를 부르지 않는다
  down = false;
  const before = seen.length;
  const bob = await user("bob");
  await call("PATCH", "/me/preferences", { aiConsent: false }, bob.cookie);
  const plain = await finishThree(call, bob, await record(bob));
  assert.match(plain[0].text, /세 가지 질문에 모두 답해줘서/);
  assert.equal(seen.length, before); // 동의하지 않은 bob은 AI를 부르지 않는다
});

async function sessionOf(call, user, r) {
  const { sessions } = json(
    await call("GET", "/me/reflections", undefined, user.cookie),
  );
  return sessions.find((s) => s.recordId === r.id);
}
const answer = async (call, user, s, q, text) =>
  json(
    await call(
      "POST",
      `/reflection-sessions/${s.id}/answers`,
      { questionId: q.id, clientMessageId: randomUUID(), text },
      user.cookie,
    ),
    201,
  );

test("fixed questions do not echo mood tags", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const r = await record(alice, { moods: ["뿌듯해요"] });
  const q = (await sessionOf(call, alice, r)).question;
  assert.doesNotMatch(q.text, /뿌듯/);
});

test("AI follow-up replaces the next question after each answer, once per question", async (t) => {
  const seen = [];
  let down = false;
  const { call, user, record, app } = await setup(t, {
    ai: {
      enabled: true,
      model: "test/model",
      followup: async (input) => {
        seen.push(input);
        if (down) throw Error("down");
        return `AI 질문 ${input.index}`;
      },
      closing: async () => "마무리!",
    },
  });
  const alice = await user("alice");
  const r = await record(alice);
  // 첫 질문은 저장 응답 뒤에 비동기로 바뀐다
  await app.drain?.();
  let s = await sessionOf(call, alice, r);
  assert.equal(s.question.text, "AI 질문 0");
  assert.equal(seen[0].index, 0);
  assert.deepEqual(seen[0].qa, []);
  // 답하면 응답의 다음 질문이 이미 AI 문구다
  let res = await answer(call, alice, s, s.question, "고양이가 앉았어");
  assert.equal(res.nextQuestion.text, "AI 질문 1");
  assert.equal(seen[1].index, 1);
  assert.equal(seen[1].qa[0].answer, "고양이가 앉았어");
  s = await sessionOf(call, alice, r);
  assert.equal(s.question.text, "AI 질문 1");
  // 실패하면 고정 질문 유지
  down = true;
  res = await answer(call, alice, s, s.question, "내가 발표했어");
  assert.match(res.nextQuestion.text, /바꿔볼래/);
  assert.equal(seen.length, 3);
  // 같은 질문은 다시 시도하지 않는다
  down = false;
  await sessionOf(call, alice, r);
  assert.equal(seen.length, 3);
  res = await answer(call, alice, s, res.nextQuestion, "끝");
  assert.equal(res.nextQuestion, null);
  assert.equal(seen.length, 3); // 3번째 답 뒤에는 더 만들지 않는다
});

test("no AI follow-up without consent", async (t) => {
  let calls = 0;
  const { call, user, record, app } = await setup(t, {
    noConsent: true,
    ai: {
      enabled: true,
      model: "test/model",
      followup: async () => (calls++, "AI 질문"),
    },
  });
  const bob = await user("bob");
  const r = await record(bob);
  await app.drain?.();
  const s = await sessionOf(call, bob, r);
  assert.match(s.question.text, /한 장면으로/);
  const res = await answer(call, bob, s, s.question, "답");
  assert.match(res.nextQuestion.text, /나 덕분이다/);
  assert.equal(calls, 0);
});
