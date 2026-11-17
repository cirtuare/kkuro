import { randomUUID } from "node:crypto";
export const id = () => randomUUID();
export const now = () => new Date().toISOString();

export function initializeSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,subject TEXT NOT NULL UNIQUE,nickname TEXT NOT NULL,bio TEXT NOT NULL DEFAULT '',createdAt TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS site_decor(userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS handles(userId TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,handle TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expiresAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,kind TEXT NOT NULL,ownerId TEXT NOT NULL REFERENCES users(id),version INTEGER NOT NULL DEFAULT 1,createdAt TEXT NOT NULL,updatedAt TEXT NOT NULL,deletedAt TEXT,body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS documents_owner_kind ON documents(ownerId,kind,createdAt);
    CREATE TABLE IF NOT EXISTS tags(id TEXT PRIMARY KEY,ownerId TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,normalizedName TEXT NOT NULL,UNIQUE(ownerId,normalizedName));
    CREATE TABLE IF NOT EXISTS message_keys(scope TEXT NOT NULL,key TEXT NOT NULL,payload TEXT NOT NULL,response TEXT NOT NULL,PRIMARY KEY(scope,key));
    CREATE TABLE IF NOT EXISTS sites(ownerId TEXT PRIMARY KEY REFERENCES users(id),version INTEGER NOT NULL,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS shares(token TEXT PRIMARY KEY,id TEXT NOT NULL UNIQUE,ownerId TEXT NOT NULL REFERENCES users(id),revoked INTEGER NOT NULL DEFAULT 0,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS previews(token TEXT PRIMARY KEY,ownerId TEXT NOT NULL REFERENCES users(id),expiresAt INTEGER NOT NULL,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_usage(userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,day TEXT NOT NULL,attempts INTEGER NOT NULL,PRIMARY KEY(userId,day));
    CREATE TABLE IF NOT EXISTS ai_reservations(userId TEXT PRIMARY KEY REFERENCES users(id),token TEXT NOT NULL,expiresAt INTEGER NOT NULL);
  `);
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
