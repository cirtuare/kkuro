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

test("photo → mood → reflection → project page → public link, desktop and mobile", async ({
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
  await page
    .getByRole("button", { name: "오늘 기억에 남았던 순간은?" })
    .click();
  await page
    .locator("input[type=file]")
    .setInputFiles(path.resolve("public/demo/interview.png"));
  await page
    .getByLabel("한 줄 설명")
    .fill("함께 질문을 바꾼 날\n더 구체적으로 물으니 새로운 이야기가 나왔다.");
  await page.getByLabel("새 프로젝트 태그").fill("인터뷰연습");
  await page.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.getByRole("button", { name: "#인터뷰연습" })).toBeVisible();
  // 기분을 고르지 않으면 저장되지 않는다
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(page.getByRole("alert")).toContainText("기분을 하나 골라줘");
  await page.getByRole("radio", { name: "뿌듯해요" }).click();
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(
    page.getByRole("heading", { name: "기록 상세", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "이 기록 돌아보기", exact: true })
    .click();
  await page
    .getByRole("button", { name: "이 기록 돌아보기", exact: true })
    .click();
  await expect(page.getByText(/뿌듯했구나/).first()).toBeVisible();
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
  await expect(page.locator(".reflection-done")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/library");
  await page.getByRole("button", { name: /#인터뷰연습/ }).click();
  await expect(page.getByText("마음 그래프", { exact: true })).toBeVisible();
  await expect(page.getByText("뿌듯해요").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "함께 질문을 바꾼 날 열기" }),
  ).toBeVisible();
  // + 로 추가하면 프로젝트 태그가 미리 붙어 있다
  await page.getByRole("button", { name: "이 프로젝트에 추가" }).click();
  await page.getByRole("button", { name: "사진 기록 남기기" }).click();
  await expect(
    page.getByRole("button", { name: "#인터뷰연습" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await page.getByRole("tab", { name: /공개 화면/ }).click();
  await expect(page.getByText("공개하면 이렇게 보여요")).toBeVisible();
  await page.getByLabel("링크로 공개하기").check();
  await page.getByLabel("마음 그래프도 보이기").check();
  await expect(page.getByText("방문자에게 이렇게 보여요")).toBeVisible();
  const link = await page.getByLabel("공개 링크 주소").inputValue();
  // 로그인하지 않은 사람도 공개 페이지를 본다
  const visitor = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const pub = await visitor.newPage();
  await pub.goto(link);
  await expect(pub.getByRole("heading", { name: "#인터뷰연습" })).toBeVisible();
  await expect(pub.getByText(/by /)).toBeVisible();
  await expect(
    pub.getByRole("img", { name: "함께 질문을 바꾼 날" }),
  ).toBeVisible();
  await pub.screenshot({
    path: "design/screenshots/project-public-mobile.png",
    fullPage: true,
  });
  await visitor.close();
  await page.screenshot({
    path: "design/screenshots/projects-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "피드", exact: true }).click();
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
