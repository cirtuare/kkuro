import { createLocalApp } from "../server/local-app.mjs";
const app = await createLocalApp({
  dataDir: process.env.DATA_DIR,
  origin: process.env.APP_ORIGIN,
  production: false,
  devAuth: true,
  rateLimitMax: 10000,
  async verifyProof(token) {
    if (typeof token !== "string" || !/^browser-[a-z0-9-]+$/.test(token))
      throw Object.assign(Error("Test proof only"), {
        statusCode: 401,
        code: "INVALID_PROOF",
      });
    return { subject: token };
  },
  ai: {
    enabled: true,
    model: "browser-fixture",
    async questions() {
      return [
        "그날 무엇을 했어?",
        "무슨 역할을 맡았어?",
        "다음에는 무엇을 바꿀까?",
      ];
    },
    async compose({ sources }) {
      return [
        {
          text: "함께 질문을 고르며 내 역할을 발견했습니다.",
          evidenceIds: [sources[0].evidenceId],
          layout: "split",
        },
      ];
    },
    async letter({ sources }) {
      return [
        {
          text: "질문을 고른 네 선택이 기록에 남아 있어. 다음의 시도도 기다릴게.",
          evidenceIds: [sources[0].evidenceId],
          layout: "stack",
          topic: "깨달은 점",
        },
      ];
    },
  },
});
await app.listen({ host: "127.0.0.1", port: 4173 });
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, async () => {
    await app.close();
    process.exit();
  });
