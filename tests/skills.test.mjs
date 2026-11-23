import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("record skills: free input up to 5, trimmed and deduped, clearable", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const r = await record(alice, { skills: ["협업 능력", " 요리 ", "요리"] });
  assert.deepEqual(r.skills, ["협업 능력", "요리"]);
  const patch = (skills) =>
    call("PATCH", `/records/${r.id}`, { skills }, alice.cookie);
  assert.equal((await patch("끈기")).statusCode, 422);
  assert.equal((await patch([""])).statusCode, 422);
  assert.equal((await patch(["가나다라마바사아자차카타파"])).statusCode, 422);
  assert.equal((await patch(["a", "b", "c", "d", "e", "f"])).statusCode, 422);
  const five = await patch(["a", "b", "c", "d", "e"]);
  assert.equal(five.statusCode, 200, five.body);
  const cleared = await patch([]);
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.deepEqual(cleared.json().record.skills, []);
});
