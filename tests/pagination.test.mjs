import test from "node:test";
import assert from "node:assert/strict";
import { page } from "../server/validation.mjs";
test("keyset cursor remains stable after deletion, equal dates and sort direction", () => {
  const rows = [
    { id: "a", createdAt: "2026-11-05", sequence: 1 },
    { id: "b", createdAt: "2026-11-05", sequence: 2 },
    { id: "c", createdAt: "2026-11-06", sequence: 3 },
  ];
  const first = page(rows, { limit: 1 });
  assert.equal(first.items[0].id, "c");
  const second = page(
    rows.filter((r) => r.id !== "c"),
    { limit: 1, cursor: first.nextCursor },
  );
  assert.equal(second.items[0].id, "b");
  const third = page(rows, { limit: 1, cursor: second.nextCursor });
  assert.equal(third.items[0].id, "a");
  assert.equal(third.nextCursor, null);
  const ascending = page(rows, { limit: 1 }, "sequence", "asc");
  assert.equal(ascending.items[0].id, "a");
  assert.equal(
    page(rows, { limit: 1, cursor: ascending.nextCursor }, "sequence", "asc")
      .items[0].id,
    "b",
  );
  assert.throws(
    () => page(rows, { cursor: ascending.nextCursor }),
    /다시 확인/,
  );
  assert.throws(() => page(rows, { limit: 101 }), /확인/);
});
