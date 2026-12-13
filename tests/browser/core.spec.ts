import { test, expect } from "@playwright/test";
import path from "node:path";

async function dismissGuides(page: import("@playwright/test").Page) {
  // 첫 방문 안내는 화면이 그려진 직후 한 틱 뒤에 뜬다. 바로 확인하면 놓치고, 곧이어 누른 버튼이 안내 오버레이에 먹힌다
  await page.waitForTimeout(400);
  for (let i = 0; i < 20; i++) {
    const close = page.getByRole("button", { name: "안내 닫기" });
    if (await close.count()) {
      await close.first().click();
      continue;
    }
    const message = page.locator(".spotlight.optional .kkuro-guide p");
    if (!(await message.count())) return;
    const current = await message.first().innerText();
    await page.locator(".spotlight.optional .kkuro-guide").click();
    await expect
      .poll(async () => {
        const next = page.locator(".spotlight.optional .kkuro-guide p");
        return (
          !(await next.count()) || (await next.first().innerText()) !== current
        );
      })
      .toBe(true);
  }
}

async function advanceRequiredGuide(
  page: import("@playwright/test").Page,
  current: string,
  next: string,
) {
  await expect(
    page.locator(`[data-onboarding-target="${current}"]`),
  ).toBeVisible();
  await page.locator(".spotlight.required .kkuro-guide").click();
  await expect(
    page.locator(`[data-onboarding-target="${next}"]`),
  ).toBeVisible();
}

test("project → photo record with mood chips → project chat → closing comment → project end letter, desktop and mobile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  // 기록이 없는 새 계정만 첫 기록 튜토리얼을 거친다 (체험 계정은 시드 기록이 있어 건너뜀)
  const signup = await page.request.fetch("/api/auth/signup", {
    method: "POST",
    data: { accountProof: `browser-core-${Date.now()}`, nickname: "수민" },
    headers: { origin: "http://127.0.0.1:4173" },
  });
  expect(signup.ok(), await signup.text()).toBeTruthy();
  await page.goto("/");
  // 튜토리얼 첫 단계: 프로젝트부터 만든다 (피드의 프로젝트 관리 탭 → 새 프로젝트)
  await expect(page.locator(".spotlight.required")).toContainText(
    "프로젝트부터 만들어볼까",
  );
  await expect(
    page.locator('[data-onboarding-target="nav-projects"]'),
  ).toBeVisible();
  await page.getByRole("button", { name: "프로젝트 관리" }).click();
  await expect(page.locator(".spotlight.required")).toContainText(
    "수업 이름이나 하고 있는 프로젝트 이름",
  );
  await page.getByRole("button", { name: "새 프로젝트", exact: true }).click();
  await page.getByLabel("프로젝트 이름").fill("인터뷰연습");
  await page.getByRole("button", { name: "만들기" }).click();
  await expect(page.locator(".spotlight.required")).toContainText(
    "첫 기록을 남겨볼까",
  );
  await page
    .getByRole("button", { name: "오늘 기억에 남았던 순간은?" })
    .click();
  await expect(page.locator('[data-onboarding-target="photo"]')).toBeVisible();
  await page
    .locator("input[type=file]")
    .setInputFiles(path.resolve("public/demo/interview.png"));
  await expect(page.locator('[data-onboarding-target="mood"]')).toBeVisible();
  await page.getByRole("button", { name: "뿌듯해요", exact: true }).click();
  await advanceRequiredGuide(page, "record-skills", "record-caption");
  await advanceRequiredGuide(page, "record-caption", "record-project");
  await advanceRequiredGuide(page, "record-project", "record-friends");
  await advanceRequiredGuide(page, "record-friends", "save");
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(
    page.getByRole("heading", { name: "기록 상세", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "이 기록 돌아보기", exact: true })
    .click();
  for (const text of [
    "첫 번째 회고 답변",
    "두 번째 회고 답변",
    "세 번째 회고 답변",
  ]) {
    await expect(page.getByLabel("꾸로에게 답변하기")).toBeVisible();
    await page.getByLabel("꾸로에게 답변하기").fill(text);
    await page.getByRole("button", { name: "답변 보내기" }).click();
  }
  await expect(page.locator(".reflection-done")).toBeVisible();
  await page.goto("/");
  await dismissGuides(page);
  await expect(
    page.getByRole("heading", { name: "꾸로", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() => page.evaluate(() => document.fonts.check("16px Pretendard")))
    .toBe(true);
  await page.screenshot({
    path: "design/screenshots/feed-desktop.png",
    fullPage: true,
  });
  // '인터뷰연습' 프로젝트는 튜토리얼 첫 단계에서 만들었다
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await dismissGuides(page);
  await page
    .getByRole("button", { name: "오늘 기억에 남았던 순간은?" })
    .click();
  await dismissGuides(page);
  await page
    .locator("input[type=file]")
    .setInputFiles(path.resolve("public/demo/interview.png"));
  await page
    .getByLabel("한 줄 설명")
    .fill("함께 질문을 바꾼 날\n더 구체적으로 물으니 새로운 이야기가 나왔다.");
  // 태그는 만들지 않고 고르기만 한다 (1개)
  await page.getByRole("button", { name: "인터뷰연습", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "인터뷰연습", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // 기분을 고르지 않으면 저장되지 않는다
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "기분을 하나 이상 골라줘",
  );
  // 기분·역량은 여러 개 + 직접 입력
  await page.getByRole("button", { name: "뿌듯해요", exact: true }).click();
  await page.getByRole("button", { name: "문제 해결 능력" }).click();
  await page
    .getByRole("button", { name: /무엇을 배운 것 같아.*직접 입력해서 추가/ })
    .click();
  await page.getByLabel(/무엇을 배운 것 같아.*직접 입력$/).fill("질문 설계");
  await page.getByLabel(/무엇을 배운 것 같아.*직접 입력$/).press("Enter");
  await expect(page.getByRole("button", { name: "질문 설계" })).toBeVisible();
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(
    page.getByRole("heading", { name: "기록 상세", exact: true }),
  ).toBeVisible();
  await dismissGuides(page);
  // 상세에는 반응·댓글만 있다 (공개 범위·삭제는 수정 화면)
  await expect(page.getByText("게시글 공개 범위")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "기록 삭제" })).toHaveCount(0);
  const detailUrl = page.url();
  // 프로젝트 채팅: 기록 카드 + 질문 3번
  await page
    .getByRole("button", { name: "이 기록 돌아보기", exact: true })
    .click();
  await expect(page.getByText(/영화 예고편처럼/).first()).toBeVisible();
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
  // 3번 묻고 나면 꾸로가 그 기록에 마무리 댓글을 달고, 돌아보기 버튼은 사라진다
  await page.goto(detailUrl);
  await expect(
    page.locator(".comment").getByText("꾸로").first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "이 기록 돌아보기", exact: true }),
  ).toHaveCount(0);
  await page.goto("/library");
  await page.getByRole("button", { name: /인터뷰연습/ }).click();
  await expect(page.getByText("마음 그래프", { exact: true })).toBeVisible();
  await dismissGuides(page);
  await expect(page.getByText("뿌듯해요").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "함께 질문을 바꾼 날 열기" }),
  ).toBeVisible();
  // + 로 추가하면 프로젝트 태그가 미리 붙어 있다
  await page.getByRole("button", { name: "이 프로젝트에 추가" }).click();
  // 입력은 하나로: 과정 기록/결과물을 라디오로 고른다
  await expect(
    page.getByRole("radiogroup", { name: "기록 종류" }),
  ).toBeVisible();
  await dismissGuides(page);
  await expect(
    page.getByRole("button", { name: "인터뷰연습", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goBack();
  await page.screenshot({
    path: "design/screenshots/projects-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // 프로젝트 종료 → 프로젝트 성장 편지
  await page.getByRole("button", { name: "프로젝트 종료" }).click();
  await page.waitForURL(/\/letters\/[^/]+$/, { timeout: 30000 });
  await expect(page.getByText("이 기간 네 마음 · 뿌듯해요 1번")).toBeVisible();
  await page.goto("/");
  // 종료한 프로젝트는 피드 프로젝트 칩에서 빠지고, 기록은 그대로 보인다
  await expect(
    page.getByRole("group", { name: "프로젝트 태그" }).getByRole("button", {
      name: "인터뷰연습",
    }),
  ).toHaveCount(0);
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

test("accounts that already have records skip the tutorial", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "체험 계정으로 시작하기" }).click();
  await expect(
    page.getByRole("img", { name: "질문지를 고치니, 대답이 달라졌다." }),
  ).toBeVisible();
  await expect(page.locator(".spotlight.required")).toHaveCount(0);
});

test("onboarding project step works on a phone: the name sheet's create button is not covered", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const signup = await page.request.fetch("/api/auth/signup", {
    method: "POST",
    data: { accountProof: `browser-phone-${Date.now()}`, nickname: "수민" },
    headers: { origin: "http://127.0.0.1:4173" },
  });
  expect(signup.ok(), await signup.text()).toBeTruthy();
  await page.goto("/");
  await page.getByRole("button", { name: "프로젝트 관리" }).click();
  await page.getByRole("button", { name: "새 프로젝트", exact: true }).click();
  await page.getByLabel("프로젝트 이름").fill("인터뷰연습");
  // 하이라이트가 시트 전체(입력창과 만들기 버튼)를 덮지 않으면 버튼 중심을 오버레이가 가로챈다
  const create = page.getByRole("button", { name: "만들기" });
  await expect
    .poll(() =>
      create.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          document
            .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            ?.closest("button") === el
        );
      }),
    )
    .toBe(true);
  await create.click();
  await expect(page.locator(".spotlight.required")).toContainText(
    "첫 기록을 남겨볼까",
  );
});

// 휴대폰 화면에서 첫 기록 튜토리얼을 '모든 안내 넘기기 → 저장 단계'까지 진행해 둔 상태를 만든다
async function phoneAtSaveStep(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  const signup = await page.request.fetch("/api/auth/signup", {
    method: "POST",
    data: { accountProof: `browser-kb-${Date.now()}`, nickname: "수민" },
    headers: { origin: "http://127.0.0.1:4173" },
  });
  expect(signup.ok(), await signup.text()).toBeTruthy();
  await page.goto("/");
  await page.getByRole("button", { name: "프로젝트 관리" }).click();
  await page.getByRole("button", { name: "새 프로젝트", exact: true }).click();
  await page.getByLabel("프로젝트 이름").fill("인터뷰연습");
  await page.getByRole("button", { name: "만들기" }).click();
  await page
    .getByRole("button", { name: "오늘 기억에 남았던 순간은?" })
    .click();
  // 앱이 '사진 단계'로 서버에 알린 뒤에 사진을 올려야 단계 순서가 맞는다 (서버가 느리면 안 기다리고 올릴 때 꼬인다)
  await expect(page.locator('[data-onboarding-target="photo"]')).toBeVisible();
  await page
    .locator("input[type=file]")
    .setInputFiles(path.resolve("public/demo/interview.png"));
  await expect(page.locator('[data-onboarding-target="mood"]')).toBeVisible();
  await page.getByRole("button", { name: "뿌듯해요", exact: true }).click();
}

test("phone: typing in the caption step hides the dim overlay and the bottom tab bar", async ({
  page,
}) => {
  await phoneAtSaveStep(page);
  await advanceRequiredGuide(page, "record-skills", "record-caption");
  // 키보드가 올라오는 순간(입력칸 포커스): 하이라이트가 엉뚱한 곳을 비추거나 탭 바가 키보드 위로 뜨면 안 된다
  await page.getByPlaceholder("어떤 순간이었어?").focus();
  await expect(page.locator(".main-nav")).toBeHidden();
  await expect(page.locator(".spotlight-scrim")).toHaveCount(0);
  // 입력이 끝나 포커스가 빠지면 안내와 탭 바가 돌아온다
  await page.getByPlaceholder("어떤 순간이었어?").blur();
  await expect(page.locator(".main-nav")).toBeVisible();
  await expect(page.locator(".spotlight-scrim")).toHaveCount(1);
});

test("phone: reloading at the save step does not leave the tutorial stuck without a mood", async ({
  page,
}) => {
  await phoneAtSaveStep(page);
  await advanceRequiredGuide(page, "record-skills", "record-caption");
  await advanceRequiredGuide(page, "record-caption", "record-project");
  await advanceRequiredGuide(page, "record-project", "record-friends");
  await advanceRequiredGuide(page, "record-friends", "save");
  // 나갔다 다시 들어오면 고른 기분(화면 안의 값)은 사라지지만 서버는 '저장 단계'로 기억한다
  await page.reload();
  const mood = page.getByRole("button", { name: "뿌듯해요", exact: true });
  await expect(mood).toBeVisible();
  // 기분 칩이 오버레이에 가려지지 않아 다시 고를 수 있어야 한다
  await expect
    .poll(() =>
      mood.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          document
            .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            ?.closest("button") === el
        );
      }),
    )
    .toBe(true);
  await mood.click();
  await advanceRequiredGuide(page, "record-skills", "record-caption");
  await advanceRequiredGuide(page, "record-caption", "record-project");
  await advanceRequiredGuide(page, "record-project", "record-friends");
  await advanceRequiredGuide(page, "record-friends", "save");
  await page.getByRole("button", { name: "기록에 저장하기" }).click();
  await expect(
    page.getByRole("heading", { name: "기록 상세", exact: true }),
  ).toBeVisible();
});

test("phone: every text field is at least 16px so iOS does not zoom the page on focus", async ({
  page,
}) => {
  await phoneAtSaveStep(page);
  await advanceRequiredGuide(page, "record-skills", "record-caption");
  // 아이폰 사파리는 16px 미만 입력칸에 포커스하면 화면을 확대해 하이라이트·레이아웃이 어긋난다
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll("input, textarea, select"))
      .filter(
        (el) =>
          !["file", "radio", "checkbox", "hidden"].includes(
            (el as HTMLInputElement).type,
          ),
      )
      .map((el) => ({
        el: el.tagName + "." + (el as HTMLElement).className,
        px: Number.parseFloat(getComputedStyle(el).fontSize),
      }))
      .filter((x) => x.px < 16),
  );
  expect(small).toEqual([]);
});
