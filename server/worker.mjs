import { DurableObject } from "cloudflare:workers";
import { requestRouter } from "./router.mjs";
import { createApp } from "./app.mjs";
import { durableDatabase } from "./durable-db.mjs";
import { supabaseFiles } from "./supabase-files.mjs";
import { createOpenRouter } from "./openrouter.mjs";
import { createClient } from "@supabase/supabase-js";

// shortcut: one SQLite Durable Object suits the initial pilot; partition data before a larger rollout.
export class KkuroDatabase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ready = ctx.blockConcurrencyWhile(async () => {
      this.app = await createApp({
        app: requestRouter(),
        production: true,
        devAuth: false,
        utEmailLogin: env.UT_EMAIL_LOGIN === "true",
        origin: env.APP_ORIGIN,
        supabaseUrl: env.SUPABASE_URL,
        supabaseKey: env.SUPABASE_ANON_KEY,
        store: durableDatabase(ctx.storage),
        files: supabaseFiles(env.SUPABASE_URL, env.SUPABASE_STORAGE_KEY),
        ai: createOpenRouter({
          apiKey: env.OPENROUTER_API_KEY,
          model: env.OPENROUTER_MODEL,
        }),
        defer: (promise) => ctx.waitUntil(promise),
        internalToken: env.INTERNAL_JOB_TOKEN,
        async deleteIdentity(subject) {
          const client = createClient(
            env.SUPABASE_URL,
            env.SUPABASE_STORAGE_KEY,
            { auth: { persistSession: false } },
          );
          const { error } = await client.auth.admin.deleteUser(subject);
          if (error && error.status !== 404)
            throw Error("Identity deletion pending");
        },
      });
      if ((await ctx.storage.getAlarm()) === null && this.app.jobs.nextWake())
        await ctx.storage.setAlarm(this.app.jobs.nextWake());
    });
  }

  async fetch(request) {
    await this.ready;
    const response = await this.app.fetch(request);
    // 알람이 이미 1분 안에 걸려 있으면 대기 항목 조회를 건너뛴다 (요청마다 읽기 비용을 아끼기 위해)
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > Date.now() + 60000) {
      const next = this.app.jobs.nextWake();
      if (next && (alarm === null || next < alarm))
        await this.ctx.storage.setAlarm(next);
    }
    return response;
  }
  async alarm() {
    await this.ready;
    try {
      await this.app.jobs.run();
    } finally {
      const next = this.app.jobs.nextWake();
      if (next) await this.ctx.storage.setAlarm(next);
    }
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith("/api/")) {
      const instance = env.KKURO_DB.getByName("kkuro-v1", {
        locationHint: "apac",
      });
      return instance.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
