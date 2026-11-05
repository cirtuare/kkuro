# 꾸로

사진으로 활동을 기록하고, 꾸로와 회고한 뒤, 나의 웹사이트로 엮는 서비스입니다.

개인 비공개 저장소: https://github.com/cirtuare/kkuro

현재는 피드백에서 정한 **첫 완결 흐름**을 구현했습니다. 전체 명세 83개 API의 구현 완료를 뜻하지 않습니다. 사진 기록 → 회고 → 웹사이트 직접 작성·미리보기·저장·재조회가 연결되며, 결과물 링크/파일과 검토 후 외부 공유도 동작합니다. 회고는 기본 질문 또는 OpenRouter로 생성한 질문을 선택할 수 있습니다. AI 글·사이트 생성, 공동 기록, 사람 DM 등 다음 단계는 [구현 현황](docs/implementation.md)에 구분했습니다.

## 실행

Node.js 24 이상이 필요합니다.

```sh
npm ci
cp .env.example .env
npm run dev
```

[http://localhost:5173](http://localhost:5173)에서 **체험 계정으로 시작하기**를 누릅니다. 최초 실행 시 Figma 목업의 사진과 예시 기록 1개가 생성됩니다. 직접 추가한 자료는 `data/kkuro.sqlite`, `data/uploads/`에 남고 서버 재시작 후에도 유지됩니다. 체험 계정은 로컬용이며 production에서는 허용되지 않습니다.

```sh
npm test              # API 및 권한·정합성 회귀 테스트
npm run build         # TypeScript 검사 + 웹 빌드
npx playwright install chromium
npm run test:e2e      # 별도 테스트 데이터와 브라우저로 핵심 흐름 검증
```

브라우저 테스트는 자체 서버를 4173 포트에 실행합니다. `E2E_DATA_DIR`를 생략하면 매번 새 임시 폴더를 사용합니다. 앱 실행 서버와 사용자 브라우저 프로필을 사용하지 않습니다.

## 구성

- React + TypeScript + Vite, 일반 CSS. `#2B52A3`, `#B3C4E9`, Pretendard 가변 웹폰트를 직접 제공합니다.
- Fastify + Node 내장 SQLite. 데이터와 파일을 보존하는 **단일 서버/영구 볼륨**을 전제로 합니다. 여러 서버나 일회성 서버리스 디스크에 그대로 배포하면 안 됩니다.
- 로그인은 Supabase Google OAuth(PKCE)를 검증하고 서버 세션으로 교환합니다. 학교 인증과 학교 공개 범위는 없습니다. DB/파일은 현재 앱 서버에 있습니다.
- 서버의 API 경로에는 `/api` 접두어가 붙습니다. 일반 기록·결과물 수정은 전달된 필드만 바꾸며 버전 선행 조건이 없습니다. 웹사이트 초안·적용에만 버전을 확인합니다.
- 공유 링크와 파일 요청은 현재 근거 상태를 검사합니다. 원본이 변경되거나 삭제되면 관련 문단과 파일을 공개하지 않습니다.

## 실제 인증 / 배포

1. Supabase 프로젝트의 URL과 publishable/anon key를 `.env`의 `SUPABASE_URL`, `SUPABASE_ANON_KEY`에 설정합니다. 이 항목에 service-role key를 넣지 않습니다.
2. [Google OAuth 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)에 따라 Google Cloud에서 웹 애플리케이션 OAuth 클라이언트를 만들고, 승인된 리디렉션 URI에 `https://dsefyjtkgzbfjctxirph.supabase.co/auth/v1/callback`을 등록합니다. Supabase Authentication → Sign In / Providers → Google에 Client ID/Secret을 설정합니다. 비밀값은 저장소에 넣지 않습니다.
3. Supabase URL Configuration에 서비스 Site URL과 `https://서비스주소/auth/callback` 리디렉션을 등록합니다. 로컬 확인용은 `http://localhost:5173/auth/callback`입니다. 학교 도메인·인증 메일·SMTP 설정은 필요하지 않습니다.
4. 현 Node 서버를 실행할 경우 `APP_ORIGIN=https://서비스주소`, `ALLOW_DEV_AUTH=false`, `NODE_ENV=production`, `HOST=0.0.0.0`을 설정하고 `npm run build && npm start` 또는 Dockerfile로 실행합니다. `data/` 영구 볼륨과 정기 백업이 필요합니다.

배포 대상은 **Cloudflare Free + Supabase Free**입니다. 계정과 `kkuro` Supabase 프로젝트가 생성됐으며 공개 URL/키로 Auth 연결을 확인했습니다. Google 제공 업체는 아직 꺼져 있습니다. Cloudflare 계정 연결과 DB·파일·API의 무료 실행 환경 이전이 남아 있어 운영 배포는 아직 하지 않았습니다. 공개 키만으로 DB 스키마 변경이나 함수 배포를 할 수는 없습니다.

학교 공개였던 로컬 기록은 첫 실행 때 비공개로 전환하고 기존 태그를 작성자별로 복사합니다. 내용·버전·기존에 승인한 공유 링크는 보존하며, 사용하지 않은 옛 태그는 `legacy_school_tags` 테이블에 남깁니다. 전환 전에 `data/`를 백업하세요.

## OpenRouter 회고 질문

`.env`에 `OPENROUTER_API_KEY`를 설정하면 기록별 회고 화면에 **AI 질문으로 돌아보기**가 나타납니다. 키가 없으면 기존 기본 질문을 사용합니다. 모델은 `OPENROUTER_MODEL`로 지정하며 초기값은 `google/gemini-3.1-flash-lite`입니다. 구조화 JSON 출력과 요청의 개인정보 처리 조건을 지원하는 제공 업체가 있어야 합니다.

- 본인이 선택한 기록의 글과 활동일만 서버에서 전송합니다. 사진, 이메일, 프로필, 다른 기록은 첨부하지 않습니다. 글 자체에 개인정보가 있으면 함께 전송될 수 있습니다.
- 한 번 호출해서 질문 3개를 저장합니다. 답변·새로고침 때 추가 호출하지 않으며, 학생 답변에 따라 다음 질문을 다시 생성하는 방식은 아직 아닙니다.
- 사용자당 UTC 날짜 기준 하루 5회 시도, 출력 최대 800토큰, 30초 제한입니다. 실패·시간 초과도 과금되었을 수 있어 시도 횟수에서 차감합니다. 자동 재시도와 제공 업체 fallback은 사용하지 않습니다.
- OpenRouter에서 **꾸로 전용 일반 API 키**를 만들고 신용 한도(예: 전체 $5)를 설정합니다. 자동 충전은 초기에는 끕니다. 앱의 횟수 제한은 전체 달러 지출 상한을 대신하지 않습니다. 이 계정 설정은 아직 적용하지 않았습니다.
- 요청에는 `data_collection: deny`, `zdr: true`를 지정합니다. 계정 Privacy에서도 **ZDR only**를 선택해 Safety Retention 경로를 제외하고, Input/Output Logging과 입력·출력 활용은 끕니다. 법적 보존 예외까지 없다는 의미는 아닙니다.
- 키는 서버 환경변수에만 넣습니다. `VITE_*`, 클라이언트 코드, 저장소에 넣지 않습니다. 향후 Supabase 배포에서는 Edge Function secret으로 설정합니다.

현재 구현·회귀 테스트는 로컬 Node 서버 기준입니다. 실제 키로 모델 응답·한국어 품질·비용·ZDR 경로를 확인하지 않았으며, Cloudflare/Supabase 무료 배포로의 DB·파일·실행 환경 이전도 아직 남아 있습니다. Edge 전환 시 동시 생성 예약을 DB에 저장해야 합니다.

공식 문서: [선불 크레딧·충전 수수료](https://openrouter.ai/docs/faq), [키별 지출 제한](https://openrouter.ai/blog/insights/governing-team-ai-spend/), [개인정보 라우팅](https://openrouter.ai/docs/guides/routing/provider-selection).

## 디자인과 명세

- [Figma 목업](https://www.figma.com/design/tr6x4yOctyhtQrH9LIMKfr/?node-id=17-64)
- [변경 반영 명세서](docs/꾸로_기능명세서.xlsx)
- [API별 구현 현황](docs/api-status.md)
- [디자인 적용 기록](design/README.md)
- [데스크톱 피드](design/screenshots/feed-desktop.png), [모바일 피드](design/screenshots/feed-mobile.png), [웹사이트 작성](design/screenshots/editor-desktop.png)

Pretendard는 [공식 배포본](https://github.com/orioncactus/pretendard/tree/v1.3.9) v1.3.9이며 SIL Open Font License를 [함께 포함](public/fonts/OFL.txt)했습니다. 사진과 꾸로 SVG는 제공된 Figma 목업에서 가져왔습니다.
