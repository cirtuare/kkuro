import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createLocalApp as createApp } from "../server/local-app.mjs";
import { createApp as createSharedApp } from "../server/app.mjs";
import { requestRouter } from "../server/router.mjs";
import { database } from "../server/db.mjs";
import { localFiles } from "../server/files.mjs";

export const origin = "http://localhost:5173";
export const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==",
  "base64",
);
export async function setup(t, options = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "kkuro-test-"));
  const workerUrl = process.env.TEST_WORKER_URL;
  const testDatabase = randomUUID();
  const verifyProof = async (token) => {
    if (!["alice", "bob", "elsewhere"].includes(token))
      throw Object.assign(Error("Invalid proof"), {
        statusCode: 401,
        code: "INVALID_PROOF",
      });
    return { subject: token };
  };
  const config = {
    dataDir,
    origin,
    verifyProof,
    devAuth: false,
    ...options,
  };
  const native = process.env.TEST_FETCH_RUNTIME === "true";
  const app = workerUrl
    ? null
    : native
      ? await createSharedApp({
          ...config,
          app: requestRouter(),
          store: database(join(dataDir, "kkuro.sqlite")),
          files: localFiles(join(dataDir, "uploads")),
        })
      : await createApp(config);
  t.after(async () => {
    if (app) {
      await app.drain();
      if (native) app.store.db.close();
      else await app.close();
    }
    rmSync(dataDir, { recursive: true, force: true });
  });
  async function call(method, path, body, cookie, headers = {}) {
    if (native || workerUrl) {
      const dispatch = workerUrl ? fetch : (request) => app.fetch(request);
      const response = await dispatch(
        new Request((workerUrl ?? origin) + "/api" + path, {
          method,
          headers: {
            origin,
            "x-test-database": testDatabase,
            ...(cookie ? { cookie } : {}),
            ...(body !== undefined
              ? { "content-type": "application/json" }
              : {}),
            ...headers,
          },
          ...(body === undefined
            ? {}
            : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }),
        }),
      );
      const text = await response.text();
      return {
        statusCode: response.status,
        headers: Object.fromEntries(response.headers),
        body: text,
        json: () => JSON.parse(text),
      };
    }
    return app.inject({
      method,
      url: "/api" + path,
      payload: body,
      headers: { origin, ...(cookie ? { cookie } : {}), ...headers },
    });
  }
  async function user(name) {
    const r = await call("POST", "/auth/signup", {
      accountProof: name,
      nickname: name,
    });
    assert.equal(r.statusCode, 201, r.body);
    const cookie = r.headers["set-cookie"].split(";")[0];
    // AI 테스트용 사용자는 동의한 상태로 시작 (동의 관문 자체는 전용 테스트가 확인)
    if (options.ai?.enabled && !options.noConsent)
      await call("PATCH", "/me/preferences", { aiConsent: true }, cookie);
    return { cookie, ...r.json().user };
  }
  async function photo(u, bytes = png, mime = "image/png") {
    const r = await call(
      "POST",
      "/uploads",
      {
        purpose: "record_photo",
        filename: "test.png",
        mimeType: mime,
        sizeBytes: bytes.length,
      },
      u.cookie,
    );
    assert.equal(r.statusCode, 201, r.body);
    const uploadId = r.json().uploadId;
    const put = await call(
      "PUT",
      `/uploads/${uploadId}/content`,
      bytes,
      u.cookie,
      { "content-type": "application/octet-stream" },
    );
    assert.equal(put.statusCode, 204, put.body);
    return {
      id: uploadId,
      result: await call("POST", `/uploads/${uploadId}/complete`, {}, u.cookie),
    };
  }
  async function record(u, extra = {}) {
    const upload = await photo(u);
    assert.equal(upload.result.json().status, "ready");
    const r = await call(
      "POST",
      "/records",
      {
        uploadIds: [upload.id],
        caption: "처음의 기록",
        activityDate: "2026-11-05",
        visibility: "private",
        ...extra,
      },
      u.cookie,
    );
    assert.equal(r.statusCode, 201, r.body);
    return r.json().record;
  }
  async function draft(u, evidenceId) {
    const r = await call(
      "POST",
      "/site-drafts",
      { evidenceIds: [evidenceId] },
      u.cookie,
    );
    assert.equal(r.statusCode, 201, r.body);
    const d = r.json().draft;
    const sectionId = randomUUID();
    const section = await call(
      "PATCH",
      `/site-drafts/${d.id}/sections/${sectionId}`,
      {
        expectedVersion: d.version,
        action: "upsert",
        text: "나의 이야기",
        evidenceIds: [evidenceId],
      },
      u.cookie,
    );
    assert.equal(section.statusCode, 200, section.body);
    return { ...d, version: section.json().draftVersion, sectionId };
  }
  return { app, call, user, photo, record, draft };
}
