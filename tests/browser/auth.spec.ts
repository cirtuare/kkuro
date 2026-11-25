import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";

const authUrl = "https://kkuro-auth.example";
const user = { id: "test-user", nickname: "꾸로 친구", bio: "" };

test("Kakao PKCE overrides default consent scopes and signs up without email or profile, clearing credentials and URL", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/auth/config", (route) =>
    route.fulfill({
      json: {
        configured: true,
        devAuth: false,
        supabaseUrl: authUrl,
        supabaseKey: "sb_publishable_test",
      },
    }),
  );
  await page.route("**/api/me", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "AUTH_REQUIRED", message: "로그인" } },
    }),
  );
  await page.route("**/api/me/onboarding", (route) =>
    route.fulfill({ json: { enabled: false, status: "disabled" } }),
  );
  await page.route("**/api/feed", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  let challenge = "";
  let exchanges = 0;
  let signups = 0;
  const token =
    [
      { alg: "HS256", typ: "JWT" },
      { sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 },
    ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .join(".") + ".signature";
  await page.route(authUrl + "/auth/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/authorize")) {
      expect(url.searchParams.get("provider")).toBe("kakao");
      expect(url.searchParams.has("scopes")).toBe(false);
      expect(url.searchParams.get("scope")).toBe("");
      expect(url.searchParams.get("code_challenge_method")).toBe("s256");
      challenge = url.searchParams.get("code_challenge")!;
      const redirect = new URL(url.searchParams.get("redirect_to")!);
      expect(redirect.pathname).toBe("/auth/callback");
      expect(redirect.search).toBe("");
      redirect.searchParams.set("code", "one-use-code");
      return route.fulfill({
        status: 302,
        headers: { location: redirect.href },
      });
    }
    if (url.pathname.endsWith("/token")) {
      exchanges++;
      const body = route.request().postDataJSON();
      expect(body.auth_code).toBe("one-use-code");
      expect(
        createHash("sha256").update(body.code_verifier).digest("base64url"),
      ).toBe(challenge);
      return route.fulfill({
        json: {
          access_token: token,
          refresh_token: "temporary-refresh-token",
          token_type: "bearer",
          expires_in: 3600,
          user: {
            id: user.id,
            app_metadata: { provider: "kakao" },
            user_metadata: {},
          },
        },
      });
    }
    if (url.pathname.endsWith("/logout")) return route.fulfill({ status: 204 });
    throw Error("Unexpected auth request: " + url.pathname);
  });
  await page.route("**/api/auth/login", (route) => {
    expect(route.request().postDataJSON()).toEqual({ accountProof: token });
    return route.fulfill({
      status: 404,
      json: { error: { code: "ACCOUNT_NOT_FOUND", message: "가입" } },
    });
  });
  await page.route("**/api/auth/signup", (route) => {
    signups++;
    expect(route.request().postDataJSON()).toEqual({
      accountProof: token,
    });
    return route.fulfill({ status: 201, json: { user } });
  });
  await page.goto("/");
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
  await page.screenshot({
    path: "design/screenshots/login-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "카카오 로그인" }).click();
  await expect(
    page.getByRole("heading", { name: "꾸로", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(sessionStorage).filter((key) =>
          key.startsWith("kkuro-oauth"),
        ),
      ),
    )
    .toEqual([]);
  expect(exchanges).toBe(1);
  expect(signups).toBe(1);
  expect(errors).toEqual([]);
});

test("cancelled OAuth callback cleans URL and permits another login", async ({
  page,
}) => {
  await page.route("**/api/auth/config", (route) =>
    route.fulfill({
      json: {
        configured: true,
        devAuth: false,
        supabaseUrl: authUrl,
        supabaseKey: "sb_publishable_test",
      },
    }),
  );
  await page.goto(
    "/auth/callback?error=access_denied&error_description=private-details",
  );
  await expect(page.getByRole("alert")).toContainText(
    "카카오 로그인을 완료하지 못했어요",
  );
  await expect(page).toHaveURL(/\/auth\/callback$/);
  await expect(
    page.getByRole("button", { name: "카카오 로그인" }),
  ).toBeEnabled();
});
