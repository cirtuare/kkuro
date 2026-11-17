import { test, expect } from "@playwright/test";
import path from "node:path";

test("AI reflection is explicitly selected and provider failure leaves manual reflection usable", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "체험 계정으로 시작하기" }).click();
  await expect(
    page.getByRole("heading", { name: "꾸로", exact: true }),
  ).toBeVisible();
  const sources = await page.evaluate(async () =>
    (await fetch("/api/me/records")).json(),
  );
  const recordId = sources.items[0].id;
  await page.route("**/api/me/reflections", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), aiAvailable: true },
    });
  });
  let attempts = 0;
  await page.route("**/api/reflection-sessions", async (route) => {
    const body = route.request().postDataJSON();
    if (body.mode !== "ai") return route.continue();
    attempts++;
    expect(body.recordId).toBe(recordId);
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: "AI_UNAVAILABLE",
          message: "AI 질문을 만들지 못했어요. 기본 질문으로 시작해주세요.",
        },
      },
    });
  });
  await page.goto(`/messages?record=${recordId}`);
  await expect(
    page.getByText(/이 기록의 글과 활동일이 AI에 전송돼요/),
  ).toBeVisible();
  expect(attempts).toBe(0);
  await page.getByRole("button", { name: "AI 질문으로 돌아보기" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "AI 질문을 만들지 못했어요.",
  );
  expect(attempts).toBe(1);
  await page.getByRole("button", { name: "이 기록 돌아보기" }).click();
  await expect(page.getByLabel("꾸로에게 답변하기")).toBeVisible();
  expect(attempts).toBe(1);
});

test("photo → reflection → saved website → revocable public share, desktop and mobile", async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "체험 계정으로 시작하기" }).click();
  await expect(
    page.getByRole("heading", { name: "꾸로", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "질문지를 고치니, 대답이 달라졌다." }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() => page.evaluate(() => document.fonts.check("16px Pretendard")))
    .toBe(true);
  await page.screenshot({
    path: "design/screenshots/feed-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "오늘의 순간을 남겨볼까?" }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles(path.resolve("public/demo/interview.png"));
  await page
    .getByLabel("한 줄 이야기")
    .fill("함께 질문을 바꾼 날\n더 구체적으로 물으니 새로운 이야기가 나왔다.");
  await page.getByLabel("새 프로젝트 태그").fill("인터뷰연습");
  await page.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.getByRole("button", { name: "#인터뷰연습" })).toBeVisible();
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(
    page.getByRole("heading", { name: "기록 상세", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "꾸로와 돌아보기" }).click();
  await page.getByRole("button", { name: "이 기록 돌아보기" }).click();
  for (const text of [
    "나는 친구와 인터뷰 질문을 읽어봤어.",
    "질문을 더 구체적으로 고치는 일을 맡았어.",
    "다음에는 먼저 편하게 이야기할 시간을 만들고 싶어.",
  ]) {
    await expect(page.getByLabel("꾸로에게 답변하기")).toBeVisible();
    await page.getByLabel("꾸로에게 답변하기").fill(text);
    await page.getByRole("button", { name: "답변 보내기" }).click();
    await expect(
      page.locator(".message.mine").getByText(text, { exact: true }),
    ).toBeVisible();
  }
  await page
    .getByRole("button", { name: "내 이야기로 웹사이트 만들기" })
    .click();
  await page.getByRole("button", { name: "첫 웹사이트 만들기" }).click();
  await page
    .getByLabel("직접 써보기")
    .fill(
      "질문을 바꾸며 배운 것들\n나는 함께 질문지를 읽으며, 대답하기 편한 질문을 만드는 역할을 맡았습니다.",
    );
  await page.getByRole("checkbox", { name: /함께 질문을 바꾼 날/ }).check();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(page.getByLabel("직접 써보기")).toHaveValue(
    /질문을 바꾸며 배운 것들/,
  );
  await expect(page).toHaveURL(/\/site\/edit\//);
  await page
    .getByRole("button", { name: "내용 적용하기", exact: true })
    .click();
  await expect(page.getByText(/내용을 적용했어요/)).toBeVisible();
  await page.screenshot({
    path: "design/screenshots/editor-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "design/screenshots/editor-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "저장 전 미리보기" }).click();
  await page.getByRole("button", { name: "이대로 웹사이트 저장" }).click();
  await expect(page.getByText("저장된 버전 1")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/나는 함께 질문지를 읽으며/)).toBeVisible();
  const saved = page.waitForResponse((r) => r.url().includes("/me/site/theme"));
  await page.getByRole("button", { name: "밤바다" }).click();
  await saved;
  await page
    .getByRole("button", { name: "공유 미리보기", exact: true })
    .click();
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "공개될 화면 확인하기" }).click();
  await page
    .getByRole("button", { name: "확인했어요, 공유 링크 만들기" })
    .click();
  const link = await page.getByLabel("나의 공유 링크").inputValue();
  const visitor = await browser.newContext();
  const publicPage = await visitor.newPage();
  await publicPage.goto(link);
  await expect(
    publicPage.getByRole("heading", { name: "수민의 이야기." }),
  ).toBeVisible();
  await expect(publicPage.locator(".evidence-card img")).toBeVisible();
  await expect(publicPage.locator(".public-hero.cover-light")).toHaveCSS(
    "background-image",
    /cover-04\.webp/,
  );
  await publicPage.screenshot({
    path: "/private/tmp/claude-501/-Users-sumin-dev-courses-reverse/013d8a4e-1df2-4211-8b1f-2b3c06ee8edd/scratchpad/cover-public.png",
  });
  await publicPage.screenshot({
    path: "design/screenshots/public-site.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "공유 종료하기" }).click();
  await publicPage.reload();
  await expect(publicPage.getByRole("alert")).toContainText("공유가 끝났");
  await visitor.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "피드", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "꾸로", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "함께 질문을 바꾼 날", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "design/screenshots/feed-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
