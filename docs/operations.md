# 운영 및 AI 설정

[프로젝트 소개로 돌아가기](../README.md)

인증·배포·데이터 보관과 AI 비용 설정을 정리한 운영 문서입니다. 기능별 동작과 검증 범위는 [구현 현황](implementation.md)을 참고하세요.

## 인증과 배포

1. Supabase 프로젝트의 URL과 publishable/anon key를 `.env`의 `SUPABASE_URL`, `SUPABASE_ANON_KEY`에 설정합니다. 이 항목에 service-role key를 넣지 않습니다.
2. [카카오 OAuth 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao)에 따라 Kakao Developers에서 꾸로 앱을 만들고 카카오 로그인을 켭니다. REST API 키의 Redirect URI에 `https://dsefyjtkgzbfjctxirph.supabase.co/auth/v1/callback`을 등록합니다. Supabase Authentication → Sign In / Providers → Kakao에 REST API 키(Client ID)와 활성화한 Client Secret을 입력하고 **Allow users without an email**을 켭니다. 이메일·프로필 사진·카카오 닉네임은 요청하지 않으므로 해당 동의항목을 켤 필요가 없습니다. 앱 닉네임은 `꾸로 친구`로 시작해 프로필에서 수정합니다. Supabase의 Kakao 제공 업체는 기본 동의항목 세 개를 붙이므로 `scopes` 대신 `queryParams: { scope: "" }`로 최종 요청을 덮어씁니다. 비밀값은 저장소에 넣지 않습니다.
3. Supabase Site URL(`https://kkuro.cirtuare.workers.dev`)과 운영/로컬 `/auth/callback` 리디렉션은 등록했습니다. 설정은 `supabase/config.toml`에 기록했습니다. 학교 도메인·인증 메일·SMTP 설정은 필요하지 않습니다.
4. 현 Node 서버를 실행할 경우 `APP_ORIGIN=https://서비스주소`, `ALLOW_DEV_AUTH=false`, `NODE_ENV=production`, `HOST=0.0.0.0`을 설정하고 `npm run build && npm start` 또는 Dockerfile로 실행합니다. `data/` 영구 볼륨과 정기 백업이 필요합니다.

**Cloudflare Free + Supabase Free** 계정에 배포했습니다. 화면·API·영구 SQLite DB·비공개 파일 저장소가 연결되어 있습니다. 카카오 제공 업체와 OpenRouter를 연결했고, 실제 AI 질문·편지 응답을 확인했습니다. 로컬의 체험 계정과 자료는 운영에 복사하지 않았습니다.

Wrangler 로그인 후 `npm run deploy`로 재배포합니다. 최초 서버 키 등록은 `npx wrangler secret put SUPABASE_STORAGE_KEY`로 입력합니다. `OPENROUTER_API_KEY`와 내부 작업용 `INTERNAL_JOB_TOKEN`도 같은 방식으로 Secret으로 등록하며, `SUPABASE_ANON_KEY`는 공개용 키만 사용합니다. 비밀값을 `.env`, `.dev.vars`에 보관할 경우 모두 Git에서 제외됩니다. 로컬 Worker 검증은 `npm run test:worker`로 실행합니다.

운영 DB는 `KKURO_DB` 바인딩의 `kkuro-v1` 객체에 저장됩니다. 이름이나 클래스/바인딩을 바꾸면 다른 데이터 저장소가 열릴 수 있으므로 유지합니다. SQL 복구는 Cloudflare Durable Object PITR을 사용하고, 파일은 Supabase Storage에서 별도로 백업해야 합니다. 복구 훈련과 장기 백업은 아직 하지 않았습니다. 공개 파일 URL·서명 URL을 발급하지 않고 API가 권한을 확인한 뒤 파일을 반환하므로 공유 해제는 다음 요청부터 반영됩니다.

공식 무료 범위: [Cloudflare Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [Supabase](https://supabase.com/pricing). Free 한도 안에서 운영하며, 무료 한도 초과 시 이용이 제한될 수 있습니다. 유료 플랜으로 올리거나 유료 기능을 활성화하지 않았습니다.

학교 공개였던 로컬 기록은 첫 실행 때 비공개로 전환하고 기존 태그를 작성자별로 복사합니다. 내용·버전·기존에 승인한 공유 링크는 보존하며, 사용하지 않은 옛 태그는 `legacy_school_tags` 테이블에 남깁니다. 전환 전에 `data/`를 백업하세요.

## OpenRouter 설정

`.env`에 `OPENROUTER_API_KEY`를 설정하면 기록별 회고 화면에 **AI 질문으로 돌아보기**가 나타납니다. 키가 없으면 기존 기본 질문을 사용합니다. 모델은 `OPENROUTER_MODEL`로 지정하며 초기값은 `google/gemini-3.1-flash-lite`입니다. 구조화 JSON 출력과 요청의 개인정보 처리 조건을 지원하는 제공 업체가 있어야 합니다.

- 질문은 선택한 기록의 글·활동일을, 편지는 선택 기간의 자료를 서버에서 전송합니다. 사진·이메일·프로필은 첨부하지 않습니다. 글 자체에 개인정보가 있으면 함께 전송될 수 있습니다.
- 한 번 호출해서 질문 3개를 저장합니다. 답변·새로고침 때 추가 호출하지 않으며, 학생 답변에 따라 다음 질문을 다시 생성하는 방식은 아직 아닙니다.
- 사용자당 UTC 날짜 기준 하루 한도는 종류별입니다(편지와 첫 AI 질문 세트는 합쳐 5회, 후속 질문 60회, 마무리 댓글 30회, 대화 30회, 질문 다시 받기 100회). 편지 출력은 최대 2,500토큰, 네트워크는 30초 제한입니다. 실패·시간 초과도 과금되었을 수 있어 시도 횟수에서 차감합니다. 자동 재시도와 제공 업체 fallback은 사용하지 않습니다.
- 앱 쪽 AI 사용 예산은 영구 누적입니다. 전체 $3, 사람당 $0.15(`server/ai-budget.mjs`의 `AI_CAPS`). 대화·질문은 사람당 한도 중 편지 몫($0.045)을 남겨 두고, 실패한 호출은 미리 잡은 몫을 돌려줍니다. 호출 비용은 실측이 아니라 종류별 추정치(회고 질문·마무리 약 $0.001, 대화 약 $0.0015, 편지 약 $0.015)로 미리 차감합니다. 넘으면 그 사람(또는 전체)의 AI만 막히고 직접 작성은 계속되며, 편지는 기록 모아보기로 만들어집니다. 하드 스톱은 OpenRouter 키 자체의 크레딧 한도입니다.
- OpenRouter의 꾸로 전용 키(`kkuro`)에 영구 신용 한도 $3를 설정했습니다(2026-12-13). 이 키가 전체 지출의 하드 스톱이며 2027-02-03에 만료되므로 그 전에 교체합니다. 앱의 횟수 제한은 전체 달러 지출 상한을 대신하지 않습니다.
- 요청에는 `data_collection: deny`, `zdr: true`를 지정합니다. 계정 Privacy에서도 **ZDR only**를 선택해 Safety Retention 경로를 제외하고, Input/Output Logging과 입력·출력 활용은 끕니다. 법적 보존 예외까지 없다는 의미는 아닙니다.
- 키는 서버 환경변수에만 넣습니다. `VITE_*`, 클라이언트 코드, 저장소에 넣지 않습니다. 운영 배포에서는 Cloudflare Worker secret으로 설정합니다.

Node 서버·Fetch 라우터·실제 workerd SQLite 환경에서 회귀 테스트를 실행합니다. AI 동시 호출 예약과 일별 시도 횟수는 DB에 저장하고, 예약은 60초 후 만료됩니다. AI 작업의 동시 편집·실패·근거 검증은 자동 테스트로 확인합니다. 실제 제공 업체의 응답 확인 결과와 운영 한계는 구현 현황에 기록합니다.

공식 문서: [선불 크레딧·충전 수수료](https://openrouter.ai/docs/faq), [키별 지출 제한](https://openrouter.ai/blog/insights/governing-team-ai-spend/), [개인정보 라우팅](https://openrouter.ai/docs/guides/routing/provider-selection).
