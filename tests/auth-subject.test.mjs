import test from "node:test";
import assert from "node:assert/strict";
import { accountSubject } from "../server/auth.mjs";

const kakao = { id: "k1", identities: [{ provider: "kakao" }] };
const ut = (extra = {}) => ({
  id: "u1",
  email: "ut-1@example.com",
  app_metadata: { kkuro_ut: true },
  identities: [{ provider: "email" }],
  ...extra,
});
const rejects = (user, opts) =>
  assert.throws(
    () => accountSubject(user, opts),
    (e) => e.statusCode === 401 && e.code === "INVALID_PROOF",
  );

test("kakao users are accepted with or without the UT flag", () => {
  assert.deepEqual(accountSubject(kakao), { subject: "k1" });
  assert.deepEqual(accountSubject(kakao, { utEmailLogin: true }), {
    subject: "k1",
  });
});

test("email users are rejected by default and when the flag is off", () => {
  rejects(ut());
  rejects(ut(), { utEmailLogin: false });
});

test("with the UT flag, only admin-marked email users are accepted", () => {
  const on = { utEmailLogin: true };
  assert.deepEqual(accountSubject(ut(), on), { subject: "u1" });
  // 공개 가입으로 만든 이메일 사용자는 표식이 없어 거절
  rejects(ut({ app_metadata: {} }), on);
  rejects(ut({ app_metadata: { kkuro_ut: "true" } }), on);
  rejects(ut({ app_metadata: undefined }), on);
  // user_metadata 는 사용자가 직접 쓸 수 있으므로 표식으로 인정하지 않는다
  rejects(ut({ app_metadata: {}, user_metadata: { kkuro_ut: true } }), on);
  // 표식이 있어도 이메일 신원이 아니면 거절 (익명 포함)
  rejects(ut({ identities: [{ provider: "google" }] }), on);
  rejects(ut({ is_anonymous: true }), on);
  rejects(
    { app_metadata: { kkuro_ut: true }, identities: [{ provider: "email" }] },
    on,
  );
});

// /auth/config 가 UT 이메일 로그인 플래그를 그대로 알려 준다 (화면이 폼을 보일지 결정)
import { setup } from "./helpers.mjs";
for (const [flag, expected] of [
  [undefined, false],
  [false, false],
  [true, true],
]) {
  test(`/auth/config reports utEmailLogin=${expected} when the option is ${flag}`, async (t) => {
    const { call } = await setup(t, { utEmailLogin: flag });
    const r = await call("GET", "/auth/config");
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().utEmailLogin, expected);
  });
}
