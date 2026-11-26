import test from "node:test";
import assert from "node:assert/strict";
import { letterSchedule } from "../server/activity.mjs";
import { setup } from "./helpers.mjs";

test("letterSchedule: 말일·15일·오늘이 도착일·월말 경계·2월·연말", () => {
  const s = (day, today) => letterSchedule(day, today);
  assert.deepEqual(s(0, "2026-11-26"), {
    letterDay: 0,
    nextAt: "2026-11-30",
    daysLeft: 4,
  });
  // 오늘이 도착일이면 0, 하루 지나면 다음 달
  assert.equal(s(15, "2026-11-15").daysLeft, 0);
  assert.equal(s(15, "2026-11-15").nextAt, "2026-11-15");
  assert.equal(s(15, "2026-11-16").nextAt, "2026-12-15");
  assert.equal(s(15, "2026-11-16").daysLeft, 29);
  // 말일은 달마다 다르다: 2월(평년·윤년), 월말 당일, 연말 → 다음 해 1월 말일
  assert.equal(s(0, "2027-02-10").nextAt, "2027-02-28");
  assert.equal(s(0, "2028-02-10").nextAt, "2028-02-29");
  assert.equal(s(0, "2026-10-31").daysLeft, 0);
  assert.equal(s(0, "2026-12-31").nextAt, "2026-12-31");
  assert.deepEqual(s(15, "2026-12-20"), {
    letterDay: 15,
    nextAt: "2027-01-15",
    daysLeft: 26,
  });
  assert.equal(s(28, "2027-02-01").daysLeft, 27);
});

test("GET /letters returns schedule from the user's letterDay", async (t) => {
  const { call, user } = await setup(t);
  const alice = await user("alice");
  const get = async () =>
    (await call("GET", "/letters?hidden=false", undefined, alice.cookie)).json()
      .schedule;
  let sc = await get();
  assert.equal(sc.letterDay, 0);
  assert.match(sc.nextAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Number.isInteger(sc.daysLeft) && sc.daysLeft >= 0);
  await call("PATCH", "/me/preferences", { letterDay: 15 }, alice.cookie);
  sc = await get();
  assert.equal(sc.letterDay, 15);
  assert.equal(sc.nextAt.slice(8), "15");
  assert.ok(sc.daysLeft >= 0 && sc.daysLeft <= 31);
});
