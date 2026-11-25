import { test, expect, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const origin = "http://127.0.0.1:4173";
async function request(
  context: BrowserContext,
  method: string,
  path: string,
  data?: unknown,
) {
  const response = await context.request.fetch(origin + "/api" + path, {
    method,
    data,
    headers: { origin },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.status() === 204 ? null : response.json();
}
async function signup(context: BrowserContext, name: string) {
  return (
    await request(context, "POST", "/auth/signup", {
      accountProof: `browser-${name}-${Date.now()}`,
      nickname: name,
    })
  ).user;
}
async function seed(context: BrowserContext) {
  const bytes = readFileSync("public/demo/interview.png");
  const u = await request(context, "POST", "/uploads", {
    purpose: "record_photo",
    filename: "interview.png",
    mimeType: "image/png",
    sizeBytes: bytes.length,
  });
  const upload = await context.request.put(
    origin + "/api" + u.uploadUrl.replace(/^\/api/, ""),
    {
      data: bytes,
      headers: { origin, "content-type": "application/octet-stream" },
    },
  );
  expect(upload.status()).toBe(204);
  await request(context, "POST", `/uploads/${u.uploadId}/complete`, {});
  return (
    await request(context, "POST", "/records", {
      uploadIds: [u.uploadId],
      caption: "함께 질문을 고른 순간",
      activityDate: "2026-11-05",
      moods: ["뿌듯해요"],
    })
  ).record;
}
async function completeOnboarding(context: BrowserContext) {
  const initial = await request(context, "GET", "/me/onboarding");
  if (initial.status === "complete") return;
  if (initial.step === "start")
    await request(context, "PATCH", "/me/onboarding", {
      action: "stage",
      step: "photo",
    });
  let state = await request(context, "GET", "/me/onboarding");
  if (state.step === "photo") {
    const bytes = readFileSync("public/demo/interview.png");
    const upload = await request(context, "POST", "/uploads", {
      purpose: "record_photo",
      filename: "interview.png",
      mimeType: "image/png",
      sizeBytes: bytes.length,
    });
    const put = await context.request.put(
      origin + "/api" + upload.uploadUrl.replace(/^\/api/, ""),
      {
        data: bytes,
        headers: { origin, "content-type": "application/octet-stream" },
      },
    );
    expect(put.status()).toBe(204);
    await request(context, "POST", `/uploads/${upload.uploadId}/complete`, {});
    state = await request(context, "PATCH", "/me/onboarding", {
      action: "stage",
      step: "mood",
      uploadId: upload.uploadId,
    });
  }
  if (state.step === "mood")
    state = await request(context, "PATCH", "/me/onboarding", {
      action: "stage",
      step: "save",
    });
  if (state.step === "save") {
    const attemptId = state.attemptId ?? randomUUID();
    if (!state.attemptId)
      state = await request(context, "PATCH", "/me/onboarding", {
        action: "prepareRecord",
        attemptId,
      });
    if (!state.recordId) {
      const record = await request(context, "POST", "/records", {
        uploadIds: [state.uploadId],
        caption: "온보딩 기록",
        activityDate: "2026-11-24",
        moods: ["뿌듯해요"],
        onboardingAttemptId: attemptId,
      });
      state = record.onboarding;
    }
  }
  if (state.step === "reflect") {
    const response = await request(context, "POST", "/reflection-sessions", {
      recordId: state.recordId,
      mode: "manual",
    });
    state = await request(context, "GET", "/me/onboarding");
    let question = response.question;
    let index = state.answerCount ?? 0;
    while (question && index < 3) {
      const next = await request(
        context,
        "POST",
        `/reflection-sessions/${state.sessionId}/answers`,
        {
          questionId: question.id,
          clientMessageId: randomUUID(),
          text: `답변 ${index + 1}`,
        },
      );
      question = next.nextQuestion;
      index++;
    }
    state = await request(context, "GET", "/me/onboarding");
  }
  expect(state.status).toBe("complete");
  for (const guideId of [
    "projects",
    "project-chat",
    "artifact",
    "record-edit",
    "comments-reactions",
    "overall-chat",
    "letters",
    "settings",
    "safety",
  ])
    await request(context, "PATCH", "/me/onboarding", {
      action: "dismissGuide",
      guideId,
    });
}
test("two people accept a shared record, comment, react, exchange DM, report and revoke access", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const aliceHandle = (await signup(a, "browser-alice")).handle;
  const bobHandle = (await signup(b, "browser-bob")).handle;
  await completeOnboarding(a);
  await completeOnboarding(b);
  const record = await seed(a),
    alice = await a.newPage(),
    bob = await b.newPage();
  const errors: string[] = [];
  alice.on("pageerror", (e) => errors.push(e.message));
  bob.on("pageerror", (e) => errors.push(e.message));
  // 기록 수정 화면에서 친구를 검색해 태그하면 수락 없이 바로 보이고, DM으로 기록 카드가 간다
  await alice.goto(`/records/${record.id}/edit`);
  await alice.getByLabel("태그할 친구 찾기 (이름이나 @아이디)").fill(bobHandle);
  await alice.getByRole("button", { name: "검색", exact: true }).click();
  await alice.getByRole("button", { name: /browser-bob.*태그/ }).click();
  await expect(
    alice.getByRole("button", { name: "browser-bob 태그 해제" }),
  ).toBeVisible();
  await alice.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(
    alice.getByRole("heading", { name: "기록 상세", exact: true }),
  ).toBeVisible();
  await bob.goto("/inbox");
  await bob.getByText("기록에 태그했어요.").first().click();
  await expect(bob.getByText("함께 질문을 고른 순간").first()).toBeVisible();
  await bob.goto(`/records/${record.id}`);
  await expect(
    bob.getByRole("img", { name: "함께 질문을 고른 순간" }),
  ).toBeVisible();
  await bob.getByLabel("댓글 남기기").fill("함께해줘서 고마워");
  await bob.getByRole("button", { name: "게시", exact: true }).click();
  await expect(bob.getByText("함께해줘서 고마워")).toBeVisible();
  await bob.getByRole("button", { name: "👏 반응" }).click();
  await expect(bob.getByRole("button", { name: "👏 반응" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await bob.evaluate(() => window.scrollTo(0, 0));
  await bob.screenshot({
    path: "design/screenshots/shared-record-mobile.png",
    fullPage: true,
  });
  expect(
    await bob.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await bob.goto("/inbox");
  await bob.getByPlaceholder("이름이나 @아이디로 찾기").fill(aliceHandle);
  await bob.getByRole("button", { name: "검색", exact: true }).click();
  await bob.getByRole("button", { name: /browser-alice.*선택/ }).click();
  await bob.getByLabel("메시지", { exact: true }).fill("우리 기록을 같이 보자");
  await bob.getByRole("button", { name: "메시지 보내기", exact: true }).click();
  await expect(
    bob.getByText("우리 기록을 같이 보자", { exact: true }),
  ).toBeVisible();
  const conversationUrl = bob.url();
  await alice.goto(conversationUrl);
  await expect(
    alice.getByText("우리 기록을 같이 보자", { exact: true }),
  ).toBeVisible();
  await alice.getByRole("button", { name: "신고하기" }).click();
  await alice.getByLabel("신고 이유").fill("브라우저 QA 신고 흐름 확인");
  await alice.getByRole("button", { name: "신고 접수", exact: true }).click();
  await expect(alice.getByText(/신고를 접수했어요/)).toBeVisible();
  await bob.reload();
  await expect(bob.getByText("읽음", { exact: true })).toBeVisible();
  await bob.getByRole("button", { name: "전송 취소" }).click();
  await expect(bob.getByText("취소한 메시지예요.")).toBeVisible();
  await bob.goto(`/records/${record.id}`);
  await bob.getByRole("button", { name: "참여 연결 해제" }).click();
  await bob.goto(`/records/${record.id}`);
  await expect(bob.getByRole("alert")).toContainText("찾을 수 없어요");
  expect(errors).toEqual([]);
  await a.close();
  await b.close();
});

test("growth letter, reflection edit and notification preferences work in the UI", async ({
  browser,
}) => {
  const context = await browser.newContext(),
    page = await context.newPage();
  await signup(context, "browser-writer");
  await completeOnboarding(context);
  await seed(context);
  await page.goto("/letters");
  await page.getByRole("button", { name: "편지 받기" }).click();
  // 처음 AI를 쓰면 한 번 동의를 받는다 (무엇이/누가/보관 3줄)
  await expect(page.getByText("무엇이 가나요")).toBeVisible();
  await expect(page.getByText("보관은요")).toBeVisible();
  await page.getByRole("button", { name: "동의하고 계속하기" }).click();
  await expect(
    page.getByText(
      "질문을 고른 네 선택이 기록에 남아 있어. 다음의 시도도 기다릴게.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "깨달은 점" })).toBeVisible();
  await page.goto("/preferences");
  await page.getByLabel("새 DM 알림 받기").uncheck();
  await page.getByRole("button", { name: "알림 설정 저장" }).click();
  await expect(page.getByRole("button", { name: "저장했어요" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("새 DM 알림 받기")).not.toBeChecked();
  await context.close();
});
