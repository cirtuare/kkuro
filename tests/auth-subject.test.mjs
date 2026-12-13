import test from "node:test";
import assert from "node:assert/strict";
import { accountSubject } from "../server/auth.mjs";

const rejects = (user) =>
  assert.throws(
    () => accountSubject(user),
    (e) => e.statusCode === 401 && e.code === "INVALID_PROOF",
  );

test("only Kakao-identity users are accepted as account proof", () => {
  assert.deepEqual(
    accountSubject({ id: "k1", identities: [{ provider: "kakao" }] }),
    { subject: "k1" },
  );
  // 이메일·구글 등 다른 신원, 익명, id 없음은 모두 거절
  rejects({ id: "u1", identities: [{ provider: "email" }] });
  rejects({ id: "u1", identities: [{ provider: "google" }] });
  rejects({
    id: "u1",
    is_anonymous: true,
    identities: [{ provider: "kakao" }],
  });
  rejects({ identities: [{ provider: "kakao" }] });
  rejects(undefined);
});
