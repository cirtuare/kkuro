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
