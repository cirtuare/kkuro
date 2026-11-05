import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { once } from "node:events";

const dir = mkdtempSync(join(tmpdir(), "kkuro-workerd-"));
const url = "http://127.0.0.1:8788";
const worker = spawn(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "dev",
    "--config",
    "tests/wrangler.jsonc",
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    "8788",
    "--persist-to",
    dir,
  ],
  {
    env: {
      ...process.env,
      WRANGLER_LOG_PATH: join(dir, "logs"),
      WRANGLER_SEND_METRICS: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
const stopped = once(worker, "exit");
let logs = "";
worker.stdout.on("data", (data) => {
  logs += data;
});
worker.stderr.on("data", (data) => {
  logs += data;
});
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      ready = (
        await fetch(url + "/api/health", { signal: AbortSignal.timeout(1000) })
      ).ok;
    } catch {}
    if (ready || worker.exitCode !== null) break;
    await setTimeout(250);
  }
  if (!ready) throw Error("Worker did not start\n" + logs);
  const tests = spawn(
    process.execPath,
    [
      "--test",
      "--test-name-pattern",
      "identity proof|upload verifies|record and artifact|reflection resend|only drafts|sharing binds|preview must|community:|activity: contracts",
      "tests/api.test.mjs",
      "tests/community.test.mjs",
      "tests/activity.test.mjs",
    ],
    {
      env: { ...process.env, TEST_WORKER_URL: url },
      stdio: "inherit",
    },
  );
  const [code] = await once(tests, "exit");
  process.exitCode = code ?? 1;
  if (code) console.error(logs);
} finally {
  worker.kill("SIGTERM");
  await stopped;
  rmSync(dir, { recursive: true, force: true });
}
