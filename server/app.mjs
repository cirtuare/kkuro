import Fastify, { LogController } from "fastify";
import staticFiles from "@fastify/static";
import rateLimit from "@fastify/rate-limit";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
  createReadStream,
  copyFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { database, id, now } from "./db.mjs";
import { domain } from "./domain.mjs";
import { createOpenRouter } from "./openrouter.mjs";
import {
  fail,
  object,
  string,
  integer,
  choice,
  page,
  ids,
  date,
} from "./validation.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const randomToken = () => randomBytes(32).toString("base64url");
const maxUpload = 10 * 1024 * 1024;
const publicUser = (u) => ({
  id: u.id,
  schoolId: u.schoolId,
  nickname: u.nickname,
  bio: u.bio,
  createdAt: u.createdAt,
});
export async function createApp(options = {}) {
  const production =
    options.production ?? process.env.NODE_ENV === "production";
  const devAuth = options.devAuth ?? process.env.ALLOW_DEV_AUTH === "true";
  const origin =
    options.origin ?? process.env.APP_ORIGIN ?? "http://localhost:5173";
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  let keyRole;
  if (supabaseKey?.split(".").length === 3) {
    try {
      keyRole = JSON.parse(
        Buffer.from(supabaseKey.split(".")[1], "base64url").toString(),
      ).role;
    } catch {
      /* Provider rejects malformed public keys. */
    }
  }
  if (supabaseKey?.startsWith("sb_secret_") || keyRole === "service_role") {
    throw Error(
      "SUPABASE_ANON_KEY must be a public anon/publishable key, never a secret/service-role key.",
    );
  }
  const schoolDomains =
    options.schoolDomains ?? JSON.parse(process.env.SCHOOL_DOMAINS ?? "{}");
  if (
    production &&
    (devAuth ||
      !supabaseUrl ||
      !supabaseKey ||
      !Object.keys(schoolDomains).length ||
      !origin.startsWith("https://"))
  )
    throw Error(
      "Production requires HTTPS APP_ORIGIN, Supabase Auth, SCHOOL_DOMAINS and ALLOW_DEV_AUTH=false.",
    );
  const dataDir = resolve(options.dataDir ?? process.env.DATA_DIR ?? "data");
  mkdirSync(join(dataDir, "uploads"), { recursive: true });
  const store = database(join(dataDir, "kkuro.sqlite"));
  const d = domain(store);
  const { db } = store;
  const ai = options.ai ?? createOpenRouter();
  // shortcut: concurrent-call deduplication is per process; persist reservations when moving this API to multiple Edge instances.
  const generating = new Set();
  const app = Fastify({
    logger: options.logger ?? false,
    // Share URLs are bearer credentials; keep them out of routine request logs.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 120000,
    genReqId: id,
  });
  app.decorate("store", store);
  app.decorate("domain", d);
  app.addHook("onClose", async () => db.close());
  await app.register(rateLimit, { max: 180, timeWindow: "1 minute" });
  const supabase =
    supabaseUrl && supabaseKey
      ? createClient(supabaseUrl, supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  async function proof(token) {
    if (options.verifyProof) return options.verifyProof(token);
    if (!supabase)
      fail(503, "AUTH_NOT_CONFIGURED", "학교 인증 연결을 준비하고 있어요.");
    const { data, error } = await supabase.auth.getUser(
      string(token, "계정 증명", 12000, 1),
    );
    if (error || !data.user?.email_confirmed_at)
      fail(401, "INVALID_PROOF", "이메일 인증을 다시 진행해주세요.");
    const domain = data.user.email?.split("@").at(-1)?.toLowerCase();
    const schoolId = schoolDomains[domain];
    if (!schoolId)
      fail(403, "SCHOOL_NOT_ALLOWED", "등록된 학교 이메일로 인증해주세요.");
    return { subject: data.user.id, schoolId };
  }
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Frame-Options", "DENY");
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
    if (production)
      reply.header("Strict-Transport-Security", "max-age=31536000");
    const policy = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; font-src 'self'; connect-src 'self' ${supabaseUrl ?? ""}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
    if (production) reply.header("Content-Security-Policy", policy);
    if (!req.url.startsWith("/api/")) return;
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin !== origin
    )
      fail(403, "INVALID_ORIGIN", "요청한 사이트를 확인할 수 없어요.");
    const cookie = req.headers.cookie
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("session="))
      ?.slice(8);
    if (cookie) {
      const row = db
        .prepare(
          "SELECT users.* FROM sessions JOIN users ON users.id=sessions.userId WHERE hash=? AND expiresAt>?",
        )
        .get(hash(cookie), Date.now());
      if (row) req.user = publicUser(row);
    }
    if (!req.routeOptions.config.public && !req.user)
      fail(401, "AUTH_REQUIRED", "로그인 후 이용해주세요.");
  });
  app.setErrorHandler((error, req, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500)
      req.log.error({ err: error, requestId: req.id }, "Request failed");
    reply.code(status).send({
      error: {
        code:
          status === 500 ? "INTERNAL_ERROR" : (error.code ?? "INVALID_INPUT"),
        message: status === 500 ? "잠시 후 다시 시도해주세요." : error.message,
        fields: error.fields,
        retryable: status >= 500 || status === 429,
      },
      requestId: req.id,
    });
  });
  const routes = [];
  app.decorate("apiRoutes", routes);
  const api = (method, path, handler, isPublic = false) => {
    routes.push({ method, path });
    app.route({
      method,
      url: "/api" + path,
      config: { public: isPublic },
      handler: async (req, reply) => {
        if (req.body !== undefined && !Buffer.isBuffer(req.body))
          object(req.body);
        return handler(req, reply);
      },
    });
  };
  function session(user, reply) {
    const token = randomToken();
    db.prepare("INSERT INTO sessions(hash,userId,expiresAt) VALUES(?,?,?)").run(
      hash(token),
      user.id,
      Date.now() + 7 * 86400000,
    );
    reply.header(
      "Set-Cookie",
      `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${production ? "; Secure" : ""}`,
    );
    return { user: publicUser(user) };
  }
  function addUser(subject, schoolId, nickname) {
    const user = {
      id: id(),
      subject,
      schoolId,
      nickname,
      bio: "",
      createdAt: now(),
    };
    db.prepare(
      "INSERT INTO users(id,subject,schoolId,nickname,createdAt) VALUES(?,?,?,?,?)",
    ).run(user.id, subject, schoolId, nickname, user.createdAt);
    return user;
  }
  api(
    "GET",
    "/auth/config",
    () => ({
      devAuth,
      configured: !!supabase,
      supabaseUrl: supabaseUrl ?? null,
      supabaseKey: supabaseKey ?? null,
      schoolDomains: Object.keys(schoolDomains),
    }),
    true,
  );
  api(
    "POST",
    "/auth/signup",
    async (req, reply) => {
      const account = await proof(req.body.accountProof);
      const school = await proof(req.body.schoolProof);
      if (
        account.subject !== school.subject ||
        account.schoolId !== school.schoolId
      )
        fail(
          403,
          "INVALID_SCHOOL_PROOF",
          "학교와 계정 증명이 일치하지 않아요.",
        );
      if (
        db.prepare("SELECT id FROM users WHERE subject=?").get(account.subject)
      )
        fail(409, "ACCOUNT_EXISTS", "이미 가입한 계정이에요. 로그인해주세요.");
      const user = addUser(
        account.subject,
        school.schoolId,
        string(req.body.nickname, "이름", 40, 1),
      );
      reply.code(201);
      return session(user, reply);
    },
    true,
  );
  api(
    "POST",
    "/auth/login",
    async (req, reply) => {
      const account = await proof(req.body.accountProof);
      const user = db
        .prepare("SELECT * FROM users WHERE subject=? AND schoolId=?")
        .get(account.subject, account.schoolId);
      if (!user) fail(404, "ACCOUNT_NOT_FOUND", "가입을 완료해주세요.");
      return session(user, reply);
    },
    true,
  );
  if (devAuth && !production)
    api(
      "POST",
      "/dev/session",
      (req, reply) => {
        let user = db
          .prepare("SELECT * FROM users WHERE subject=?")
          .get("local-demo");
        if (!user) {
          user = addUser("local-demo", "demo-school", "수민");
          const photo = resolve("public/demo/interview.png");
          if (existsSync(photo))
            store.transaction(() => {
              const bytes = readFileSync(photo);
              const u = store.insert("upload", user, {
                purpose: "record_photo",
                filename: "프로젝트 인터뷰.png",
                mimeType: "image/png",
                sizeBytes: bytes.length,
                status: "ready",
              });
              copyFileSync(photo, join(dataDir, "uploads", u.id));
              const tag = { id: id(), name: "물길프로젝트" };
              db.prepare("INSERT INTO tags VALUES(?,?,?,?)").run(
                tag.id,
                user.schoolId,
                tag.name,
                tag.name,
              );
              d.withEvidence(
                store.insert("record", user, {
                  caption:
                    "질문지를 고치니, 대답이 달라졌다.\n인터뷰 전에 서로의 질문을 읽어봤다. 어떻게 물어야 진짜 이야기가 나올까?",
                  uploadIds: [u.id],
                  tagIds: [tag.id],
                  activityDate: now().slice(0, 10),
                  visibility: "private",
                }),
                user,
              );
            });
        }
        return session(user, reply);
      },
      true,
    );
  api("GET", "/me", (req) => ({ user: req.user }));
  api("PATCH", "/me", (req) => {
    const p = req.body;
    const nickname =
      p.nickname === undefined
        ? req.user.nickname
        : string(p.nickname, "이름", 40, 1);
    const bio = p.bio === undefined ? req.user.bio : string(p.bio, "소개", 300);
    db.prepare("UPDATE users SET nickname=?,bio=? WHERE id=?").run(
      nickname,
      bio,
      req.user.id,
    );
    return { user: { ...req.user, nickname, bio } };
  });
  api("POST", "/auth/logout", (req, reply) => {
    const c = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("session="));
    if (c)
      db.prepare("DELETE FROM sessions WHERE hash=?").run(hash(c.slice(8)));
    reply
      .header(
        "Set-Cookie",
        `session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${production ? "; Secure" : ""}`,
      )
      .code(204);
  });
  api("GET", "/tags", (req) => ({
    items: db
      .prepare("SELECT id,name FROM tags WHERE schoolId=? ORDER BY name")
      .all(req.user.schoolId),
  }));
  api("POST", "/tags", (req, reply) => {
    const name = string(req.body.name, "태그", 40, 1)
      .replace(/^#/, "")
      .normalize("NFKC");
    if (!name) fail(422, "INVALID_TAG", "태그 이름을 입력해주세요.");
    const normalized = name.toLocaleLowerCase("ko").replace(/\s+/g, " ");
    db.prepare(
      "INSERT INTO tags VALUES(?,?,?,?) ON CONFLICT(schoolId,normalizedName) DO NOTHING",
    ).run(id(), req.user.schoolId, name, normalized);
    reply.code(201);
    return {
      tag: db
        .prepare(
          "SELECT id,name FROM tags WHERE schoolId=? AND normalizedName=?",
        )
        .get(req.user.schoolId, normalized),
    };
  });
  api("POST", "/uploads", (req, reply) => {
    const b = req.body;
    integer(b.sizeBytes, "파일 크기", 1, maxUpload);
    choice(
      b.mimeType,
      ["image/jpeg", "image/png", "image/webp", "application/pdf"],
      "파일 형식",
    );
    choice(b.purpose, ["record_photo", "artifact", "profile"], "파일 용도");
    if (b.purpose !== "artifact" && b.mimeType === "application/pdf")
      fail(422, "INVALID_FILE", "사진을 선택해주세요.");
    const u = store.insert("upload", req.user, {
      filename: string(b.filename, "파일명", 200, 1),
      mimeType: b.mimeType,
      purpose: b.purpose,
      sizeBytes: b.sizeBytes,
      status: "pending",
      expiresAt: Date.now() + 3600000,
    });
    reply.code(201);
    return {
      uploadId: u.id,
      uploadUrl: `/api/uploads/${u.id}/content`,
      uploadHeaders: { "Content-Type": "application/octet-stream" },
      expiresAt: new Date(u.expiresAt).toISOString(),
      status: "pending",
    };
  });
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: maxUpload },
    (req, body, done) => done(null, body),
  );
  api("PUT", "/uploads/:uploadId/content", (req, reply) => {
    const u = d.own(req.params.uploadId, req.user, "upload");
    if (u.status !== "pending" || u.expiresAt < Date.now())
      fail(409, "UPLOAD_EXPIRED", "파일을 다시 선택해주세요.");
    if (!Buffer.isBuffer(req.body) || req.body.length !== u.sizeBytes)
      fail(422, "FILE_SIZE_MISMATCH", "파일 크기가 일치하지 않아요.");
    writeFileSync(join(dataDir, "uploads", u.id), req.body);
    reply.code(204);
  });
  api("POST", "/uploads/:uploadId/complete", (req) => {
    let u = d.own(req.params.uploadId, req.user, "upload");
    if (u.status !== "pending")
      return {
        uploadId: u.id,
        status: u.status,
        asset: u.status === "ready" ? { id: u.id } : null,
      };
    const path = join(dataDir, "uploads", u.id);
    if (!existsSync(path))
      fail(422, "UPLOAD_INCOMPLETE", "파일 전송을 먼저 완료해주세요.");
    const b = readFileSync(path);
    const mime = b
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      ? "image/png"
      : b[0] === 255 && b[1] === 216 && b[2] === 255
        ? "image/jpeg"
        : b.toString("ascii", 0, 4) === "RIFF" &&
            b.toString("ascii", 8, 12) === "WEBP"
          ? "image/webp"
          : b.toString("ascii", 0, 5) === "%PDF-"
            ? "application/pdf"
            : null;
    const valid =
      mime === u.mimeType &&
      b.length === u.sizeBytes &&
      u.expiresAt >= Date.now() &&
      (!req.body?.checksum || hash(b) === req.body.checksum);
    u = store.save(u, { status: valid ? "ready" : "failed" }, { bump: false });
    return {
      uploadId: u.id,
      status: u.status,
      asset: valid ? { id: u.id } : null,
      ...(!valid ? { errorCode: "INVALID_FILE" } : {}),
    };
  });
  function sourceList(items, user, q, personal = false) {
    const selectedTags =
      q.tagIds === undefined
        ? []
        : ids(
            Array.isArray(q.tagIds)
              ? q.tagIds
              : q.tagIds.split(",").filter(Boolean),
            "태그",
          );
    const from = q.from ? date(q.from) : null;
    const to = q.to ? date(q.to) : null;
    const field = choice(
      q.sortBy ?? (personal ? "activityDate" : "createdAt"),
      ["activityDate", "createdAt"],
      "정렬 기준",
    );
    const order = choice(q.order ?? "desc", ["asc", "desc"], "정렬 순서");
    if (q.origin !== undefined)
      choice(q.origin, ["authored", "collaborated"], "기록 유형");
    const filtered = items.filter(
      (r) =>
        d.readable(r, user) &&
        (!personal || r.ownerId === user.id) &&
        (!q.origin || q.origin === "authored") &&
        (!from || r.activityDate >= from) &&
        (!to || r.activityDate <= to) &&
        (!selectedTags.length ||
          selectedTags.some((t) => r.tagIds.includes(t))),
    );
    const result = page(filtered, q, field, order);
    return { ...result, items: result.items.map(d.sourceView) };
  }
  for (const kind of ["record", "artifact"]) {
    const plural = kind === "record" ? "records" : "artifacts";
    api("GET", `/me/${plural}`, (req) =>
      sourceList(store.list(kind), req.user, req.query, true),
    );
    api("GET", `/${plural}/:id`, (req) => ({
      [kind]: d.sourceView(d.read(req.params.id, req.user, kind)),
    }));
    api("POST", `/${plural}`, (req, reply) => {
      const item = store.transaction(() =>
        d.withEvidence(
          store.insert(kind, req.user, d.sourceInput(req.body, req.user, kind)),
          req.user,
        ),
      );
      reply.code(201);
      return { [kind]: d.sourceView(item) };
    });
    api("PATCH", `/${plural}/:id`, (req) => ({
      [kind]: store.transaction(() => {
        const existing = d.own(req.params.id, req.user, kind);
        return d.sourceView(
          d.sourceSave(
            existing,
            d.sourceInput(req.body, req.user, kind, existing),
            req.user,
          ),
        );
      }),
    }));
    api("DELETE", `/${plural}/:id`, (req, reply) => {
      store.transaction(() => {
        const existing = d.own(req.params.id, req.user, kind);
        store.save(existing, { deletedAt: now() });
      });
      reply.code(204);
    });
  }
  // shortcut: list filtering is in memory for this first pilot; move permission-aware pagination to SQL before a large school rollout.
  api("GET", "/feed", (req) =>
    sourceList(store.list("record"), req.user, req.query),
  );
  api("GET", "/search", (req) => {
    const term = string(req.query.q ?? "", "검색어", 100).toLocaleLowerCase();
    return page(
      [...store.list("record"), ...store.list("artifact")]
        .filter(
          (r) =>
            d.readable(r, req.user) &&
            `${r.title ?? ""} ${r.caption}`.toLocaleLowerCase().includes(term),
        )
        .sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        )
        .map(d.sourceView),
      req.query,
    );
  });
  api("GET", "/conversations", (req) => ({
    items: [
      {
        conversation: {
          id: `kkuro-${req.user.id}`,
          kind: "kkuro",
          title: "꾸로",
        },
        lastMessage:
          store
            .list("message")
            .filter((m) => m.ownerId === req.user.id)
            .sort((a, b) => b.sequence - a.sequence)[0] ?? null,
        unreadCount: 0,
      },
    ],
    nextCursor: null,
  }));
  api("GET", "/conversations/:id/messages", (req) => {
    if (req.params.id !== `kkuro-${req.user.id}`)
      fail(404, "NOT_FOUND", "대화를 찾을 수 없어요.");
    return page(
      store.list("message").filter((m) => m.ownerId === req.user.id),
      req.query,
      "sequence",
    );
  });
  api("POST", "/reflection-sessions", async (req, reply) => {
    const body = req.body ?? {};
    const mode = choice(body.mode ?? "manual", ["manual", "ai"], "회고 방식");
    if (mode === "manual") {
      reply.code(201);
      return d.startReflection(req.user, body);
    }
    if (!ai.enabled)
      fail(
        503,
        "AI_NOT_CONFIGURED",
        "AI 회고를 준비하고 있어요. 기본 질문으로 시작할 수 있어요.",
      );
    const record = d.own(
      string(body.recordId, "기록", 100, 1),
      req.user,
      "record",
    );
    string(record.caption, "기록의 글", 5000, 1);
    if (generating.has(req.user.id))
      fail(
        409,
        "AI_IN_PROGRESS",
        "이미 질문을 만들고 있어요. 잠시만 기다려주세요.",
      );
    const day = now().slice(0, 10);
    store.transaction(() => {
      const usage = db
        .prepare("SELECT attempts FROM ai_usage WHERE userId=? AND day=?")
        .get(req.user.id, day);
      if ((usage?.attempts ?? 0) >= 5)
        fail(
          429,
          "AI_DAILY_LIMIT",
          "오늘의 AI 질문 생성 5회를 모두 사용했어요. 기본 질문으로 계속할 수 있어요.",
        );
      db.prepare(
        "INSERT INTO ai_usage(userId,day,attempts) VALUES(?,?,1) ON CONFLICT(userId,day) DO UPDATE SET attempts=attempts+1",
      ).run(req.user.id, day);
    });
    generating.add(req.user.id);
    try {
      // Keep network I/O outside the DB transaction; recheck the source before saving.
      const questions = await ai.questions(record);
      const result = d.startReflection(req.user, body, {
        questions,
        model: ai.model,
        sourceVersion: record.version,
      });
      reply.code(201);
      return result;
    } finally {
      generating.delete(req.user.id);
    }
  });
  api("GET", "/me/reflections", (req) => ({
    aiAvailable: ai.enabled,
    sessions: store
      .list("reflection_session")
      .filter((s) => s.ownerId === req.user.id)
      .map((s) => ({ ...s, question: d.question(s, req.user) })),
    answers: store
      .list("reflection_answer")
      .filter((s) => s.ownerId === req.user.id),
  }));
  api("POST", "/reflection-sessions/:id/answers", (req, reply) => {
    reply.code(201);
    return d.answer(req.user, req.params.id, req.body);
  });
  api("PATCH", "/reflection-sessions/:id", (req) =>
    store.transaction(() => {
      const s = d.own(req.params.id, req.user, "reflection_session");
      const action = choice(
        req.body.action,
        ["skip_question", "finish", "resume"],
        "작업",
      );
      let patch = {};
      if (action === "finish") patch.status = "completed";
      else if (action === "resume") {
        patch.status = s.questionIndex < 3 ? "active" : "completed";
      } else {
        const q = d.question(s, req.user);
        if (!q || q.id !== req.body.questionId)
          fail(409, "QUESTION_CHANGED", "현재 질문을 확인해주세요.");
        patch = {
          questionIndex: s.questionIndex + 1,
          status: s.questionIndex >= 2 ? "completed" : "active",
        };
      }
      const next = store.save(s, patch, { bump: false });
      return { session: next, question: d.question(next, req.user) };
    }),
  );
  api("PATCH", "/reflection-answers/:id", (req) =>
    store.transaction(() => {
      const a = d.own(req.params.id, req.user, "reflection_answer");
      const text = string(req.body.text, "답변", 5000, 1);
      const next = d.sourceSave(a, { text }, req.user);
      for (const m of store.list("message").filter((m) => m.answerId === a.id))
        store.save(m, { text }, { bump: false });
      return { answer: next };
    }),
  );
  api("DELETE", "/reflection-answers/:id", (req, reply) => {
    store.transaction(() => {
      const a = d.own(req.params.id, req.user, "reflection_answer");
      store.save(a, { deletedAt: now() });
      for (const m of store.list("message").filter((m) => m.answerId === a.id))
        store.save(
          m,
          { text: "삭제한 답변이에요.", answerId: null },
          { bump: false },
        );
    });
    reply.code(204);
  });
  api("GET", "/evidence/:id", (req) => {
    const e = d.evidence(req.params.id, req.user);
    return {
      evidence: e.evidence,
      source: e.source ? d.sourceView(e.source) : null,
      capabilities: {
        canUse: e.sourceStatus !== "unavailable",
        canShare: e.sourceStatus === "current",
      },
    };
  });
  api("GET", "/me/site", (req) => {
    const s = d.site(req.user);
    return { site: s, ...d.preview(s.sections, req.user) };
  });
  api("POST", "/site-drafts", (req, reply) => {
    reply.code(201);
    return { draft: d.createDraft(req.user, req.body ?? {}) };
  });
  api("GET", "/site-drafts/:id", (req) => ({
    draft: d.own(req.params.id, req.user, "draft"),
    assistantMessages: [],
    job: null,
  }));
  api("PATCH", "/site-drafts/:id/inputs", (req) => ({
    draft: d.updateInputs(req.params.id, req.user, req.body),
  }));
  api("PATCH", "/site-drafts/:id/sections/:sectionId", (req) =>
    d.updateSection(req.params.id, req.params.sectionId, req.user, req.body),
  );
  api("GET", "/site-drafts/:id/preview", (req) => {
    const draft = d.own(req.params.id, req.user, "draft");
    return {
      draftVersion: draft.version,
      ...d.preview(draft.sections, req.user),
    };
  });
  api("POST", "/site-drafts/:id/apply", (req) =>
    d.apply(req.params.id, req.user, req.body),
  );
  api("GET", "/me/site/preview", (req) => {
    const s = d.site(req.user);
    if (Number(req.query.siteVersion) !== s.version)
      fail(409, "SITE_CONFLICT", "저장된 사이트를 다시 확인해주세요.");
    const selected = ids(
      (req.query.sectionIds ?? "").split(",").filter(Boolean),
      "공개 섹션",
    );
    const sections = s.sections.filter((x) => selected.includes(x.id));
    if (!sections.length || sections.length !== selected.length)
      fail(422, "INVALID_SELECTION", "공유할 섹션을 선택해주세요.");
    const p = d.preview(sections, req.user, true);
    const token = randomToken();
    const expiresAt = Date.now() + 600000;
    const snapshot = {
      siteVersion: s.version,
      sections,
      versions: p.evidenceVersions,
      statuses: p.evidenceStatus,
    };
    db.prepare("INSERT INTO previews VALUES(?,?,?,?)").run(
      hash(token),
      req.user.id,
      expiresAt,
      JSON.stringify(snapshot),
    );
    return {
      previewToken: token,
      expiresAt: new Date(expiresAt).toISOString(),
      publicSections: p.renderedSections,
      excludedItems: p.excludedItems,
    };
  });
  api("POST", "/me/site/shares", (req, reply) =>
    store.transaction(() => {
      const t = db
        .prepare(
          "SELECT * FROM previews WHERE token=? AND ownerId=? AND expiresAt>?",
        )
        .get(
          hash(string(req.body.previewToken, "미리보기", 100, 1)),
          req.user.id,
          Date.now(),
        );
      if (!t) fail(409, "PREVIEW_EXPIRED", "공유 화면을 다시 확인해주세요.");
      const saved = JSON.parse(t.body);
      const s = d.site(req.user);
      if (
        s.version !== req.body.expectedSiteVersion ||
        s.version !== saved.siteVersion
      )
        fail(
          409,
          "SITE_CONFLICT",
          "사이트가 바뀌었어요. 다시 미리보기 해주세요.",
        );
      const current = d.preview(saved.sections, req.user, true);
      if (
        JSON.stringify(current.evidenceVersions) !==
          JSON.stringify(saved.versions) ||
        JSON.stringify(current.evidenceStatus) !==
          JSON.stringify(saved.statuses)
      )
        fail(
          409,
          "EVIDENCE_CHANGED",
          "원본이 바뀌었어요. 다시 미리보기 해주세요.",
        );
      const token = randomToken();
      const shareId = id();
      db.prepare("INSERT INTO shares VALUES(?,?,?,?,?)").run(
        hash(token),
        shareId,
        req.user.id,
        0,
        JSON.stringify({
          sections: saved.sections,
          snapshotVersion: s.version,
          createdAt: now(),
        }),
      );
      db.prepare("DELETE FROM previews WHERE token=?").run(
        hash(req.body.previewToken),
      );
      reply.code(201);
      return {
        shareId,
        shareUrl: `${origin}/s/${token}`,
        snapshotVersion: s.version,
        createdAt: now(),
      };
    }),
  );
  api("GET", "/me/site/shares", (req) => ({
    items: db
      .prepare("SELECT id,body,revoked FROM shares WHERE ownerId=?")
      .all(req.user.id)
      .map((s) => ({
        id: s.id,
        revoked: !!s.revoked,
        createdAt: JSON.parse(s.body).createdAt,
        snapshotVersion: JSON.parse(s.body).snapshotVersion,
      })),
  }));
  api("DELETE", "/me/site/shares/:id", (req, reply) => {
    db.prepare("UPDATE shares SET revoked=1 WHERE id=? AND ownerId=?").run(
      req.params.id,
      req.user.id,
    );
    reply.code(204);
  });
  function shared(token) {
    const s = db
      .prepare("SELECT * FROM shares WHERE token=? AND revoked=0")
      .get(hash(token));
    if (!s) fail(404, "NOT_FOUND", "공유가 끝났거나 사용할 수 없는 링크예요.");
    const owner = db.prepare("SELECT * FROM users WHERE id=?").get(s.ownerId);
    const snapshot = JSON.parse(s.body);
    return {
      profile: { nickname: owner.nickname, bio: owner.bio },
      sections: d.preview(snapshot.sections, owner, true).renderedSections,
      snapshotVersion: snapshot.snapshotVersion,
    };
  }
  api("GET", "/sites/:token", (req) => shared(req.params.token), true);
  api(
    "GET",
    "/assets/:id",
    (req, reply) => {
      const upload = d.find(req.params.id, "upload");
      if (upload.status !== "ready")
        fail(404, "NOT_FOUND", "파일을 찾을 수 없어요.");
      let allowed = req.user?.id === upload.ownerId;
      if (!allowed && req.query.share) {
        const publicSite = shared(req.query.share);
        allowed = publicSite.sections.some((s) =>
          s.sources.some((source) =>
            (source.uploadIds ?? []).includes(upload.id),
          ),
        );
      }
      if (!allowed && req.user)
        allowed = [...store.list("record"), ...store.list("artifact")].some(
          (s) => s.uploadIds.includes(upload.id) && d.readable(s, req.user),
        );
      if (!allowed) fail(404, "NOT_FOUND", "파일을 찾을 수 없어요.");
      const path = join(dataDir, "uploads", upload.id);
      if (!existsSync(path)) fail(404, "NOT_FOUND", "파일을 찾을 수 없어요.");
      reply.type(upload.mimeType);
      if (upload.mimeType === "application/pdf")
        reply.header(
          "Content-Disposition",
          `attachment; filename="document.pdf"`,
        );
      return reply.send(createReadStream(path));
    },
    true,
  );
  api("GET", "/health", () => ({ status: "ok" }), true);
  if (existsSync(resolve("dist"))) {
    await app.register(staticFiles, { root: resolve("dist"), wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (!req.url.startsWith("/api/") && req.method === "GET")
        return reply.sendFile("index.html");
      return reply.code(404).send({
        error: {
          code: "NOT_FOUND",
          message: "요청한 경로가 없어요.",
          retryable: false,
        },
        requestId: req.id,
      });
    });
  }
  await app.ready();
  return app;
}
