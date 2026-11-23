import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("record chips and project tag: moods/skills validate, one tag only, ended project rejected", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice");
  const tag = async (name) =>
    (await call("POST", "/tags", { name }, alice.cookie)).json().tag;
  const [a, b] = [await tag("동아리"), await tag("공모전")];
  const r = await record(alice, {
    moods: ["신남", "막막해요"],
    skills: ["요리"],
  });
  assert.deepEqual(
    [r.moods, r.mood, r.skills],
    [["신남", "막막해요"], "신남", ["요리"]],
  );
  const patch = (body) => call("PATCH", `/records/${r.id}`, body, alice.cookie);
  assert.equal((await patch({ moods: [] })).statusCode, 422);
  assert.equal((await patch({ tagIds: [a.id, b.id] })).statusCode, 422);
  assert.equal((await patch({ tagIds: [a.id] })).statusCode, 200);
  // 종료된 프로젝트: 새로 붙이면 409, 이미 붙은 기록의 다른 수정은 허용
  try {
    app.store.db.exec("ALTER TABLE tags ADD COLUMN endedAt TEXT");
  } catch {
    // projects 브랜치가 이미 컬럼을 만든 경우
  }
  app.store.db
    .prepare("UPDATE tags SET endedAt=? WHERE id=?")
    .run("2026-11-01", a.id);
  const second = await record(alice);
  const res = await call(
    "PATCH",
    `/records/${second.id}`,
    { tagIds: [a.id] },
    alice.cookie,
  );
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "PROJECT_ENDED");
  assert.equal((await patch({ caption: "수정" })).statusCode, 200);
  assert.equal((await patch({ tagIds: [b.id] })).statusCode, 200);
});

test("friend tags: friendIds replace the set, auto-accept, DM record card, auto visibility, removal revokes", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob"),
    carol = await user("elsewhere");
  const get = (who, id) => call("GET", `/records/${id}`, undefined, who.cookie);
  const patch = (id, body) =>
    call("PATCH", `/records/${id}`, body, alice.cookie);
  const cards = async (who) =>
    (await call("GET", "/conversations", undefined, who.cookie))
      .json()
      .items.filter((c) => c.conversation.kind === "human");

  // 친구 없이 만들면 비공개, 클라이언트가 보낸 visibility는 무시
  const solo = await record(alice, { friendIds: [] });
  assert.equal(solo.visibility, "private");
  const forced = (
    await call(
      "PATCH",
      `/records/${solo.id}`,
      { visibility: "participants" },
      alice.cookie,
    )
  ).json().record;
  assert.equal(forced.visibility, "private");
  assert.equal((await get(bob, solo.id)).statusCode, 404);

  // 친구 태그: 자동 수락, 자동 열람, DM 카드(recordId), 알림 읽음 수
  const r = await record(alice, { friendIds: [bob.id] });
  assert.equal(r.visibility, "participants");
  assert.equal((await get(bob, r.id)).statusCode, 200);
  assert.deepEqual(
    (await get(alice, r.id)).json().participants.map((p) => p.id),
    [bob.id],
  );
  const [dm] = await cards(bob);
  assert.equal(dm.unreadCount, 1);
  assert.equal(dm.lastMessage.recordId, r.id);
  assert.equal(dm.lastMessage.senderId, alice.id);
  assert.equal(dm.lastMessage.record.id, r.id);
  const read = await call(
    "PUT",
    `/conversations/${dm.id}/read`,
    { lastReadMessageId: dm.lastMessage.id },
    bob.cookie,
  );
  assert.equal(read.json().unreadCount, 0);

  // 전체 교체: bob 빠지고 carol 들어옴. 생략하면 유지. 같은 친구를 다시 보내도 카드는 한 번만
  const swap = await patch(r.id, { friendIds: [carol.id] });
  assert.equal(swap.statusCode, 200, swap.body);
  assert.equal((await get(bob, r.id)).statusCode, 404);
  assert.equal((await get(carol, r.id)).statusCode, 200);
  assert.equal((await cards(carol))[0].lastMessage.recordId, r.id);
  await patch(r.id, { caption: "수정" });
  await patch(r.id, { friendIds: [carol.id] });
  assert.equal((await get(carol, r.id)).statusCode, 200);
  assert.equal(
    (
      await call(
        "GET",
        `/conversations/${(await cards(carol))[0].id}/messages`,
        undefined,
        carol.cookie,
      )
    ).json().items.length,
    1,
  );

  // 모두 빼면 비공개로 돌아간다
  const none = await patch(r.id, { friendIds: [] });
  assert.equal(none.json().record.visibility, "private");
  assert.equal((await get(carol, r.id)).statusCode, 404);

  // 내 친구가 아닌 대상: 본인·없는 사용자·차단한 사용자는 거부
  await call("PUT", `/blocks/${alice.id}`, {}, carol.cookie);
  for (const id of [alice.id, "nobody", carol.id]) {
    const bad = await patch(r.id, { friendIds: [id] });
    assert.equal(bad.statusCode, 404, id);
    assert.equal(bad.json().error.code, "USER_UNAVAILABLE");
  }
  assert.equal((await patch(r.id, { friendIds: "x" })).statusCode, 422);
  assert.equal(
    (
      await patch(r.id, {
        friendIds: Array(21)
          .fill("a")
          .map((v, i) => v + i),
      })
    ).statusCode,
    422,
  );
});
