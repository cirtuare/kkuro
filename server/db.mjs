import { DatabaseSync } from "node:sqlite";
import { id, initializeSchema, documentStore } from "./store.mjs";
export { id, now } from "./store.mjs";

export function database(path) {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
  );
  initializeSchema(db);
  // Preserve legacy records and tag names while removing school-based access.
  if (
    db
      .prepare("PRAGMA table_info(users)")
      .all()
      .some((c) => c.name === "schoolId")
  ) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`ALTER TABLE tags RENAME TO legacy_school_tags;
        CREATE TABLE tags(id TEXT PRIMARY KEY,ownerId TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,normalizedName TEXT NOT NULL,UNIQUE(ownerId,normalizedName));
        DROP INDEX IF EXISTS documents_school_kind;
        ALTER TABLE documents DROP COLUMN schoolId;
        ALTER TABLE users DROP COLUMN schoolId;`);
      for (const row of db
        .prepare("SELECT id,ownerId,body FROM documents")
        .all()) {
        const { schoolId: _schoolId, ...body } = JSON.parse(row.body);
        if (body.visibility) body.visibility = "private";
        if (body.tagIds)
          body.tagIds = body.tagIds.map((key) => {
            const old = db
              .prepare("SELECT * FROM legacy_school_tags WHERE id=?")
              .get(key);
            if (!old) return key;
            let tag = db
              .prepare(
                "SELECT id FROM tags WHERE ownerId=? AND normalizedName=?",
              )
              .get(row.ownerId, old.normalizedName);
            if (!tag) {
              tag = { id: id() };
              db.prepare("INSERT INTO tags VALUES(?,?,?,?)").run(
                tag.id,
                row.ownerId,
                old.name,
                old.normalizedName,
              );
            }
            return tag.id;
          });
        db.prepare("UPDATE documents SET body=? WHERE id=?").run(
          JSON.stringify(body),
          row.id,
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      db.close();
      throw error;
    }
  }
  return documentStore(db, (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      db.exec("COMMIT");
      return value;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  });
}
