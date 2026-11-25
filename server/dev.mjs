import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const viteCli = fileURLToPath(
  new URL("../node_modules/vite/bin/vite.js", import.meta.url),
);
const children = [
  spawn(
    process.execPath,
    ["--watch", "--env-file-if-exists=.env", "server/start.mjs"],
    { stdio: "inherit" },
  ),
  spawn(process.execPath, [viteCli], { stdio: "inherit" }),
];
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    for (const child of children) child.kill(signal);
  });
for (const child of children)
  child.on("exit", (code) => {
    for (const other of children) if (other !== child) other.kill();
    process.exit(code ?? 0);
  });
