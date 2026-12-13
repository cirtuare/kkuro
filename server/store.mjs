import { randomUUID } from "node:crypto";
export const id = () => randomUUID();
export const now = () => new Date().toISOString();

export function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,subject TEXT NOT NULL UNIQUE,nickname TEXT NOT NULL,bio TEXT NOT NULL DEFAULT '',createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS handles(userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,handle TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expiresAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,kind TEXT NOT NULL,ownerId TEXT NOT NULL REFERENCES users(id),version INTEGER NOT NULL DEFAULT 1,createdAt TEXT NOT NULL,updatedAt TEXT NOT NULL,deletedAt TEXT,body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS documents_owner_kind ON documents(ownerId,kind,createdAt);
    CREATE INDEX IF NOT EXISTS documents_kind ON documents(kind,deletedAt,createdAt);
    CREATE INDEX IF NOT EXISTS documents_status ON documents(kind,json_extract(body,'$.status'));
    CREATE INDEX IF NOT EXISTS documents_weekly ON documents(kind,json_extract(body,'$.weeklyEnabled'));
    CREATE TABLE IF NOT EXISTS tags(id TEXT PRIMARY KEY,ownerId TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,normalizedName TEXT NOT NULL,endedAt TEXT,UNIQUE(ownerId,normalizedName));
    CREATE TABLE IF NOT EXISTS message_keys(scope TEXT NOT NULL,key TEXT NOT NULL,payload TEXT NOT NULL,response TEXT NOT NULL,PRIMARY KEY(scope,key));
    CREATE TABLE IF NOT EXISTS ai_usage(userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,day TEXT NOT NULL,attempts INTEGER NOT NULL,PRIMARY KEY(userId,day));
    CREATE TABLE IF NOT EXISTS ai_spend(userId TEXT PRIMARY KEY,micro INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_reservations(userId TEXT PRIMARY KEY REFERENCES users(id),token TEXT NOT NULL,expiresAt INTEGER NOT NULL);
  `);
  // 이미 만든 DB에는 프로젝트 종료 시각 열이 없다
  if (
    !db
      .prepare("PRAGMA table_info(tags)")
      .all()
      .some((c) => c.name === "endedAt")
  )
    db.exec("ALTER TABLE tags ADD COLUMN endedAt TEXT");
}

export function documentStore(db, transaction) {
  let transactionDepth = 0;
  const unpack = (r) =>
    r
      ? {
          ...JSON.parse(r.body),
          id: r.id,
          kind: r.kind,
          ownerId: r.ownerId,
          version: r.version,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          deletedAt: r.deletedAt,
        }
      : null;
  return {
    db,
    transaction(fn) {
      if (transactionDepth) return fn();
      return transaction(() => {
        transactionDepth++;
        try {
          return fn();
        } finally {
          transactionDepth--;
        }
      });
    },
    get(key) {
      return unpack(db.prepare("SELECT * FROM documents WHERE id=?").get(key));
    },
    list(kind) {
      return db
        .prepare(
          "SELECT * FROM documents WHERE kind=? AND deletedAt IS NULL ORDER BY createdAt DESC,id DESC",
        )
        .all(kind)
        .map(unpack);
    },
    // 처리 대기 항목만(상태 인덱스): 알람이 job·prompt·notification 전체를 매번 읽지 않게 한다
    active(kind, statuses) {
      return db
        .prepare(
          `SELECT * FROM documents INDEXED BY documents_status WHERE kind=? AND deletedAt IS NULL AND json_extract(body,'$.status') IN (${statuses.map(() => "?").join(",")}) ORDER BY createdAt DESC,id DESC`,
        )
        .all(kind, ...statuses)
        .map(unpack);
    },
    insert(kind, user, body, key = id()) {
      const t = now();
      db.prepare(
        "INSERT INTO documents(id,kind,ownerId,createdAt,updatedAt,body) VALUES(?,?,?,?,?,?)",
      ).run(key, kind, user.id, t, t, JSON.stringify(body));
      return this.get(key);
    },
    save(doc, patch, { bump = true } = {}) {
      const next = { ...doc, ...patch };
      db.prepare(
        "UPDATE documents SET body=?,version=?,updatedAt=?,deletedAt=? WHERE id=?",
      ).run(
        JSON.stringify(next),
        doc.version + (bump ? 1 : 0),
        now(),
        next.deletedAt ?? null,
        doc.id,
      );
      return this.get(doc.id);
    },
  };
}
