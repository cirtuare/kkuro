import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("project friends: saving invites new friends to tagged records, new tagged records auto-invite and default to participants", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob"),
    carol = await user("elsewhere");
  const tag = (
    await call("POST", "/tags", { name: "동아리" }, alice.cookie)
  ).json().tag;
  const old = await record(alice, { tagIds: [tag.id] });
  await record(alice, {});
  const friends = (userIds, who = alice, id = tag.id) =>
    call("PUT", `/me/projects/${id}/friends`, { userIds }, who.cookie);
  const pending = async (who) =>
    (
      await call(
        "GET",
        "/me/collaborations?status=pending",
        undefined,
        who.cookie,
      )
    )
      .json()
      .items.map((c) => c.recordId)
      .sort();

  // owner only, unknown tag 404; unknown / blocked user rejected
  assert.equal((await friends([bob.id], bob)).statusCode, 404);
  assert.equal((await friends([bob.id], alice, "nope")).statusCode, 404);
  assert.equal(
    (await call("GET", `/me/projects/${tag.id}/friends`, undefined, bob.cookie))
      .statusCode,
    404,
  );
  assert.equal((await friends(["nobody"])).statusCode, 404);
  await call("PUT", `/blocks/${alice.id}`, {}, carol.cookie);
  assert.equal((await friends([carol.id])).statusCode, 404);
  assert.equal((await friends([alice.id])).statusCode, 404, "not yourself");

  const saved = await friends([bob.id]);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.deepEqual(
    saved.json().friends.map((f) => [f.id, f.nickname, !!f.handle]),
    [[bob.id, bob.nickname, true]],
  );
  assert.deepEqual(await pending(bob), [old.id]);
  assert.deepEqual(
    (
      await call(
        "GET",
        `/me/projects/${tag.id}/friends`,
        undefined,
        alice.cookie,
      )
    ).json().friends.length,
    1,
  );

  // new tagged record without visibility → participants + invite; explicit visibility kept
  const fresh = await record(alice, {
    tagIds: [tag.id],
    visibility: undefined,
  });
  assert.equal(fresh.visibility, "participants");
  const kept = await record(alice, { tagIds: [tag.id] });
  assert.equal(kept.visibility, "private");
  const plain = await record(alice, { visibility: undefined });
  assert.equal(plain.visibility, "private");
  assert.deepEqual(await pending(bob), [old.id, fresh.id, kept.id].sort());

  // removing a friend keeps existing invites; empty list is allowed
  assert.equal((await friends([])).statusCode, 200);
  assert.deepEqual(await pending(bob), [old.id, fresh.id, kept.id].sort());
});
