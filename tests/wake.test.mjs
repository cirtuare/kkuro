import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

// 알람이 요청 없이도 도는 비용을 줄이는 규칙: 일이 없으면 알람 없음, 주간 알림만 있으면 5분, 대기 항목이 있으면 1분
test("alarm wake: none when idle, 5 min for weekly-only, 1 min when work is queued", async (t) => {
  const { app, call, user } = await setup(t);
  assert.equal(app.jobs.nextWake(), null);
  const alice = await user("alice");
  const bob = await user("bob");
  assert.equal(app.jobs.nextWake(), null); // 가입만으로는 알람이 필요 없다
  await call("PATCH", "/me/preferences", { weeklyEnabled: true }, alice.cookie);
  const weekly = app.jobs.nextWake() - Date.now();
  assert.ok(weekly > 290000 && weekly <= 300000, `weekly ${weekly}`);
  // DM이 알림 대기열에 들어가면 1분 간격
  const r = await call(
    "POST",
    "/conversations",
    { recipientUserId: bob.id },
    alice.cookie,
  );
  const cid = r.json().conversation?.id ?? r.json().id;
  await call(
    "POST",
    `/conversations/${cid}/messages`,
    { text: "안녕", clientMessageId: crypto.randomUUID() },
    alice.cookie,
  );
  const busy = app.jobs.nextWake() - Date.now();
  assert.ok(busy > 50000 && busy <= 60000, `busy ${busy}`);
});
