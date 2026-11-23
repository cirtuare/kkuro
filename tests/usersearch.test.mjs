import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("user search: exact @id or 2+ char name, handle first, excludes self and blocked", async (t) => {
  const { call, user } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob"),
    carol = await user("elsewhere");
  const find = async (q, who = alice) =>
    (
      await call(
        "GET",
        `/users?q=${encodeURIComponent(q)}`,
        undefined,
        who.cookie,
      )
    ).json().items;
  const ids = async (q, who) => (await find(q, who)).map((u) => u.id);

  const [hit] = await find("@" + bob.handle);
  assert.deepEqual(
    { id: hit.id, nickname: hit.nickname, handle: hit.handle },
    { id: bob.id, nickname: "bob", handle: bob.handle },
  );
  assert.deepEqual(await ids("BO"), [bob.id], "case-insensitive name prefix");
  assert.deepEqual(await ids("lsew"), [carol.id], "name contains");
  assert.deepEqual(await ids("b"), [], "1-char name query browses nothing");
  assert.deepEqual(await ids("@bob"), [], "leading @ searches @id only");
  assert.deepEqual(await ids("alice"), [], "cannot find yourself");

  // carol renames to bob's @id: the exact @id match sorts before the name match
  await call("PATCH", "/me", { nickname: bob.handle }, carol.cookie);
  assert.deepEqual(await ids(bob.handle), [bob.id, carol.id]);

  await call("PUT", `/blocks/${alice.id}`, {}, bob.cookie);
  assert.deepEqual(await ids("bob"), [], "blocked (by them) hidden");
  assert.deepEqual(await ids("alice", bob), [], "blocked (by me) hidden");
});
