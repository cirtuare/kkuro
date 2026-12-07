import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("project tags: create, rename, duplicate, delete keeps records", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const make = async (name) =>
    (await call("POST", "/tags", { name }, alice.cookie)).json().tag;
  const a = await make("#동아리"),
    b = await make("전시");
  assert.equal(a.name, "동아리");
  const patch = (id, name, who = alice) =>
    call("PATCH", `/tags/${id}`, { name }, who.cookie);
  const renamed = await patch(a.id, "#밴드");
  assert.equal(renamed.statusCode, 200, renamed.body);
  assert.equal(renamed.json().tag.name, "밴드");
  assert.equal((await patch(a.id, "전시")).statusCode, 409);
  assert.equal((await patch(a.id, "  ")).statusCode, 422);
  assert.equal((await patch(a.id, "남의것", bob)).statusCode, 404);
  const list = (
    await call("GET", "/me/projects", undefined, alice.cookie)
  ).json();
  assert.deepEqual(list.projects.map((p) => p.tag.name).sort(), [
    "밴드",
    "전시",
  ]);

  const r = await record(alice, { tagIds: [a.id] });
  assert.equal(
    (await call("DELETE", `/tags/${a.id}`, undefined, bob.cookie)).statusCode,
    404,
  );
  assert.equal(
    (await call("DELETE", `/tags/${a.id}`, undefined, alice.cookie)).statusCode,
    204,
  );
  const kept = (
    await call("GET", `/records/${r.id}`, undefined, alice.cookie)
  ).json();
  assert.deepEqual(kept.record.tagIds ?? [], []);
  assert.deepEqual(
    (await call("GET", "/me/projects", undefined, alice.cookie))
      .json()
      .projects.map((p) => p.tag.id),
    [b.id],
  );
});

test("ending a project writes a project growth letter once; no public link remains", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice"),
    bob = await user("bob");
  const tag = (
    await call("POST", "/tags", { name: "물길" }, alice.cookie)
  ).json().tag;
  const other = (
    await call("POST", "/tags", { name: "동아리" }, alice.cookie)
  ).json().tag;
  const end = (id = tag.id, who = alice) =>
    call("POST", `/me/projects/${id}/end`, {}, who.cookie);
  // 기록이 없으면 422로 알려 주고 종료되지 않는다
  const none = await end();
  assert.equal(none.statusCode, 422);
  assert.match(none.json().error.message, /기록/);
  assert.equal(
    (await call("GET", "/me/projects", undefined, alice.cookie)).json()
      .projects[0].ended,
    false,
  );

  await record(alice, { tagIds: [tag.id], activityDate: "2026-11-02" });
  await record(alice, { tagIds: [tag.id], activityDate: "2026-11-09" });
  await record(alice, { activityDate: "2026-11-20", caption: "다른 기록" });
  assert.equal((await end(tag.id, bob)).statusCode, 404);
  const done = await end();
  assert.equal(done.statusCode, 201, done.body);
  const { letterId } = done.json();
  await app.drain?.();
  const { letter } = (
    await call("GET", `/letters/${letterId}`, undefined, alice.cookie)
  ).json();
  assert.equal(letter.title, "물길 프로젝트 성장 편지");
  assert.equal(letter.period, `project:${tag.id}`);
  assert.equal(letter.automatic, true);
  assert.equal(letter.status, "ready");
  assert.equal(letter.from, "2026-11-02");
  assert.equal(letter.to, "2026-11-09");
  assert.equal(letter.generation, "summary");
  // 그 태그의 기록만 근거다
  assert.ok(letter.blocks.length > 0);
  assert.ok(letter.blocks.length <= 2);

  const project = (
    await call("GET", "/me/projects", undefined, alice.cookie)
  ).json().projects[0];
  assert.equal(project.ended, true);
  assert.ok(project.endedAt);
  // 피드 칩·기록 폼이 읽는 /tags 도 종료 여부를 알려 줘야 한다 (진행 중인 태그는 false)
  const tags = (
    await call("GET", "/tags?limit=100", undefined, alice.cookie)
  ).json().items;
  assert.equal(tags.find((x) => x.id === tag.id).ended, true);
  assert.equal(tags.find((x) => x.id === other.id).ended, false);
  // 다시 종료하면 409, 편지는 하나뿐이고 월간 편지 계산에 섞이지 않는다
  assert.equal((await end()).statusCode, 409);
  const letters = (
    await call("GET", "/letters", undefined, alice.cookie)
  ).json().items;
  assert.equal(
    letters.filter((l) => l.period === `project:${tag.id}`).length,
    1,
  );

  // 공개 링크·공유·프로젝트 친구 쪽 공개 API는 없다
  for (const [method, path] of [
    ["GET", "/p/anything"],
    ["PUT", `/me/projects/${tag.id}/share`],
  ])
    assert.equal(
      (
        await call(
          method,
          path,
          method === "PUT" ? {} : undefined,
          alice.cookie,
        )
      ).statusCode,
      404,
    );
});

test("a project with only artifacts cannot be ended: the letter needs process records", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice");
  const tag = (
    await call("POST", "/tags", { name: "발표" }, alice.cookie)
  ).json().tag;
  const end = () =>
    call("POST", `/me/projects/${tag.id}/end`, {}, alice.cookie);
  const art = await call(
    "POST",
    "/artifacts",
    {
      title: "발표 자료",
      url: "https://example.com",
      activityDate: "2026-11-06",
      tagIds: [tag.id],
    },
    alice.cookie,
  );
  assert.equal(art.statusCode, 201, art.body);
  // 결과물만으로는 편지에 쓸 이야기가 없어 종료되지 않고, 이유를 알려 준다
  const none = await end();
  assert.equal(none.statusCode, 422, none.body);
  assert.match(none.json().error.message, /과정 기록/);
  assert.equal(
    (await call("GET", "/me/projects", undefined, alice.cookie)).json()
      .projects[0].ended,
    false,
  );
  // 과정 기록을 하나 남기면 종료되고, 결과물도 근거로 함께 들어간다
  await record(alice, { tagIds: [tag.id], activityDate: "2026-11-07" });
  const done = await end();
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
  assert.equal(letter.from, "2026-11-06");
});
