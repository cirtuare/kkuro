import test from "node:test";
import assert from "node:assert/strict";
import { createOpenRouter } from "../server/openrouter.mjs";

const questions = [
  "기억에 남는 순간은 뭐야?",
  "어떤 선택을 했어?",
  "다음엔 뭘 바꿔볼까?",
];
const reply = (
  content = JSON.stringify({ questions }),
  finish_reason = "stop",
) =>
  new Response(
    JSON.stringify({ choices: [{ finish_reason, message: { content } }] }),
    {
      headers: { "content-type": "application/json" },
    },
  );

test("OpenRouter uses a bounded, private server request with only the selected record text", async () => {
  let called = 0;
  const client = createOpenRouter({
    apiKey: "secret-test",
    model: "test/model",
    fetchImpl: async (url, init) => {
      called++;
      assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
      assert.equal(
        new Headers(init.headers).get("Authorization"),
        "Bearer secret-test",
      );
      assert.ok(init.signal instanceof AbortSignal);
      const body = JSON.parse(init.body);
      assert.equal(body.model, "test/model");
      assert.equal(body.max_tokens, 800);
      assert.equal(body.provider.data_collection, "deny");
      assert.equal(body.provider.zdr, true);
      assert.equal(body.provider.allow_fallbacks, false);
      assert.equal(body.response_format.json_schema.strict, true);
      assert.deepEqual(JSON.parse(body.messages[1].content), {
        caption: "인터뷰를 했어.",
        activityDate: "2026-11-05",
      });
      assert.doesNotMatch(
        init.body,
        /private@example|private-photo|secret-test/,
      );
      return reply();
    },
  });
  assert.deepEqual(
    await client.questions({
      caption: "인터뷰를 했어.",
      activityDate: "2026-11-05",
      email: "private@example",
      uploadIds: ["private-photo"],
    }),
    questions,
  );
  assert.equal(called, 1);
});

test("missing key never sends a paid request", async () => {
  const client = createOpenRouter({
    apiKey: "",
    fetchImpl: () => {
      assert.fail("must not fetch");
    },
  });
  assert.equal(client.enabled, false);
  await assert.rejects(client.questions({ caption: "기록" }), {
    code: "AI_NOT_CONFIGURED",
  });
});

test("provider budget/errors and malformed or incomplete responses are sanitized, without retries", async () => {
  for (const [response, code] of [
    [
      new Response("secret-provider-body", { status: 402 }),
      "AI_BUDGET_EXHAUSTED",
    ],
    [new Response("secret-provider-body", { status: 429 }), "AI_UNAVAILABLE"],
    [
      new Response(
        JSON.stringify({ error: { message: "secret-provider-body" } }),
      ),
      "AI_UNAVAILABLE",
    ],
    [reply("not JSON"), "AI_INVALID_RESPONSE"],
    [reply(JSON.stringify({ questions: ["하나?"] })), "AI_INVALID_RESPONSE"],
    [
      reply(JSON.stringify({ questions: ["반복", "반복", "반복"] })),
      "AI_INVALID_RESPONSE",
    ],
    [
      reply(JSON.stringify({ questions: ["가".repeat(241), "둘", "셋"] })),
      "AI_INVALID_RESPONSE",
    ],
    [reply(undefined, "length"), "AI_INVALID_RESPONSE"],
  ]) {
    let calls = 0;
    const client = createOpenRouter({
      apiKey: "secret-test",
      fetchImpl: async () => {
        calls++;
        return response;
      },
    });
    await assert.rejects(client.questions({ caption: "기록" }), (error) => {
      assert.equal(error.code, code);
      assert.doesNotMatch(error.message, /secret/);
      return true;
    });
    assert.equal(calls, 1);
  }
  const offline = createOpenRouter({
    apiKey: "secret-test",
    fetchImpl: async () => {
      throw new DOMException("secret-test", "TimeoutError");
    },
  });
  await assert.rejects(offline.questions({ caption: "기록" }), {
    code: "AI_UNAVAILABLE",
  });
});

test("letter and compose reject invented evidence, malformed blocks and unfinished output", async () => {
  const sources = [
    { evidenceId: "source-1", text: "나는 질문을 골랐다.", version: 1 },
  ];
  // 편지는 문단 주제를 받아 보관하고, 목록에 없는 주제는 거절한다
  const withTopic = {
    text: "배운 점",
    evidenceIds: ["source-1"],
    layout: "stack",
  };
  const topical = createOpenRouter({
    apiKey: "test",
    fetchImpl: async () =>
      reply(JSON.stringify({ blocks: [{ ...withTopic, topic: "배운 점" }] })),
  });
  assert.equal((await topical.letter({ sources }))[0].topic, "배운 점");
  const wrongTopic = createOpenRouter({
    apiKey: "test",
    fetchImpl: async () =>
      reply(JSON.stringify({ blocks: [{ ...withTopic, topic: "잡담" }] })),
  });
  await assert.rejects(wrongTopic.letter({ sources }), {
    code: "AI_INVALID_RESPONSE",
  });
  for (const method of ["letter", "compose"]) {
    let payload;
    const good = {
      blocks: [
        {
          text: "질문을 고른 경험",
          evidenceIds: ["source-1"],
          layout: "split",
        },
      ],
    };
    const client = createOpenRouter({
      apiKey: "test",
      fetchImpl: async (_, init) => {
        payload = JSON.parse(init.body);
        return reply(JSON.stringify(good));
      },
    });
    assert.deepEqual(await client[method]({ sources }), good.blocks);
    assert.equal(payload.max_tokens, 2500);
    assert.equal(payload.provider.zdr, true);
    for (const blocks of [
      [],
      [{ ...good.blocks[0], evidenceIds: ["invented"] }],
      [{ ...good.blocks[0], layout: "html" }],
      [{ ...good.blocks[0], text: "x".repeat(1501) }],
    ]) {
      const bad = createOpenRouter({
        apiKey: "test",
        fetchImpl: async () => reply(JSON.stringify({ blocks })),
      });
      await assert.rejects(bad[method]({ sources }), {
        code: "AI_INVALID_RESPONSE",
      });
    }
  }
});

test("chat returns a bounded reply from the model", async () => {
  const client = createOpenRouter({
    apiKey: "k",
    fetchImpl: async (_, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.max_tokens, 600);
      assert.equal(body.response_format.json_schema.name, "kkuro_reply");
      return reply(JSON.stringify({ reply: "그때 어떤 선택을 했어?" }));
    },
  });
  assert.equal(
    await client.chat([{ role: "user", text: "오늘 발표했어" }]),
    "그때 어떤 선택을 했어?",
  );
});
