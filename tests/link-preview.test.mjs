import test from "node:test";
import assert from "node:assert/strict";
import { linkPreview } from "../server/link-preview.mjs";
test("link preview never follows custom, private or redirected targets and safely falls back", async () => {
  for (const input of [
    "https://127.0.0.1",
    "https://169.254.169.254",
    "https://github.com.evil.invalid",
    "https://github.com:8443/x",
    "https://example.com/",
  ]) {
    assert.equal(
      (await linkPreview(input, () => assert.fail("no network"))).status,
      "unavailable",
    );
  }
  await assert.rejects(linkPreview("http://github.com"), {
    code: "INVALID_INPUT",
  });
  let calls = 0;
  assert.equal(
    (
      await linkPreview("https://github.com/x", async () => {
        calls++;
        return new Response(null, {
          status: 302,
          headers: { location: "https://127.0.0.1/private" },
        });
      })
    ).status,
    "unavailable",
  );
  assert.equal(calls, 1);
  const ready = await linkPreview("https://github.com/x", async (_, init) => {
    assert.equal(init.redirect, "manual");
    return new Response("<head><title>Project &amp; Notes</title></head>", {
      headers: { "content-type": "text/html" },
    });
  });
  assert.equal(ready.title, "Project & Notes");
  assert.equal(ready.imageUrl, null);
  assert.equal(
    (
      await linkPreview("https://github.com/x", async () => {
        throw Error("timeout");
      })
    ).status,
    "unavailable",
  );
});
