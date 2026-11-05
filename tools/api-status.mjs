import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalApp as createApp } from "../server/local-app.mjs";
const dataDir = mkdtempSync(join(tmpdir(), "kkuro-contract-"));
const app = await createApp({ dataDir, production: false, devAuth: false });
const normalize = (p) => p.replace(/\{[^}]+\}|:[A-Za-z]+/g, "{}");
const routes = new Set(
  app.apiRoutes.map((r) => `${r.method} ${normalize(r.path)}`),
);
const spec = JSON.parse(readFileSync("docs/specification.json", "utf8"));
const rows = spec["API 상세"]
  .slice(4)
  .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k[0], v])));
const implemented = rows.filter((r) => routes.has(`${r.D} ${normalize(r.E)}`));
// Keep the reviewed contract changes above the generated route table.
const intro = readFileSync("docs/api-status.md", "utf8").split(
  "| ID | 기능 |",
)[0];
let md =
  intro.replace(
    /활성 계약 83개 중 \d+개 경로/,
    `활성 계약 83개 중 ${implemented.length}개 경로`,
  ) + "| ID | 기능 | Method | 경로 | 상태 |\n|---|---|---|---|---|\n";
for (const r of rows) {
  const status =
    r.D === "—"
      ? "통합/초기 제외"
      : routes.has(`${r.D} ${normalize(r.E)}`)
        ? "초기 범위 연결"
        : "미구현";
  md += `| ${r.A} | ${(r.A === "API-003" ? "내 기록과 태그별 피드" : r.C).replaceAll("|", "/")} | ${r.D} | \`${r.E}\` | ${status} |\n`;
}
md += "\n## 추가 경로\n\n";
for (const r of app.apiRoutes)
  if (
    !rows.some((s) => s.D === r.method && normalize(s.E) === normalize(r.path))
  )
    md += `- \`${r.method} ${r.path}\`\n`;
writeFileSync("docs/api-status.md", md);
writeFileSync(
  "docs/implemented-routes.json",
  JSON.stringify(app.apiRoutes, null, 2) + "\n",
);
await app.close();
rmSync(dataDir, { recursive: true, force: true });
console.log(
  `${implemented.length}/83 contract paths; ${app.apiRoutes.length} total routes`,
);
