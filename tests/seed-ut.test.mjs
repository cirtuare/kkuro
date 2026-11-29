import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";
import { seed, SPEC } from "../tools/seed-ut-account.mjs";

// 시드 스크립트가 신규 계정에 UT용 더미 데이터를 정확히 채우고, 이미 채운 계정에는 다시 실행되지 않는지 확인
test("UT seed fills a fresh account once: onboarding, projects, records, artifacts, both letters", async (t) => {
  const { call, user } = await setup(t);
  const alice = await user("alice");
  const request = async (method, path, body, { headers, raw } = {}) => {
    const p = path.startsWith("/api") ? path.slice(4) : path;
    // 하네스는 본문이 있으면 content-type: application/json 을 붙인다. 업로드(raw)는 서버가 준
    // 'Content-Type' 헤더로 덮어써야 하는데 키 대소문자가 다르면 덮어쓰이지 않으므로 소문자로 맞춘다.
    const lower = Object.fromEntries(
      Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    const r = await call(method, p, body, alice.cookie, lower);
    if (r.statusCode === 204) return {};
    const json = r.body ? r.json() : {};
    assert.ok(
      r.statusCode < 400,
      `${method} ${p} → ${r.statusCode} ${r.body.slice(0, 160)}`,
    );
    return json;
  };
  const result = await seed(request);
  assert.equal(result.projects, SPEC.projects.length);
  assert.equal(result.records, SPEC.records.length);
  assert.equal(result.artifacts, SPEC.artifacts.length);
  assert.equal(result.letters, 2, "월간 편지 1통 + 프로젝트 편지 1통");

  // 마지막 프로젝트만 종료됐고 나머지는 진행 중
  const projects = (await request("GET", "/me/projects")).projects;
  assert.equal(projects.length, SPEC.projects.length);
  assert.deepEqual(
    projects.map((p) => [p.tag.name, p.ended]),
    SPEC.projects
      .map((name, i) => [name, i === SPEC.endedProject])
      .sort((a, b) => a[0].localeCompare(b[0])),
  );
  // 튜토리얼 기록 1개 + 시드 기록 6개, 결과물은 따로
  const records = (await request("GET", "/me/records?limit=50")).items;
  assert.equal(records.length, SPEC.records.length + 1);
  // 받는 날은 기본값(말일)으로 되돌려 둔다
  assert.equal((await request("GET", "/me/preferences")).letterDay ?? 0, 0);
  // 온보딩은 끝난 상태
  assert.equal((await request("GET", "/me/onboarding")).status, "complete");

  // 두 번째 실행은 거부 (이중 시드 방지)
  await assert.rejects(() => seed(request), /이미 데이터가 있는 계정/);
});
