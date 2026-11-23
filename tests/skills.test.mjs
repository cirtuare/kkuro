import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./helpers.mjs";

test("record skills: create, validate, clear", async (t) => {
  const { call, user, record } = await setup(t);
  const alice = await user("alice");
  const r = await record(alice, { skills: ["협업 능력", "끈기", "끈기"] });
  assert.deepEqual(r.skills, ["협업 능력", "끈기"]);
  const patch = (skills) =>
    call("PATCH", `/records/${r.id}`, { skills }, alice.cookie);
  assert.equal((await patch(["요리"])).statusCode, 422);
  assert.equal((await patch("끈기")).statusCode, 422);
  assert.equal(
    (await patch(["협업 능력", "끈기", "자기 관리", "창의적 사고"])).statusCode,
    422,
  );
  const cleared = await patch([]);
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.deepEqual(cleared.json().record.skills, []);
});
