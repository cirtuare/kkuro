import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

const at = (day) => Date.parse(`${day}T12:00:00+09:00`); // Asia/Seoul 기본 시간대

test("monthly letter: due on the chosen day (말일 by default), once per month, bundles since the last one", async (t) => {
  const { app, call, user, record } = await setup(t);
  const alice = await user("alice");
  for (const letterDay of [29, -1, "5", 1.5])
    assert.equal(
      (await call("PATCH", "/me/preferences", { letterDay }, alice.cookie))
        .statusCode,
      422,
    );
  assert.equal(
    (await call("GET", "/me/preferences", undefined, alice.cookie)).json()
      .preferences.letterDay,
    0,
  );
  const monthly = (day) => app.jobs.monthly({ id: alice.id }, at(day));

  await record(alice, { activityDate: "2026-10-05" });
  // 10월 말일 전: 지난 마감(9/30)까지는 기록이 없으니 만들지 않는다
  assert.equal(monthly("2026-10-30"), null);
  const october = monthly("2026-10-31");
  assert.equal(october.from, "1970-01-01");
  assert.equal(october.to, "2026-10-31");
  assert.equal(october.period, "2026-10");
  assert.equal(october.automatic, true);
  assert.equal(october.mode, "summary");
  // 같은 달에는 한 번만, 다음 마감 전까지도 다시 만들지 않는다
  assert.equal(monthly("2026-10-31"), null);
  assert.equal(monthly("2026-11-05"), null);
  await app.drain();
  assert.ok(
    app.store
      .list("message")
      .some(
        (m) =>
          m.letterId === october.id && m.conversationId === `kkuro-${alice.id}`,
      ),
  );

  // 정한 날을 바꾸면 그날까지, 지난 편지 다음 날부터 묶는다
  await record(alice, { activityDate: "2026-11-10" });
  assert.equal(
    (await call("PATCH", "/me/preferences", { letterDay: 15 }, alice.cookie))
      .statusCode,
    200,
  );
  const november = monthly("2026-11-20");
  assert.equal(november.from, "2026-11-01");
  assert.equal(november.to, "2026-11-15");
  assert.equal(november.period, "2026-11");

  // 기록이 없는 기간은 건너뛰고, 다음 편지가 그 기간까지 이어서 묶는다
  await call("PATCH", "/me/preferences", { letterDay: 0 }, alice.cookie);
  assert.equal(monthly("2026-12-31"), null);
  await record(alice, { activityDate: "2027-01-10" });
  const february = monthly("2027-02-28");
  assert.equal(february.from, "2026-11-16");
  assert.equal(february.to, "2027-02-28");
  assert.equal(february.period, "2027-02");
});
