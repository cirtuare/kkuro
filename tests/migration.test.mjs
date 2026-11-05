import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database } from "../server/db.mjs";
import { domain } from "../server/domain.mjs";

test("legacy school records become private, tags separate by owner, data and versions survive reopening", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kkuro-migration-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "kkuro.sqlite");
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY,subject TEXT NOT NULL UNIQUE,schoolId TEXT NOT NULL,nickname TEXT NOT NULL,bio TEXT NOT NULL DEFAULT '',createdAt TEXT NOT NULL);
    CREATE TABLE documents(id TEXT PRIMARY KEY,kind TEXT NOT NULL,ownerId TEXT NOT NULL REFERENCES users(id),schoolId TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,createdAt TEXT NOT NULL,updatedAt TEXT NOT NULL,deletedAt TEXT,body TEXT NOT NULL);
    CREATE INDEX documents_school_kind ON documents(schoolId,kind,createdAt);
    CREATE TABLE tags(id TEXT PRIMARY KEY,schoolId TEXT NOT NULL,name TEXT NOT NULL,normalizedName TEXT NOT NULL,UNIQUE(schoolId,normalizedName));
    INSERT INTO tags VALUES('shared-tag','school','프로젝트','프로젝트');
    INSERT INTO tags VALUES('unused-tag','school','미사용','미사용');
  `);
  for (const owner of ["alice", "bob"]) {
    old
      .prepare("INSERT INTO users VALUES(?,?,?,?,?,?)")
      .run(owner, owner, "school", owner, "", "2026-11-05");
    old
      .prepare("INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?)")
      .run(
        owner + "-record",
        "record",
        owner,
        "school",
        7,
        "2026-11-05",
        "2026-11-05",
        null,
        JSON.stringify({
          schoolId: "school",
          visibility: "school",
          caption: "기존 기록",
          tagIds: ["shared-tag"],
        }),
      );
  }
  old.close();
  let store = database(path);
  const tags = [];
  try {
    const d = domain(store);
    for (const owner of ["alice", "bob"]) {
      const record = d.read(owner + "-record", { id: owner }, "record");
      assert.equal(record.visibility, "private");
      assert.equal(record.caption, "기존 기록");
      assert.equal(record.version, 7);
      assert.equal("schoolId" in record, false);
      assert.equal(
        d.readable(record, { id: owner === "alice" ? "bob" : "alice" }),
        false,
      );
      const tag = store.db
        .prepare("SELECT * FROM tags WHERE id=?")
        .get(record.tagIds[0]);
      assert.equal(tag.name, "프로젝트");
      assert.equal(tag.ownerId, owner);
      tags.push(tag.id);
    }
    assert.notEqual(tags[0], tags[1]);
    assert.equal(
      store.db.prepare("SELECT COUNT(*) AS n FROM legacy_school_tags").get().n,
      2,
    );
    assert.equal(
      store.db.prepare("SELECT * FROM users WHERE id='alice'").get().schoolId,
      undefined,
    );
  } finally {
    store.db.close();
  }
  store = database(path);
  try {
    assert.deepEqual(store.get("alice-record").tagIds, [tags[0]]);
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM tags").get().n, 2);
  } finally {
    store.db.close();
  }
});
