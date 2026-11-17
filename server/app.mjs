import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { id, now } from "./store.mjs";
import { domain } from "./domain.mjs";
import { createOpenRouter } from "./openrouter.mjs";
import { accountSubject } from "./auth.mjs";
import { community } from "./community.mjs";
import { activity } from "./activity.mjs";
import { withAiBudget } from "./ai-budget.mjs";
import { linkPreview } from "./link-preview.mjs";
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
export async function createApp(options = {}) {
  const production =
    options.production ?? process.env.NODE_ENV === "production";
  const devAuth = options.devAuth ?? process.env.ALLOW_DEV_AUTH === "true";
  const origin =
    options.origin ?? process.env.APP_ORIGIN ?? "http://localhost:5173";
  const supabaseUrl = options.supabaseUrl ?? process.env.SUPABASE_URL;
  const supabaseKey = options.supabaseKey ?? process.env.SUPABASE_ANON_KEY;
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
  if (
    production &&
    (devAuth || !supabaseUrl || !supabaseKey || !origin.startsWith("https://"))
  )
    throw Error(
      "Production requires HTTPS APP_ORIGIN, Supabase Auth and ALLOW_DEV_AUTH=false.",
    );
  const { store, files } = options.store ? options : options.localStorage();
  const d = domain(store);
  const { db } = store;
  const ai = options.ai ?? createOpenRouter();
  const app = options.app;
  const pending = new Set();
  const defer = (promise) => {
    const task = promise
      .catch(() => undefined)
      .finally(() => pending.delete(task));
    pending.add(task);
    options.defer?.(task);
  };
  app.drain = () => Promise.all([...pending]);
  const social = community(store, d, ai);
  const jobs = activity({
    store,
    d,
    social,
    ai,
    defer,
    files,
    deleteIdentity: options.deleteIdentity,
  });
  app.jobs = jobs;
  app.store = store;
  app.domain = d;
  const supabase =
    supabaseUrl && supabaseKey
      ? createClient(supabaseUrl, supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;
  async function proof(token) {
    if (options.verifyProof) return options.verifyProof(token);
    if (!supabase)
      fail(503, "AUTH_NOT_CONFIGURED", "로그인 연결을 준비하고 있어요.");
    const { data, error } = await supabase.auth.getUser(
      string(token, "계정 증명", 12000, 1),
    );
    if (error) fail(401, "INVALID_PROOF", "카카오 로그인을 다시 진행해주세요.");
    return accountSubject(data.user);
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
      if (row && d.activeUser(row.id)) req.user = d.publicProfile(row.id);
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
  app.apiRoutes = routes;
  const api = (method, path, handler, isPublic = false) => {
    routes.push({ method, path });
    app.route({
      method,
      url: "/api" + path,
      config: { public: isPublic },
      handler: async (req, reply) => {
        if (req.body !== undefined && !Buffer.isBuffer(req.body))
          object(req.body);
        req.body ??= {};
        return handler(req, reply);
      },
    });
  };
  const internal = (handler) => (req, reply) => {
    const token = options.internalToken ?? process.env.INTERNAL_JOB_TOKEN;
    const actual = Buffer.from(req.headers.authorization ?? "");
    const expected = Buffer.from(`Bearer ${token}`);
    if (
      !token ||
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected)
    )
      fail(403, "INTERNAL_ONLY", "내부 작업만 호출할 수 있어요.");
    reply.code(202);
    return handler(req);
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
    return { user: d.publicProfile(user.id) };
  }
  const adjectives = [
    "말랑한",
    "포근한",
    "씩씩한",
    "반짝이는",
    "느긋한",
    "용감한",
    "수줍은",
    "엉뚱한",
    "다정한",
    "차분한",
  ];
  const animals = [
    "고래",
    "여우",
    "수달",
    "토끼",
    "펭귄",
    "고양이",
    "다람쥐",
    "부엉이",
    "너구리",
    "오리",
  ];
  const pick = (list) => list[randomBytes(1)[0] % list.length];
  function addUser(subject, nickname = `${pick(adjectives)} ${pick(animals)}`) {
    const user = {
      id: id(),
      subject,
      nickname,
      bio: "",
      createdAt: now(),
    };
    db.prepare(
      "INSERT INTO users(id,subject,nickname,createdAt) VALUES(?,?,?,?)",
    ).run(user.id, subject, nickname, user.createdAt);
    d.handleOf(user.id);
    return user;
  }
  api(
    "GET",
    "/auth/config",
    async () => {
      let configured = false;
      if (supabase) {
        try {
          const response = await fetch(supabaseUrl + "/auth/v1/settings", {
            headers: { apikey: supabaseKey },
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw Error("Auth settings unavailable");
          configured = (await response.json()).external?.kakao === true;
        } catch {
          fail(
            503,
            "AUTH_CONFIG_UNAVAILABLE",
            "로그인 연결을 확인하지 못했어요. 잠시 후 다시 방문해주세요.",
          );
        }
      }
      return {
        devAuth,
        configured,
        supabaseUrl: supabaseUrl ?? null,
        supabaseKey: supabaseKey ?? null,
      };
    },
    true,
  );
  api(
    "POST",
    "/auth/signup",
    async (req, reply) => {
      const account = await proof(req.body.accountProof);
      if (
        store
          .list("job")
          .some(
            (j) =>
              j.task === "cleanup" &&
              j.subject === account.subject &&
              j.status !== "ready",
          )
      )
        fail(409, "ACCOUNT_CLOSING", "탈퇴 처리가 끝난 뒤 다시 가입해주세요.");
      if (
        db.prepare("SELECT id FROM users WHERE subject=?").get(account.subject)
      )
        fail(409, "ACCOUNT_EXISTS", "이미 가입한 계정이에요. 로그인해주세요.");
      const user = addUser(
        account.subject,
        req.body.nickname === undefined
          ? undefined
          : string(req.body.nickname, "이름", 40, 1),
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
        .prepare("SELECT * FROM users WHERE subject=?")
        .get(account.subject);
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
          user = addUser("local-demo", "수민");
          options.seedDemo?.(store, d, user);
        }
        return session(user, reply);
      },
      true,
    );
  api("GET", "/me", (req) => ({
    user: { ...req.user, handle: d.handleOf(req.user.id) },
  }));
  api("PATCH", "/me", (req) => {
    const p = req.body;
    const nickname =
      p.nickname === undefined
        ? req.user.nickname
        : string(p.nickname, "이름", 40, 1);
    const bio = p.bio === undefined ? req.user.bio : string(p.bio, "소개", 300);
    if (p.profileUploadId !== undefined && p.profileUploadId !== null) {
      const u = d.own(
        string(p.profileUploadId, "프로필 사진", 100, 1),
        req.user,
        "upload",
      );
      if (
        u.status !== "ready" ||
        u.purpose !== "profile" ||
        !u.mimeType.startsWith("image/")
      )
        fail(
          422,
          "INVALID_PROFILE_IMAGE",
          "업로드가 완료된 프로필 사진을 선택해주세요.",
        );
    }
    db.prepare("UPDATE users SET nickname=?,bio=? WHERE id=?").run(
      nickname,
      bio,
      req.user.id,
    );
    if (p.profileUploadId !== undefined) {
      const old = store.get(`profile:${req.user.id}`)?.profileUploadId;
      social.put("profile", `profile:${req.user.id}`, req.user, {
        profileUploadId: p.profileUploadId,
      });
      if (old) jobs.cleanupUploads([old], req.user);
    }
    return { user: d.publicProfile(req.user.id) };
  });
  api("DELETE", "/me", async (req, reply) => {
    if (req.body.confirm !== true)
      fail(422, "CONFIRM_REQUIRED", "계정 탈퇴를 확인해주세요.");
    const account = await proof(req.body.accountProof);
    const current = db
      .prepare("SELECT subject FROM users WHERE id=?")
      .get(req.user.id);
    if (account.subject !== current.subject)
      fail(403, "PROOF_MISMATCH", "현재 계정으로 다시 로그인해주세요.");
    store.transaction(() => {
      const uploadIds = store
        .list("upload")
        .filter((u) => u.ownerId === req.user.id)
        .map((u) => u.id);
      db.prepare("DELETE FROM sessions WHERE userId=?").run(req.user.id);
      db.prepare("DELETE FROM shares WHERE ownerId=?").run(req.user.id);
      db.prepare("DELETE FROM previews WHERE ownerId=?").run(req.user.id);
      db.prepare("DELETE FROM sites WHERE ownerId=?").run(req.user.id);
      db.prepare("DELETE FROM site_decor WHERE userId=?").run(req.user.id);
      db.prepare("DELETE FROM tags WHERE ownerId=?").run(req.user.id);
      db.prepare("DELETE FROM ai_usage WHERE userId=?").run(req.user.id);
      db.prepare("DELETE FROM ai_reservations WHERE userId=?").run(req.user.id);
      for (const m of store
        .list("message")
        .filter((m) => (m.senderId ?? m.ownerId) === req.user.id))
        store.save(
          m,
          { text: "", cancelled: true, recordId: null, answerId: null },
          { bump: false },
        );
      // Keep shared conversation IDs and the anonymized user row for other members' history.
      db.prepare(
        "DELETE FROM message_keys WHERE scope LIKE ? OR scope IN (SELECT id FROM documents WHERE ownerId=?)",
      ).run(`%${req.user.id}%`, req.user.id);
      db.prepare(
        "DELETE FROM documents WHERE ownerId=? AND kind NOT IN ('message','conversation')",
      ).run(req.user.id);
      db.prepare("UPDATE users SET subject=?,nickname=?,bio='' WHERE id=?").run(
        `deleted:${req.user.id}`,
        "탈퇴한 사용자",
        req.user.id,
      );
      store.insert(
        "closed_account",
        req.user,
        { closed: true },
        `closed:${req.user.id}`,
      );
      store.insert("job", req.user, {
        task: "cleanup",
        status: "queued",
        uploadIds,
        subject: account.subject,
        attemptCount: 0,
        nextAttemptAt: Date.now(),
      });
    });
    jobs.schedule();
    reply
      .header(
        "Set-Cookie",
        `session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${production ? "; Secure" : ""}`,
      )
      .code(202);
    return { status: "closing", requestedAt: now() };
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
  api("GET", "/tags", (req) => {
    const visible = new Set(
      [...store.list("record"), ...store.list("artifact")]
        .filter((s) => d.readable(s, req.user))
        .flatMap((s) => s.tagIds ?? []),
    );
    const q = string(req.query.q ?? "", "검색어", 100).toLocaleLowerCase();
    return page(
      db
        .prepare("SELECT * FROM tags")
        .all()
        .filter(
          (t) =>
            (t.ownerId === req.user.id || visible.has(t.id)) &&
            t.name.toLocaleLowerCase().includes(q),
        ),
      req.query,
      "name",
      "asc",
    );
  });
  api("POST", "/tags", (req, reply) => {
    const name = string(req.body.name, "태그", 40, 1)
      .replace(/^#/, "")
      .normalize("NFKC");
    if (!name) fail(422, "INVALID_TAG", "태그 이름을 입력해주세요.");
    const normalized = name.toLocaleLowerCase("ko").replace(/\s+/g, " ");
    db.prepare(
      "INSERT INTO tags VALUES(?,?,?,?) ON CONFLICT(ownerId,normalizedName) DO NOTHING",
    ).run(id(), req.user.id, name, normalized);
    reply.code(201);
    return {
      tag: db
        .prepare(
          "SELECT id,name FROM tags WHERE ownerId=? AND normalizedName=?",
        )
        .get(req.user.id, normalized),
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
  api("PUT", "/uploads/:uploadId/content", async (req, reply) => {
    const u = d.own(req.params.uploadId, req.user, "upload");
    if (u.status !== "pending" || u.expiresAt < Date.now())
      fail(409, "UPLOAD_EXPIRED", "파일을 다시 선택해주세요.");
    if (!Buffer.isBuffer(req.body) || req.body.length !== u.sizeBytes)
      fail(422, "FILE_SIZE_MISMATCH", "파일 크기가 일치하지 않아요.");
    await files.write(u.id, req.body);
    reply.code(204);
  });
  api("POST", "/uploads/:uploadId/complete", async (req) => {
    let u = d.own(req.params.uploadId, req.user, "upload");
    if (u.status !== "pending")
      return {
        uploadId: u.id,
        status: u.status,
        asset: u.status === "ready" ? { id: u.id } : null,
      };
    const b = await files.read(u.id);
    if (!b) fail(422, "UPLOAD_INCOMPLETE", "파일 전송을 먼저 완료해주세요.");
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
    if (from && to && from > to)
      fail(422, "INVALID_RANGE", "기간의 시작과 끝을 확인해주세요.");
    if (q.kind) choice(q.kind, ["link", "file"], "결과물 종류");
    if (q.kinds)
      for (const kind of String(q.kinds).split(","))
        choice(
          kind,
          ["record", "artifact", "reflection", "letter", "contribution"],
          "자료 종류",
        );
    const field = choice(
      q.sortBy ?? (personal ? "activityDate" : "createdAt"),
      ["activityDate", "createdAt"],
      "정렬 기준",
    );
    const order = choice(q.order ?? "desc", ["asc", "desc"], "정렬 순서");
    if (q.origin !== undefined)
      choice(q.origin, ["authored", "collaborated"], "기록 유형");
    if (q.visibility !== undefined)
      choice(q.visibility, ["private", "participants"], "공개 범위");
    const filtered = items.filter(
      (r) =>
        d.readable(r, user) &&
        (!q.visibility ||
          (r.visibility === "participants") ===
            (q.visibility === "participants")) &&
        (!personal || d.member(r, user) || r.ownerId === user.id) &&
        (!q.origin ||
          (q.origin === "authored"
            ? r.ownerId === user.id
            : r.ownerId !== user.id)) &&
        (!q.kinds ||
          String(q.kinds)
            .split(",")
            .includes(
              r.kind === "reflection_answer" ? "reflection" : r.kind,
            )) &&
        (!q.kind || (q.kind === "link" ? !!r.url : !r.url)) &&
        (!from || (r.activityDate ?? r.createdAt.slice(0, 10)) >= from) &&
        (!to || (r.activityDate ?? r.createdAt.slice(0, 10)) <= to) &&
        (!selectedTags.length ||
          selectedTags.some((t) =>
            (
              r.tagIds ??
              store.get(store.get(r.sourceEvidenceId)?.sourceId)?.tagIds ??
              []
            ).includes(t),
          )),
    );
    const result = page(
      filtered.map((r) => ({
        ...r,
        activityDate: r.activityDate ?? r.createdAt.slice(0, 10),
      })),
      q,
      field,
      order,
    );
    return { ...result, items: result.items.map((s) => d.sourceView(s, user)) };
  }
  for (const kind of ["record", "artifact"]) {
    const plural = kind === "record" ? "records" : "artifacts";
    api("GET", `/me/${plural}`, (req) =>
      sourceList(store.list(kind), req.user, req.query, true),
    );
    api("GET", `/${plural}/:id`, (req) => {
      const source = d.read(req.params.id, req.user, kind);
      return {
        [kind]: d.sourceView(source, req.user),
        ...social.detail(source, req.user),
      };
    });
    api("POST", `/${plural}`, (req, reply) => {
      const item = store.transaction(() => {
        const item = d.withEvidence(
          store.insert(kind, req.user, d.sourceInput(req.body, req.user, kind)),
          req.user,
        );
        if (kind === "record")
          jobs.recordPrompt({
            eventId: item.id,
            eventType: "record_created",
            recordId: item.id,
            recipientUserId: req.user.id,
          });
        return item;
      });
      reply.code(201);
      return { [kind]: d.sourceView(item, req.user) };
    });
    api("PATCH", `/${plural}/:id`, (req) => ({
      [kind]: store.transaction(() => {
        const existing = d.own(req.params.id, req.user, kind);
        const updated = d.sourceSave(
          existing,
          d.sourceInput(req.body, req.user, kind, existing),
          req.user,
        );
        jobs.cleanupUploads(existing.uploadIds, req.user);
        return d.sourceView(updated, req.user);
      }),
    }));
    api("DELETE", `/${plural}/:id`, (req, reply) => {
      store.transaction(() => {
        const existing = store.get(req.params.id);
        if (
          !existing ||
          existing.kind !== kind ||
          existing.ownerId !== req.user.id
        )
          fail(404, "NOT_FOUND", "자료를 찾을 수 없어요.");
        if (!existing.deletedAt) {
          store.save(existing, { deletedAt: now() });
          jobs.cleanupUploads(existing.uploadIds, req.user);
        }
      });
      reply.code(204);
    });
  }
  // shortcut: list filtering is in memory for this first pilot; move permission-aware pagination to SQL before a large rollout.
  api("GET", "/feed", (req) =>
    sourceList(store.list("record"), req.user, req.query),
  );
  api("GET", "/search", (req) => {
    const term = string(req.query.q ?? "", "검색어", 100).toLocaleLowerCase();
    return sourceList(
      [
        ...store.list("record"),
        ...store.list("artifact"),
        ...store.list("reflection_answer"),
      ].filter((r) =>
        `${r.title ?? ""} ${r.caption ?? ""} ${r.text ?? ""}`
          .toLocaleLowerCase()
          .includes(term),
      ),
      req.user,
      req.query,
      true,
    );
  });
  api("GET", "/me/materials", (req) => {
    const term = string(req.query.q ?? "", "검색어", 100).toLocaleLowerCase();
    const items = [
      "record",
      "artifact",
      "reflection_answer",
      "contribution",
      "letter",
    ]
      .flatMap((kind) => store.list(kind))
      .filter(
        (s) =>
          d.readable(s, req.user) &&
          (s.kind !== "letter" ||
            (s.status === "ready" && !s.hidden && s.selectedBlockIds.length)) &&
          (!s.evidenceId ||
            d.evidence(d.viewerEvidence(s, req.user), req.user).sourceStatus !==
              "unavailable"),
      );
    return sourceList(
      items.filter((r) =>
        `${r.title ?? ""} ${r.caption ?? ""} ${r.text ?? ""} ${r.role ?? ""} ${r.kind === "letter" ? "성장 편지" : ""}`
          .toLocaleLowerCase()
          .includes(term),
      ),
      req.user,
      req.query,
      true,
    );
  });
  social.install(api, jobs, sourceList);
  jobs.install(api, internal);
  api("POST", "/link-previews", (req) => linkPreview(req.body.url));
  api("GET", "/me/site/chapters", (req) => {
    const items = [...store.list("record"), ...store.list("artifact")].filter(
      (s) => d.readable(s, req.user),
    );
    const groups = new Map();
    for (const source of items)
      for (const key of source.tagIds.length
        ? source.tagIds
        : [source.activityDate.slice(0, 7)]) {
        const group = groups.get(key) ?? {
          id: key,
          title:
            db.prepare("SELECT name FROM tags WHERE id=?").get(key)?.name ??
            key,
          items: [],
        };
        group.items.push(d.sourceView(source, req.user));
        groups.set(key, group);
      }
    return { items: [...groups.values()] };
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
    const record = d.read(
      string(body.recordId, "기록", 100, 1),
      req.user,
      "record",
    );
    string(record.caption, "기록의 글", 5000, 1);
    return withAiBudget(store, req.user, async () => {
      const questions = await ai.questions(record);
      const result = d.startReflection(req.user, body, {
        questions,
        model: ai.model,
        sourceVersion: record.version,
      });
      reply.code(201);
      return result;
    });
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
    const result = d.answer(req.user, req.params.id, req.body);
    jobs.completed(
      req.user,
      d.own(req.params.id, req.user, "reflection_session"),
    );
    return result;
  });
  api("POST", "/reflection-sessions/:id/reroll", async (req) => {
    const s = d.own(req.params.id, req.user, "reflection_session");
    const current = d.question(s, req.user);
    if (!current) fail(409, "QUESTION_CHANGED", "진행 중인 질문이 없어요.");
    const taken = s.questions ?? [];
    const other = (list) => {
      const left = list.filter((t) => t !== current.text && !taken.includes(t));
      return left[Math.floor(Math.random() * left.length)];
    };
    let text;
    if (s.questionSource === "ai" && ai.enabled && s.recordId) {
      const record = d.read(s.recordId, req.user, "record");
      // ponytail: 다른 질문 받기는 횟수 제한 없음(요청). 하루 100회는 비용 폭주 방지용 안전선
      text = await withAiBudget(
        store,
        req.user,
        async () => other(await ai.questions(record)),
        { scope: "reroll", limit: 100 },
      );
    } else text = other(d.altQuestionTexts);
    if (!text) fail(409, "NO_OTHER_QUESTION", "다른 질문을 찾지 못했어요.");
    return d.swapQuestion(
      d.own(s.id, req.user, "reflection_session"),
      req.user,
      text,
    );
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
        store.save(q, { skipped: true }, { bump: false });
        patch = {
          questionIndex: s.questionIndex + 1,
          status: s.questionIndex >= 2 ? "completed" : "active",
        };
      }
      const next = store.save(s, patch, { bump: false });
      jobs.completed(req.user, next);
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
      source: e.source ? d.sourceView(e.source, req.user) : null,
      question:
        e.source?.kind === "reflection_answer" && e.source.questionId
          ? store.get(e.source.questionId)?.text
          : undefined,
      capabilities: {
        canUse: e.sourceStatus !== "unavailable",
        canShare:
          e.sourceStatus === "current" && d.canShare(e.source, req.user),
      },
    };
  });
  api("GET", "/me/site", (req) => {
    const s = d.site(req.user);
    return {
      site: s,
      theme: d.themeOf(req.user.id),
      ...d.preview(s.sections, req.user),
    };
  });
  api("PUT", "/me/site/theme", (req) => ({
    theme: d.setTheme(req.user.id, req.body ?? {}),
  }));
  api("GET", "/me/site-drafts", (req) =>
    page(
      store
        .list("draft")
        .filter((x) => x.ownerId === req.user.id && x.status !== "applied"),
      req.query,
    ),
  );
  api("POST", "/site-drafts", (req, reply) => {
    reply.code(201);
    return { draft: d.createDraft(req.user, req.body ?? {}) };
  });
  api("GET", "/site-drafts/:id", (req) => ({
    draft: d.own(req.params.id, req.user, "draft"),
    assistantMessages: store
      .list("assistant_message")
      .filter((m) => m.draftId === req.params.id)
      .reverse(),
    job: store.list("job").find((j) => j.draftId === req.params.id) ?? null,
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
    let sections = s.sections.filter((x) => selected.includes(x.id));
    if (req.query.evidenceIds !== undefined) {
      const materials = ids(
        req.query.evidenceIds.split(",").filter(Boolean),
        "공개 자료",
      );
      if (
        materials.some(
          (key) =>
            !sections.some((section) => section.evidenceIds.includes(key)),
        )
      )
        fail(
          422,
          "INVALID_SELECTION",
          "선택한 섹션의 자료만 공개할 수 있어요.",
        );
      sections = sections.map((section) => ({
        ...section,
        displayEvidenceIds: section.evidenceIds.filter((key) =>
          materials.includes(key),
        ),
      }));
    }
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
          profile: { nickname: req.user.nickname, bio: req.user.bio },
          theme: d.themeOf(req.user.id),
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
      profile: snapshot.profile ?? { nickname: owner.nickname, bio: owner.bio },
      sections: d.preview(snapshot.sections, owner, true).renderedSections,
      snapshotVersion: snapshot.snapshotVersion,
      theme: snapshot.theme?.color ? snapshot.theme : d.DEFAULT_THEME,
    };
  }
  api("GET", "/sites/:token", (req) => shared(req.params.token), true);
  api(
    "GET",
    "/assets/:id",
    async (req, reply) => {
      const upload = d.find(req.params.id, "upload");
      if (upload.status !== "ready")
        fail(404, "NOT_FOUND", "파일을 찾을 수 없어요.");
      let allowed = req.user?.id === upload.ownerId;
      if (!allowed && req.user)
        allowed = store
          .list("profile")
          .some(
            (p) =>
              p.profileUploadId === upload.id &&
              d.activeUser(p.ownerId) &&
              !d.blocked(p.ownerId, req.user.id),
          );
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
      const bytes = await files.read(upload.id);
      if (!bytes) fail(404, "NOT_FOUND", "파일을 찾을 수 없어요.");
      reply.type(upload.mimeType);
      if (upload.mimeType === "application/pdf")
        reply.header(
          "Content-Disposition",
          `attachment; filename="document.pdf"`,
        );
      return reply.send(bytes);
    },
    true,
  );
  api("GET", "/health", () => ({ status: "ok" }), true);
  return app;
}
