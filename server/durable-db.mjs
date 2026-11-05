import { initializeSchema, documentStore } from "./store.mjs";

export function durableDatabase(storage) {
  const db = {
    exec: (sql) => storage.sql.exec(sql),
    prepare: (sql) => ({
      get: (...args) => storage.sql.exec(sql, ...args).toArray()[0],
      all: (...args) => storage.sql.exec(sql, ...args).toArray(),
      run: (...args) => storage.sql.exec(sql, ...args),
    }),
  };
  initializeSchema(db);
  return documentStore(db, (fn) => storage.transactionSync(fn));
}
