import { DurableObject } from "cloudflare:workers";
import { createApp } from "../server/app.mjs";
import { requestRouter } from "../server/router.mjs";
import { durableDatabase } from "../server/durable-db.mjs";
import { fail } from "../server/validation.mjs";

export class TestDatabase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const blobs = new Map();
    this.ready = ctx.blockConcurrencyWhile(async () => {
      this.app = await createApp({
        app: requestRouter(),
        store: durableDatabase(ctx.storage),
        production: false,
        devAuth: false,
        origin: "http://localhost:5173",
        async verifyProof(token) {
          if (!["alice", "bob", "elsewhere"].includes(token))
            fail(401, "INVALID_PROOF", "Invalid proof");
          return { subject: token };
        },
        defer: (p) => ctx.waitUntil(p),
        files: {
          async remove(id) {
            blobs.delete(id);
          },
          async write(id, bytes) {
            if (blobs.has(id)) fail(409, "UPLOAD_ALREADY_SENT", "Already sent");
            blobs.set(id, bytes);
          },
          async read(id) {
            return blobs.get(id) ?? null;
          },
        },
      });
    });
  }
  async fetch(request) {
    await this.ready;
    return this.app.fetch(request);
  }
}

export default {
  fetch(request, env) {
    return env.TEST_DB.getByName(
      request.headers.get("x-test-database") ?? "health",
    ).fetch(request);
  },
};
