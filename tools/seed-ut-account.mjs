// UT용 더미 계정 시드: 앱의 공개 API만 써서 한 계정에 같은 내용을 채운다.
//
//   KKURO_SESSION=<session 쿠키 값> node tools/seed-ut-account.mjs [--dry-run] [--url https://...]
//
// 카카오로 한 번 로그인해 가입만 해 둔 계정의 session 쿠키(개발자 도구 > Application > Cookies)를 넘긴다.
// 쿠키는 계정 접근 권한이니 채팅·문서에 붙여 넣지 말고 이 명령에만 쓴다.
// 이미 기록이나 프로젝트가 있는 계정에는 실행하지 않는다(이중 시드 방지).
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const PHOTO = new URL("../public/demo/interview.png", import.meta.url);
// 결과물용 최소 PDF (서버가 %PDF 시그니처를 확인한다)
const PDF = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

const day = (offset) => {
  const d = new Date(Date.now() + offset * 86400000 + 9 * 3600000);
  return d.toISOString().slice(0, 10);
};
const firstOfMonth = () => day(0).slice(0, 8) + "01";

// 모든 UT 참가자가 같은 상태에서 시작하도록 고정한 구성
export const SPEC = {
  projects: ["캡스톤 디자인", "인터뷰 연습", "동아리 홍보"],
  // [프로젝트 번호, 제목, 본문, 기분, 역량, 활동일]
  records: [
    [
      0,
      "첫 팀 회의",
      "역할을 나누고 일정을 정했다.",
      ["뿌듯해요"],
      ["협업 능력"],
      () => day(-20),
    ],
    [
      0,
      "프로토타입 만들기",
      "종이로 먼저 화면을 그려 봤다.",
      ["재밌어요"],
      ["창의적 사고"],
      () => day(-12),
    ],
    [
      1,
      "질문지 고치기",
      "더 구체적으로 물으니 이야기가 나왔다.",
      ["뿌듯해요", "막막해요"],
      ["의사소통 능력"],
      () => day(-9),
    ],
    [
      1,
      "인터뷰 정리",
      "녹음을 풀어 핵심만 추렸다.",
      ["힘들어요"],
      ["끈기"],
      () => day(-5),
    ],
    [
      2,
      "포스터 시안",
      "색을 줄이니 훨씬 읽기 쉬웠다.",
      ["재밌어요"],
      ["문제 해결 능력"],
      () => day(-3),
    ],
    [
      2,
      "홍보 문구 정하기",
      "한 줄로 말해 보자는 데 모였다.",
      ["뿌듯해요"],
      ["협업 능력", "의사소통 능력"],
      () => day(-1),
    ],
  ],
  // 월간 편지가 만들어지도록 이번 달 1일 이전 활동일을 가진 기록
  earlyRecordIndexes: [0, 1, 2],
  artifacts: [
    [
      0,
      "캡스톤 중간 발표 자료",
      "https://example.com/capstone-midterm",
      PDF,
      "application/pdf",
      "midterm.pdf",
    ],
    [1, "인터뷰 질문지 최종본", "", PDF, "application/pdf", "questions.pdf"],
  ],
  endedProject: 2, // 마지막 프로젝트를 종료해 프로젝트 편지를 만든다
};

export async function seed(request, { log = () => {} } = {}) {
  const me = (await request("GET", "/me")).user;
  log(`계정: ${me.nickname} (@${me.handle})`);

  // 이중 시드 방지: 기록·프로젝트가 있으면 중단
  const tags = (await request("GET", "/tags?limit=100")).items ?? [];
  const mine = (await request("GET", "/me/records?limit=1")).items ?? [];
  if (tags.length || mine.length)
    throw new Error(
      `이미 데이터가 있는 계정이에요(프로젝트 ${tags.length}개, 기록 ${mine.length}개 이상). 비어 있는 새 계정에서만 실행해요.`,
    );

  const upload = async (bytes, mimeType, filename, purpose) => {
    const u = await request("POST", "/uploads", {
      purpose,
      filename,
      mimeType,
      sizeBytes: bytes.length,
    });
    await request("PUT", u.uploadUrl, bytes, {
      headers: u.uploadHeaders,
      raw: true,
    });
    const done = await request("POST", `/uploads/${u.uploadId}/complete`, {});
    if (done.status !== "ready") throw new Error(`업로드 실패: ${filename}`);
    return u.uploadId;
  };

  const onboardingTag = await completeOnboarding(
    request,
    upload,
    SPEC.projects[0],
  );
  log("온보딩 완료");

  const photo = readFileSync(PHOTO);
  const tagIds = [];
  for (const [i, name] of SPEC.projects.entries())
    tagIds.push(
      i === 0 && onboardingTag
        ? onboardingTag
        : (await request("POST", "/tags", { name })).tag.id,
    );
  log(`프로젝트 ${tagIds.length}개`);

  const recordIds = [];
  for (const [
    i,
    [p, title, body, moods, skills, date],
  ] of SPEC.records.entries()) {
    const uploadId = await upload(
      photo,
      "image/png",
      `photo-${i + 1}.png`,
      "record_photo",
    );
    const activityDate = SPEC.earlyRecordIndexes.includes(i)
      ? firstOfMonth()
      : date();
    const r = await request("POST", "/records", {
      uploadIds: [uploadId],
      caption: `${title}\n${body}`,
      activityDate,
      moods,
      skills,
      tagIds: [tagIds[p]],
    });
    recordIds.push(r.record.id);
  }
  log(`과정 기록 ${recordIds.length}개`);

  for (const [p, title, url, bytes, mime, filename] of SPEC.artifacts) {
    const uploadId = await upload(bytes, mime, filename, "artifact");
    await request("POST", "/artifacts", {
      title,
      url,
      caption: "",
      activityDate: day(-2),
      tagIds: [tagIds[p]],
      uploadIds: [uploadId],
      sourceRecordIds: [],
    });
  }
  log(`결과물 ${SPEC.artifacts.length}개`);

  // 월간 편지: 받는 날을 1일로 두면 이번 달 1일까지의 기록이 첫 조회 때 한 통으로 묶인다
  await request("PATCH", "/me/preferences", { letterDay: 1 });
  await request("GET", "/letters");
  await request("PATCH", "/me/preferences", { letterDay: 0 });
  log("월간 편지 1통");

  const end = await request(
    "POST",
    `/me/projects/${tagIds[SPEC.endedProject]}/end`,
    {},
  );
  log(`프로젝트 종료 + 프로젝트 편지 (${end.letterId})`);

  const letters = (await request("GET", "/letters")).items ?? [];
  return {
    projects: tagIds.length,
    records: recordIds.length,
    artifacts: SPEC.artifacts.length,
    letters: letters.length,
  };
}

// 신규 계정은 첫 기록·회고 3번을 마쳐야 튜토리얼이 끝난다. 그 전에는 일반 기록 저장이 막힌다.
async function completeOnboarding(request, upload, firstProject) {
  let s = await request("GET", "/me/onboarding");
  if (s.status === "complete" || s.status === "disabled") return null;
  let firstTagId = null;
  // 튜토리얼 첫 단계가 프로젝트를 요구한다: 시드의 첫 프로젝트를 그대로 쓴다(여분 프로젝트를 남기지 않는다)
  if (s.step === "project")
    firstTagId = (await request("POST", "/tags", { name: firstProject })).tag
      .id;
  if (["project", "start"].includes(s.step))
    await request("PATCH", "/me/onboarding", {
      action: "stage",
      step: "photo",
    });
  s = await request("GET", "/me/onboarding");
  if (s.step === "photo") {
    const id = await upload(
      readFileSync(PHOTO),
      "image/png",
      "onboarding.png",
      "record_photo",
    );
    s = await request("PATCH", "/me/onboarding", {
      action: "stage",
      step: "mood",
      uploadId: id,
    });
  }
  if (s.step === "mood")
    s = await request("PATCH", "/me/onboarding", {
      action: "stage",
      step: "save",
    });
  if (s.step === "save") {
    const attemptId = s.attemptId ?? randomUUID();
    if (!s.attemptId)
      s = await request("PATCH", "/me/onboarding", {
        action: "prepareRecord",
        attemptId,
      });
    if (!s.recordId) {
      const r = await request("POST", "/records", {
        uploadIds: [s.uploadId],
        caption: "첫 기록\n처음 남겨 보는 기록",
        activityDate: day(-30),
        moods: ["뿌듯해요"],
        onboardingAttemptId: attemptId,
      });
      s = r.onboarding;
    }
  }
  if (s.step === "reflect") {
    const r = await request("POST", "/reflection-sessions", {
      recordId: s.recordId,
      mode: "manual",
    });
    s = await request("GET", "/me/onboarding");
    let q = r.question;
    for (let i = s.answerCount ?? 0; q && i < 3; i++) {
      const a = await request(
        "POST",
        `/reflection-sessions/${s.sessionId}/answers`,
        {
          questionId: q.id,
          clientMessageId: randomUUID(),
          text: [
            "책상 위에 자료가 펼쳐져 있었어.",
            "내가 순서를 바꾸자고 했어.",
            "다음엔 더 편하게 시작해 볼래.",
          ][i],
        },
      );
      q = a.nextQuestion;
    }
    s = await request("GET", "/me/onboarding");
  }
  if (s.status !== "complete")
    throw new Error(`온보딩을 끝내지 못했어요(단계: ${s.step})`);
}

// --- CLI ---
const isMain =
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const urlArg = args.indexOf("--url");
  const base = (
    urlArg >= 0
      ? args[urlArg + 1]
      : (process.env.KKURO_URL ?? "https://kkuro.cirtuare.workers.dev")
  ).replace(/\/$/, "");
  const session = process.env.KKURO_SESSION;
  if (!session) {
    console.error("KKURO_SESSION 환경변수에 session 쿠키 값을 넣어 주세요.");
    process.exit(1);
  }
  const origin = new URL(base).origin;
  const request = async (method, path, body, { headers, raw } = {}) => {
    const url = path.startsWith("http")
      ? path
      : base + (path.startsWith("/api") ? path : "/api" + path);
    const res = await fetch(url, {
      method,
      headers: {
        cookie: `session=${session}`,
        origin,
        ...(raw
          ? {}
          : body === undefined
            ? {}
            : { "content-type": "application/json" }),
        ...headers,
      },
      body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 204) return {};
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok)
      throw new Error(
        `${method} ${path} → ${res.status} ${json.error?.message ?? text.slice(0, 120)}`,
      );
    return json;
  };
  try {
    const me = (await request("GET", "/me")).user;
    console.log(`대상: ${base}\n계정: ${me.nickname} (@${me.handle})`);
    if (dry) {
      console.log(
        `--dry-run: 이 계정에 프로젝트 ${SPEC.projects.length}개 · 과정 기록 ${SPEC.records.length}개 · 결과물 ${SPEC.artifacts.length}개 · 월간 편지 1통 · 프로젝트 편지 1통을 만들 예정이에요. 아무것도 바꾸지 않았어요.`,
      );
    } else {
      console.log(await seed(request, { log: (m) => console.log("·", m) }));
      console.log("끝. 이 계정으로 앱을 열면 더미 데이터가 보여요.");
    }
  } catch (e) {
    // 스택 트레이스 대신 한 줄로, 종료 코드는 1
    console.error(`\n실패: ${e.message}`);
    process.exit(1);
  }
}
