import { test, expect, type BrowserContext } from "@playwright/test";
import { readFileSync } from "node:fs";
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
      visibility: "participants",
    })
  ).record;
}
test("two people accept a shared record, comment, react, exchange DM, report and revoke access", async ({
  browser,
}) => {
  const a = await browser.newContext(),
    b = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const aliceHandle = (await signup(a, "browser-alice")).handle;
  const bobHandle = (await signup(b, "browser-bob")).handle;
  const record = await seed(a),
    alice = await a.newPage(),
    bob = await b.newPage();
  const errors: string[] = [];
  alice.on("pageerror", (e) => errors.push(e.message));
  bob.on("pageerror", (e) => errors.push(e.message));
  await alice.goto(`/records/${record.id}`);
  await alice.getByLabel("함께한 사람 찾기").fill(bobHandle);
  await alice.getByRole("button", { name: "검색", exact: true }).click();
  await alice
    .getByRole("button", { name: /browser-bob.*참여 요청 보내기/ })
    .click();
  await expect(
    alice.getByText("browser-bob님에게 참여 요청을 보냈어요."),
  ).toBeVisible();
  await bob.goto("/collaborations");
  await bob.getByRole("button", { name: "참여 수락", exact: true }).click();
  await bob.goto(`/records/${record.id}`);
  await expect(
    bob.getByRole("img", { name: "함께 질문을 고른 순간" }),
  ).toBeVisible();
  await bob.getByText("더보기", { exact: true }).click();
  await bob.getByLabel("내가 맡은 역할").fill("질문을 검토했다");
  await bob.getByRole("button", { name: "내 역할 저장" }).click();
  await bob.getByLabel("댓글 남기기").fill("함께해줘서 고마워");
  await bob.getByRole("button", { name: "댓글 보내기" }).click();
  await expect(
    bob.getByText("함께해줘서 고마워", { exact: true }),
  ).toBeVisible();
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
  await bob.getByPlaceholder("@아이디로 찾기").fill(aliceHandle);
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
  await bob.getByText("더보기", { exact: true }).click();
  await bob.getByRole("button", { name: "참여 연결 해제" }).click();
  await bob.goto(`/records/${record.id}`);
  await expect(bob.getByRole("alert")).toContainText("찾을 수 없어요");
  expect(errors).toEqual([]);
  await a.close();
  await b.close();
});

test("growth letter, AI editor, saved draft recovery and notification preferences work in the UI", async ({
  browser,
}) => {
  const context = await browser.newContext(),
    page = await context.newPage();
  await signup(context, "browser-writer");
  const r = await seed(context);
  await page.goto("/letters");
  await page.getByRole("button", { name: "새 편지 만들기" }).click();
  await page.getByLabel("시작일").fill("2026-11-01");
  await page.getByLabel("종료일").fill("2026-11-30");
  await page.getByRole("radio", { name: "AI와 성장 돌아보기" }).click();
  await page.getByRole("button", { name: "이 기간의 편지 만들기" }).click();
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
  await page.getByLabel("웹사이트에 담을 문단").check();
  await page
    .getByRole("button", { name: "선택한 문단으로 웹사이트 작성" })
    .click();
  await page
    .getByLabel("도우미에게 부탁하기")
    .fill("내가 한 일을 중심으로 정리해줘");
  await page.getByRole("button", { name: "AI에게 구성 요청" }).click();
  await expect(page.getByLabel("직접 써보기")).toHaveValue(
    "함께 질문을 고르며 내 역할을 발견했습니다.",
  );
  const editUrl = page.url();
  await page.goto("/site");
  await page
    .getByRole("button", {
      name: /함께 질문을 고르며 내 역할을 발견했습니다.*이어서 작성/,
    })
    .click();
  await expect(page).toHaveURL(editUrl);
  await page.getByRole("button", { name: "저장 전 미리보기" }).click();
  await page.getByRole("button", { name: "이대로 웹사이트 저장" }).click();
  await expect(page.getByText("저장된 버전 1")).toBeVisible();
  await page.goto("/preferences");
  await page.getByLabel("주간 질문 받기", { exact: true }).check();
  await page.getByLabel("질문 요일").selectOption("2");
  await page.getByRole("button", { name: "알림 설정 저장" }).click();
  await expect(page.getByRole("button", { name: "저장했어요" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("질문 요일")).toHaveValue("2");
  await page.goto(`/records/${r.id}`);
  await page
    .getByRole("button", { name: "이 기록 돌아보기", exact: true })
    .click();
  await page
    .getByRole("button", { name: "이 기록 돌아보기", exact: true })
    .click();
  await page.getByLabel("꾸로에게 답변하기").fill("나는 질문을 골랐어");
  await page.getByRole("button", { name: "답변 보내기" }).click();
  await page.getByRole("button", { name: "답변 수정" }).click();
  await page.getByLabel("회고 답변 고치기").fill("나는 질문의 순서를 골랐어");
  await page.getByRole("button", { name: "수정한 답변 저장" }).click();
  await expect(
    page.getByText("나는 질문의 순서를 골랐어", { exact: true }),
  ).toBeVisible();
  await context.close();
});
