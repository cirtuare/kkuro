# 꾸로

사진으로 활동을 기록하고, 꾸로와 회고한 뒤, 나의 웹사이트로 엮는 서비스입니다.

개인 비공개 저장소: https://github.com/cirtuare/kkuro

현재는 피드백에서 정한 **첫 완결 흐름**을 구현했습니다. 전체 명세 83개 API의 구현 완료를 뜻하지 않습니다. 사진 기록 → 수동 회고 → 웹사이트 직접 작성·미리보기·저장·재조회가 연결되며, 결과물 링크/파일과 검토 후 외부 공유도 동작합니다. AI 생성, 공동 기록, 사람 DM 등 다음 단계는 [구현 현황](docs/implementation.md)에 구분했습니다.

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
- 로그인은 Supabase 이메일 OTP를 검증하고 서버 세션으로 교환합니다. 검증된 이메일의 도메인으로 학교를 결정합니다. DB/파일은 현재 앱 서버에 있습니다.
- 서버의 API 경로에는 `/api` 접두어가 붙습니다. 일반 기록·결과물 수정은 전달된 필드만 바꾸며 버전 선행 조건이 없습니다. 웹사이트 초안·적용에만 버전을 확인합니다.
- 공유 링크와 파일 요청은 현재 근거 상태를 검사합니다. 원본이 변경되거나 삭제되면 관련 문단과 파일을 공개하지 않습니다.

## 실제 인증 / 배포

1. Supabase 프로젝트의 URL과 publishable/anon key를 `.env`의 `SUPABASE_URL`, `SUPABASE_ANON_KEY`에 설정합니다. 이 항목에 service-role key를 넣지 않습니다.
2. Supabase의 이메일 템플릿을 OTP 코드(`{{ .Token }}`)가 표시되도록 설정하고, 실제 이메일 발송을 위한 SMTP를 구성합니다.
3. `SCHOOL_DOMAINS={"school.ac.kr":"school-id"}`처럼 허용 학교 도메인을 명시합니다. 하위 도메인은 자동 허용되지 않습니다.
4. `APP_ORIGIN=https://서비스주소`, `ALLOW_DEV_AUTH=false`, `NODE_ENV=production`, `HOST=0.0.0.0`을 설정합니다. HTTPS는 호스팅 프록시에서 처리합니다.
5. `npm run build && npm start` 또는 Dockerfile로 실행합니다. `data/` 영구 볼륨과 정기 백업이 필요합니다.

실제 Supabase 프로젝트·SMTP·학교 도메인·호스팅 정보가 아직 연결되지 않아 외부 배포와 실제 인증 메일 검증은 수행하지 않았습니다. [운영 전 남은 일](docs/implementation.md)을 확인하세요.

## 디자인과 명세

- [Figma 목업](https://www.figma.com/design/tr6x4yOctyhtQrH9LIMKfr/?node-id=17-64)
- [변경 반영 명세서](docs/꾸로_기능명세서.xlsx)
- [API별 구현 현황](docs/api-status.md)
- [디자인 적용 기록](design/README.md)
- [데스크톱 피드](design/screenshots/feed-desktop.png), [모바일 피드](design/screenshots/feed-mobile.png), [웹사이트 작성](design/screenshots/editor-desktop.png)

Pretendard는 [공식 배포본](https://github.com/orioncactus/pretendard/tree/v1.3.9) v1.3.9이며 SIL Open Font License를 [함께 포함](public/fonts/OFL.txt)했습니다. 사진과 꾸로 SVG는 제공된 Figma 목업에서 가져왔습니다.
