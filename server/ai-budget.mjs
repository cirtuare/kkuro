import { id, now } from "./store.mjs";
import { fail } from "./validation.mjs";

// AI로 글이 나가는 모든 경로의 단일 관문: 동의(설정에서 철회 가능) 없이는 호출하지 않는다.
// 작업이 백그라운드로 도는 경로(편지·초안)는 요청 시점에도 한 번 확인해 동의 창이 뜨게 한다.
export function requireAiConsent(store, user) {
  if (store.get(`preferences:${user.id}`)?.aiConsent !== true)
    fail(
      403,
      "AI_CONSENT_REQUIRED",
      "AI를 쓰려면 먼저 동의가 필요해요. 직접 작성은 계속할 수 있어요.",
    );
}
// AI 사용 예산: 영구 누적(마이크로달러, $1 = 1,000,000). 호출 한 번의 비용은 종류별 추정치를 미리 잡는다.
// 진짜 하드 스톱은 OpenRouter 키의 크레딧 한도이고, 이 값은 한 사람이 전체를 소진하지 못하게 하는 앱 쪽 선이다.
// ponytail: 실제 토큰 사용량 대신 추정치(편지 > 대화 > 질문 순). 실측이 필요해지면 응답의 usage 를 합산한다.
export const AI_CAPS = { user: 150_000, total: 3_000_000 };
const LETTER_COST = 15_000;
const ALL = "*";
const spentOf = (db, key) =>
  db.prepare("SELECT micro FROM ai_spend WHERE userId=?").get(key)?.micro ?? 0;
// keep: 이 호출 뒤에도 사람당 한도에 남겨 둘 몫(편지 몫). 대화·질문이 편지 예산까지 쓰지 않게 한다
export function assertAiRoom(store, user, cost = LETTER_COST, keep = 0) {
  const caps = store.aiCaps ?? AI_CAPS,
    { db } = store;
  if (spentOf(db, ALL) + cost > caps.total)
    fail(
      503,
      "AI_BUDGET_EXHAUSTED",
      "AI 사용 예산을 모두 사용했어요. 직접 작성은 계속할 수 있어요.",
    );
  if (spentOf(db, user.id) + cost + keep > caps.user)
    fail(
      429,
      "AI_USER_LIMIT",
      "AI 사용 한도를 모두 사용했어요. 직접 작성은 계속할 수 있어요.",
    );
}
export function aiRoom(store, user, cost = LETTER_COST) {
  try {
    assertAiRoom(store, user, cost);
    return true;
  } catch {
    return false;
  }
}
// scope/limit: separate daily counter (e.g. DM chat) so it does not eat letter/reflection quota
export async function withAiBudget(
  store,
  user,
  run,
  { scope = "", limit = 5, cost = LETTER_COST } = {},
) {
  requireAiConsent(store, user);
  const { db } = store;
  const token = id(),
    day = scope + now().slice(0, 10);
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
    if ((used?.attempts ?? 0) >= limit)
      fail(
        429,
        "AI_DAILY_LIMIT",
        "오늘의 AI 요청 한도를 모두 사용했어요. 직접 작성은 계속할 수 있어요.",
      );
    assertAiRoom(store, user, cost, cost === LETTER_COST ? 0 : LETTER_COST * 3);
    db.prepare(
      "INSERT INTO ai_usage(userId,day,attempts) VALUES(?,?,1) ON CONFLICT(userId,day) DO UPDATE SET attempts=attempts+1",
    ).run(user.id, day);
    for (const key of [user.id, ALL])
      db.prepare(
        "INSERT INTO ai_spend(userId,micro) VALUES(?,?) ON CONFLICT(userId) DO UPDATE SET micro=micro+excluded.micro",
      ).run(key, cost);
    db.prepare(
      "INSERT INTO ai_reservations VALUES(?,?,?) ON CONFLICT(userId) DO UPDATE SET token=excluded.token,expiresAt=excluded.expiresAt",
    ).run(user.id, token, Date.now() + 60000);
  });
  try {
    return await run();
  } catch (e) {
    // 실패한 호출은 비용이 들지 않았으니 미리 잡은 몫을 돌려준다(하루 시도 횟수는 그대로 차감)
    store.transaction(() => {
      for (const key of [user.id, ALL])
        db.prepare(
          "UPDATE ai_spend SET micro=MAX(0,micro-?) WHERE userId=?",
        ).run(cost, key);
    });
    throw e;
  } finally {
    db.prepare("DELETE FROM ai_reservations WHERE userId=? AND token=?").run(
      user.id,
      token,
    );
  }
}
