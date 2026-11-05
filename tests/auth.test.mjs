import test from "node:test";
import assert from "node:assert/strict";
import { accountSubject } from "../server/auth.mjs";
import { createApp } from "../server/app.mjs";
import { requestRouter } from "../server/router.mjs";
import { database } from "../server/db.mjs";

test("verified Kakao identity works without email; anonymous, other providers and forged metadata do not", () => {
  assert.deepEqual(
    accountSubject({ id: "kakao-user", identities: [{ provider: "kakao" }] }),
    { subject: "kakao-user" },
  );
  for (const user of [
    null,
    {
      id: "anonymous",
      is_anonymous: true,
      identities: [{ provider: "kakao" }],
    },
    {
      id: "google",
      email_confirmed_at: "2026-11-05",
      identities: [{ provider: "google" }],
    },
    {
      id: "forged",
      user_metadata: { provider: "kakao", identities: [{ provider: "kakao" }] },
      identities: [{ provider: "email" }],
    },
  ])
    assert.throws(
      () => accountSubject(user),
      (error) => error.statusCode === 401 && error.code === "INVALID_PROOF",
    );
});

test("login config is ready only when Kakao is enabled and never hides a provider outage as ready", async (t) => {
  const store = database(":memory:");
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    store.db.close();
  });
  let enabled = false;
  globalThis.fetch = async () =>
    Response.json({ external: { kakao: enabled } });
  const app = await createApp({
    app: requestRouter(),
    store,
    files: {},
    production: false,
    devAuth: false,
    supabaseUrl: "https://auth.example",
    supabaseKey: "sb_publishable_test",
  });
  const config = () =>
    app.fetch(new Request("https://kkuro.example/api/auth/config"));
  assert.equal((await (await config()).json()).configured, false);
  enabled = true;
  const ready = await (await config()).json();
  assert.equal(ready.configured, true);
  assert.equal(ready.supabaseKey, "sb_publishable_test");
  globalThis.fetch = async () => {
    throw Error("Provider unavailable");
  };
  assert.equal((await config()).status, 503);
});
