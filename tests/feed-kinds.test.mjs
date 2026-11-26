import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("feed mixes records and artifacts, filters by kinds and tagIds, hides private items from others", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const feed = async (who, query = "") =>
    (await call("GET", `/feed${query}`, undefined, who.cookie)).json().items;
  const tag = (
    await call("POST", "/tags", { name: "동아리" }, alice.cookie)
  ).json().tag;
  const rec = await record(alice, { tagIds: [tag.id] });
  const art = (
    await call(
      "POST",
      "/artifacts",
      {
        title: "발표 자료",
        url: "https://example.com",
        activityDate: "2026-11-06",
      },
      alice.cookie,
    )
  ).json().artifact;
  const kinds = async (q) => (await feed(alice, q)).map((s) => s.kind).sort();
  assert.deepEqual(await kinds(""), ["artifact", "record"]);
  assert.deepEqual(await kinds("?kinds=record"), ["record"]);
  assert.deepEqual(await kinds("?kinds=artifact"), ["artifact"]);
  assert.deepEqual(await kinds("?kinds=record,artifact"), [
    "artifact",
    "record",
  ]);
  assert.equal(
    (await call("GET", "/feed?kinds=nope", undefined, alice.cookie)).statusCode,
    422,
  );
  assert.deepEqual(
    (await feed(alice, `?tagIds=${tag.id}`)).map((s) => s.id),
    [rec.id],
  );
  assert.deepEqual(await feed(bob), []);
  assert.ok(art.id);
});
