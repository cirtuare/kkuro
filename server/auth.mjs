import { fail } from "./validation.mjs";

// 기본은 카카오 신원이 있는 Supabase 사용자만 받는다.
// utEmailLogin(UT 기간에만 켜는 환경변수)이 켜져 있으면, 관리자 키로 app_metadata.kkuro_ut=true 를 심은
// 이메일 사용자도 받는다. app_metadata 는 사용자가 쓸 수 없어서 공개 가입으로는 이 표식을 만들 수 없다.
export function accountSubject(user, { utEmailLogin = false } = {}) {
  const kakao = user?.identities?.some((i) => i.provider === "kakao");
  const ut =
    utEmailLogin &&
    user?.app_metadata?.kkuro_ut === true &&
    user?.identities?.some((i) => i.provider === "email");
  if (!user?.id || user.is_anonymous || !(kakao || ut))
    fail(401, "INVALID_PROOF", "카카오 로그인을 다시 진행해주세요.");
  return { subject: user.id };
}
