import { fail } from "./validation.mjs";

export function accountSubject(user) {
  if (
    !user?.id ||
    user.is_anonymous ||
    !user.identities?.some((identity) => identity.provider === "kakao")
  )
    fail(401, "INVALID_PROOF", "카카오 로그인을 다시 진행해주세요.");
  return { subject: user.id };
}
