import Fastify, { LogController } from "fastify";
import rateLimit from "@fastify/rate-limit";
import staticFiles from "@fastify/static";
import { existsSync, mkdirSync, readFileSync, copyFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createApp } from "./app.mjs";
import { database } from "./db.mjs";
import { localFiles } from "./files.mjs";
import { id, now } from "./store.mjs";

export async function createLocalApp(options = {}) {
  const dataDir = resolve(options.dataDir ?? process.env.DATA_DIR ?? "data");
  const http = Fastify({
    logger: options.logger ?? false,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 120000,
    genReqId: id,
  });
  await http.register(rateLimit, {
    max: options.rateLimitMax ?? 180,
    timeWindow: "1 minute",
  });
  http.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: 10 * 1024 * 1024 },
    (req, body, done) => done(null, body),
  );
  const app = await createApp({
    app: http,
    ...options,
    localStorage() {
      mkdirSync(dataDir, { recursive: true });
      return {
        store: database(join(dataDir, "kkuro.sqlite")),
        files: localFiles(join(dataDir, "uploads")),
      };
    },
    seedDemo(store, d, user) {
      const { db } = store;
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
            user.id,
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
    },
  });
  const timer =
    options.backgroundJobs === false
      ? null
      : setInterval(() => app.jobs.run().catch(() => undefined), 60000);
  timer?.unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await app.drain();
    app.store.db.close();
  });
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
