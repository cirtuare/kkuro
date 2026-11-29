// UT 계정 생성: Supabase 관리자 API로 이메일 사용자를 만들고, 더미·친구는 앱에 가입(+더미는 시드)한다.
//
//   node --env-file=.env tools/create-ut-accounts.mjs [--dry-run] [--url https://...]
//   node --env-file=.env tools/create-ut-accounts.mjs --extra   # 예비 계정(신규 2·더미 2·친구 1)을 기존 파일에 이어 붙인다
//
// 서버가 UT_EMAIL_LOGIN=true 로 배포돼 있어야 앱 가입이 된다. 사용자에는 app_metadata.kkuro_ut=true 표식이
// 들어가고(관리자만 쓸 수 있음), 결과(이메일·비밀번호)는 ut-accounts.local.json(gitignore)에만 저장한다.
// 관리자 키·세션 쿠키·비밀번호는 콘솔에 출력하지 않는다.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { seed } from "./seed-ut-account.mjs";

const OUT = new URL("../ut-accounts.local.json", import.meta.url);
const ROLES = [
  { role: "ut-new-1", app: "none" }, // 참가자가 로그인하면 앱이 가입시킨다
  { role: "ut-new-2", app: "none" },
  { role: "ut-dummy-1", app: "seed", nickname: "UT 더미 1" },
  { role: "ut-dummy-2", app: "seed", nickname: "UT 더미 2" },
  { role: "ut-friend", app: "signup", nickname: "꾸로친구" },
];
// --extra: 안 될 때를 대비한 예비. 기존 계정·파일은 건드리지 않고 이어 붙인다.
const EXTRA = [
  { role: "ut-new-3", app: "none" },
  { role: "ut-new-4", app: "none" },
  { role: "ut-dummy-3", app: "seed", nickname: "UT 더미 3" },
  { role: "ut-dummy-4", app: "seed", nickname: "UT 더미 4" },
  { role: "ut-friend-2", app: "signup", nickname: "꾸로친구2" },
];
const email = (role) => `${role}@kkuro-ut.example.com`;
// 사람이 옮겨 적기 쉬운 16자(혼동 문자 제외) + 숫자·기호 하나씩
const password = () => {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const pick = (set) => set[randomBytes(1)[0] % set.length];
  const body = Array.from({ length: 14 }, () => pick(abc)).join("");
  return body + pick("23456789") + pick("!#$%");
};

const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const extra = args.includes("--extra");
const WANT = extra ? EXTRA : ROLES;
const urlArg = args.indexOf("--url");
const appUrl = (
  urlArg >= 0 ? args[urlArg + 1] : "https://kkuro.cirtuare.workers.dev"
).replace(/\/$/, "");
const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_STORAGE_KEY } = process.env;

try {
  if (dry) {
    console.log(`대상 앱: ${appUrl}`);
    for (const r of WANT)
      console.log(
        `- ${r.role} <${email(r.role)}>  앱: ${{ none: "가입 안 함", seed: "가입 + 시드", signup: "가입만" }[r.app]}`,
      );
    console.log("--dry-run: 아무것도 만들지 않았어요.");
    process.exit(0);
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_STORAGE_KEY)
    throw new Error(
      "SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_STORAGE_KEY 가 필요해요(--env-file=.env).",
    );
  if (!extra && existsSync(OUT))
    throw new Error(
      "ut-accounts.local.json 이 이미 있어요. 덮어쓰지 않고 중단해요. (예비 계정은 --extra)",
    );
  if (extra && !existsSync(OUT))
    throw new Error(
      "ut-accounts.local.json 이 없어요. --extra 는 기본 계정을 만든 뒤에 써요.",
    );

  const config = await (await fetch(`${appUrl}/api/auth/config`)).json();
  if (config.utEmailLogin !== true)
    throw new Error(
      "서버가 UT_EMAIL_LOGIN=true 로 배포돼 있지 않아요. 먼저 배포하세요.",
    );

  const admin = async (path, init) => {
    const res = await fetch(`${SUPABASE_URL}${path}`, {
      ...init,
      headers: {
        apikey: SUPABASE_STORAGE_KEY,
        authorization: `Bearer ${SUPABASE_STORAGE_KEY}`,
        "content-type": "application/json",
      },
    });
    const text = await res.text();
    if (!res.ok)
      throw new Error(
        `Supabase 관리자 API ${res.status}: ${text.slice(0, 160)}`,
      );
    return text ? JSON.parse(text) : {};
  };

  // 1) 파일을 먼저 만든다: 도중에 실패해도 만든 계정의 비밀번호를 잃지 않는다. 'wx' 는 이미 있으면 실패.
  const existing = extra ? JSON.parse(readFileSync(OUT, "utf8")) : [];
  const have = new Set(existing.map((a) => a.role));
  const fresh = WANT.filter((r) => !have.has(r.role)).map((r) => ({
    ...r,
    email: email(r.role),
    password: password(),
    supabaseId: null,
    appUserId: null,
  }));
  if (!fresh.length) {
    console.log("이미 모두 만들어져 있어요. 할 일이 없어요.");
    process.exit(0);
  }
  const accounts = [...existing, ...fresh];
  const save = () =>
    writeFileSync(OUT, JSON.stringify(accounts, null, 2) + "\n", {
      mode: 0o600,
    });
  if (!extra) writeFileSync(OUT, "[]\n", { flag: "wx", mode: 0o600 });

  for (const a of fresh) {
    const u = await admin("/auth/v1/admin/users", {
      method: "POST",
      body: JSON.stringify({
        email: a.email,
        password: a.password,
        email_confirm: true,
        app_metadata: { kkuro_ut: true },
      }),
    });
    a.supabaseId = u.id;
    save();
    console.log(`Supabase 사용자 생성: ${a.role}`);
  }

  // 2) 더미·친구: 비밀번호 로그인 → access_token 을 증명으로 앱 가입 → 세션 쿠키로 시드
  for (const a of fresh.filter((x) => x.app !== "none")) {
    const t = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_ANON_KEY,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: a.email, password: a.password }),
    });
    if (!t.ok) throw new Error(`${a.role} 비밀번호 로그인 실패 (${t.status})`);
    const accountProof = (await t.json()).access_token;
    const res = await fetch(`${appUrl}/api/auth/signup`, {
      method: "POST",
      headers: {
        origin: new URL(appUrl).origin,
        "content-type": "application/json",
      },
      body: JSON.stringify({ accountProof, nickname: a.nickname }),
    });
    const body = await res.json();
    if (!res.ok)
      throw new Error(
        `${a.role} 앱 가입 실패 (${res.status} ${body.error?.code ?? ""})`,
      );
    a.appUserId = body.user.id;
    save();
    console.log(`앱 가입: ${a.role} (${a.nickname})`);
    if (a.app === "seed") {
      const cookie = res.headers
        .get("set-cookie")
        ?.match(/session=([^;]+)/)?.[1];
      if (!cookie) throw new Error(`${a.role} 세션 쿠키를 받지 못했어요.`);
      const request = async (method, path, b, { headers, raw } = {}) => {
        const url = path.startsWith("http")
          ? path
          : appUrl + (path.startsWith("/api") ? path : "/api" + path);
        const r = await fetch(url, {
          method,
          headers: {
            cookie: `session=${cookie}`,
            origin: new URL(appUrl).origin,
            ...(raw || b === undefined
              ? {}
              : { "content-type": "application/json" }),
            ...headers,
          },
          body: raw ? b : b === undefined ? undefined : JSON.stringify(b),
        });
        if (r.status === 204) return {};
        const text = await r.text();
        const json = text ? JSON.parse(text) : {};
        if (!r.ok)
          throw new Error(
            `${method} ${path} → ${r.status} ${json.error?.message ?? ""}`,
          );
        return json;
      };
      const result = await seed(request);
      console.log(`시드 완료: ${a.role}`, JSON.stringify(result));
    }
  }
  console.log("끝. 이메일·비밀번호는 ut-accounts.local.json 에 있어요.");
} catch (e) {
  console.error(`\n실패: ${e.message}`);
  process.exit(1);
}
