import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.mjs";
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
let md = `# API 구현 현황\n\n활성 계약 83개 중 ${implemented.length}개 경로가 초기 범위로 연결되어 있습니다. 경로가 있다는 뜻이며, 전체 기능 계약 완료를 의미하지 않습니다. 개인 흐름 밖의 처리와 미구현 세부항목은 [구현 현황](implementation.md)을 봅니다.\n\n명세 경로 앞에는 실제 서버에서 \`/api\`가 붙습니다. API-012·013은 통합했고 API-055는 초기 제외했습니다. 추가 전송/화면 조회 경로는 표 아래에 적습니다.\n\n| ID | 기능 | Method | 경로 | 상태 |\n|---|---|---|---|---|\n`;
for (const r of rows) {
  const status =
    r.D === "—"
      ? "통합/초기 제외"
      : routes.has(`${r.D} ${normalize(r.E)}`)
        ? "초기 범위 연결"
        : "미구현";
  md += `| ${r.A} | ${r.C.replaceAll("|", "/")} | ${r.D} | \`${r.E}\` | ${status} |\n`;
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
