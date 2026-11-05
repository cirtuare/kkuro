import { id, now } from "./store.mjs";
import { fail } from "./validation.mjs";

export async function withAiBudget(store, user, run) {
  const { db } = store;
  const token = id(),
    day = now().slice(0, 10);
  store.transaction(() => {
    const pending = db
      .prepare("SELECT expiresAt FROM ai_reservations WHERE userId=?")
      .get(user.id);
    if (pending?.expiresAt > Date.now())
      fail(
        409,
        "AI_IN_PROGRESS",
        "AI가 작업 중이에요. 잠시 후 다시 시도해주세요.",
      );
    const used = db
      .prepare("SELECT attempts FROM ai_usage WHERE userId=? AND day=?")
      .get(user.id, day);
    if ((used?.attempts ?? 0) >= 5)
      fail(
        429,
        "AI_DAILY_LIMIT",
        "오늘의 AI 요청 5회를 모두 사용했어요. 직접 작성은 계속할 수 있어요.",
      );
    db.prepare(
      "INSERT INTO ai_usage(userId,day,attempts) VALUES(?,?,1) ON CONFLICT(userId,day) DO UPDATE SET attempts=attempts+1",
    ).run(user.id, day);
    db.prepare(
      "INSERT INTO ai_reservations VALUES(?,?,?) ON CONFLICT(userId) DO UPDATE SET token=excluded.token,expiresAt=excluded.expiresAt",
    ).run(user.id, token, Date.now() + 60000);
  });
  try {
    return await run();
  } finally {
    db.prepare("DELETE FROM ai_reservations WHERE userId=? AND token=?").run(
      user.id,
      token,
    );
  }
}
