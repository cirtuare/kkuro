<div align="center">
  <img src="public/kkuro.svg" alt="꾸로 캐릭터" width="88" height="88" />
  <h1>꾸로 · KKURO</h1>
  <p><strong>우리의 순간, 나의 이야기.</strong></p>
  <p>사진으로 남긴 활동을 회고하고,<br />나만의 웹사이트로 엮어 공유하는 서비스입니다.</p>
  <p>
    <a href="https://kkuro.cirtuare.workers.dev"><strong>꾸로 시작하기 ↗</strong></a>
    &nbsp;·&nbsp;
    <a href="https://www.figma.com/design/tr6x4yOctyhtQrH9LIMKfr/?node-id=17-64">Figma</a>
    &nbsp;·&nbsp;
    <a href="docs/implementation.md">구현 현황</a>
    &nbsp;·&nbsp;
    <a href="docs/api-status.md">API 명세</a>
  </p>
  <a href="https://github.com/cirtuare/kkuro/actions/workflows/check.yml">
    <img src="https://github.com/cirtuare/kkuro/actions/workflows/check.yml/badge.svg" alt="CI 테스트 상태" />
  </a>
</div>

<br />

![프로젝트 태그와 사진 기록을 모아 보는 꾸로 피드](design/screenshots/feed-desktop.png)

## 순간이 이야기가 되기까지

**기록하기 → 함께 돌아보기 → 나의 웹사이트 만들기 → 선택해서 공유하기**

사진 한 장과 짧은 이야기로 시작합니다. 함께한 사람을 연결하고, 꾸로의 질문에 답하며 내가 맡은 역할과 선택을 돌아봅니다. 쌓인 기록과 결과물은 직접 편집하거나 AI의 도움을 받아 웹사이트로 만들 수 있습니다.

| 경험 | 할 수 있는 일 |
| --- | --- |
| **활동 기록** | 사진·결과물 등록, 프로젝트 태그, 활동일과 나의 역할 정리 |
| **함께 남기는 기록** | 참여 요청·수락, 공동 기록, 댓글·이모지 반응, 기록에서 이어지는 DM |
| **꾸로와 회고** | 기본·AI 질문, 답변 수정과 이어 쓰기, 주간 질문, 성장 편지 |
| **나의 웹사이트** | 자료 선택, 글·사진 배치, AI 작성 도우미, 초안 복구, 미리보기·저장 |
| **내가 정하는 공유** | 공개할 글과 자료 선택, 링크 발급·회수, 원본 권한 변경 반영 |
| **내 기록 관리** | 통합 검색·필터, 프로필, 질문·앱 알림 설정, 차단·신고, 계정 탈퇴 |

학교 인증·학교 공개를 제외한 **PRD Must 25개**를 구현했습니다. 기능별 검증 범위와 운영 한계는 [구현 현황](docs/implementation.md)에 기록합니다.

<details>
<summary><strong>웹사이트 작성·공유 화면 더 보기</strong></summary>

### 기록을 고르고, 나의 문장으로

![자료 선택과 AI 도우미가 연결된 웹사이트 작성 화면](design/screenshots/editor-desktop.png)

### 보여주고 싶은 이야기만

![선택한 글과 자료를 보여주는 공유 웹사이트](design/screenshots/public-site.png)

[모바일 피드](design/screenshots/feed-mobile.png) · [모바일 공동 기록](design/screenshots/shared-record-mobile.png) · [모바일 편집기](design/screenshots/editor-mobile.png)

</details>

## 기술 구성

| 영역 | 구성 |
| --- | --- |
| **화면** | React · TypeScript · Vite · CSS |
| **서버·배포** | Cloudflare Workers · Static Assets · Fetch API |
| **데이터** | SQLite 기반 Durable Object |
| **인증·파일** | Supabase Auth · 카카오 OAuth(PKCE) · 비공개 Storage |
| **AI** | OpenRouter — 회고 질문·성장 편지·웹사이트 구성 |
| **로컬 개발** | Fastify · Node.js 내장 SQLite · 로컬 파일 저장 |
| **검증** | Node.js Test Runner · workerd · Playwright · GitHub Actions |

Cloudflare Free와 Supabase Free를 기반으로 운영하며 AI 호출은 OpenRouter를 사용합니다. 로컬과 운영 환경은 같은 API 핸들러와 도메인 로직을 공유합니다.

**디자인** · Primary `#2B52A3` · Secondary `#B3C4E9` · Pretendard

## 빠르게 시작하기

**Node.js 24 이상**이 필요합니다.

```sh
git clone https://github.com/cirtuare/kkuro.git
cd kkuro
npm ci
cp .env.example .env
npm run dev
```

[localhost:5173](http://localhost:5173)에서 **체험 계정으로 시작하기**를 누르면 예시 사진과 기록으로 둘러볼 수 있습니다. 비공개 저장소이므로 복제하려면 저장소 접근 권한이 필요합니다.

- **로컬 데이터**: `data/kkuro.sqlite`와 `data/uploads/`에 저장되며 재시작 후에도 유지됩니다.
- **AI 사용**: `.env`에 `OPENROUTER_API_KEY`를 설정합니다. 키 없이도 기본 질문과 직접 편집을 사용할 수 있습니다.
- **실제 로그인·배포**: [운영 및 AI 설정](docs/operations.md)을 참고하세요. 체험 계정은 운영 환경에서 비활성화됩니다.

## 테스트

```sh
npm test               # API·권한·정합성
npm run test:fetch     # Fetch 라우터
npm run test:worker    # Cloudflare workerd + SQLite
npm run build          # TypeScript 검사 + 웹 빌드

npx playwright install chromium
npm run test:e2e       # 두 사용자 흐름 + 데스크톱·모바일 UI
```

브라우저 테스트는 **4173 포트의 전용 서버와 임시 데이터**를 사용합니다. 사진 → 회고 → 사이트 작성 → 공유·회수뿐 아니라 공동 기록·DM·AI 편집·설정도 검증합니다. 실행 결과는 [GitHub Actions](https://github.com/cirtuare/kkuro/actions/workflows/check.yml)에서 확인할 수 있습니다.

## 프로젝트 둘러보기

```text
kkuro/
├── src/                 React 화면과 공통 UI
├── server/              API·권한·데이터·AI·예약 작업
├── tests/               API·실행 환경·브라우저 테스트
├── public/              캐릭터·폰트·예시 이미지
├── docs/                기능 명세·구현 현황·운영 설정
├── design/              디자인 적용 기록·화면 캡처
├── tools/               API 현황 생성·workerd 테스트 도구
└── wrangler.jsonc       Cloudflare 배포 설정
```

| 문서 | 내용 |
| --- | --- |
| [기능 명세서](docs/꾸로_기능명세서.xlsx) | 피드백을 반영한 기능·API·데이터 설계 |
| [구현 현황](docs/implementation.md) | Must 기능별 동작, 검증 결과와 남은 한계 |
| [API 현황](docs/api-status.md) | 활성 계약 83개와 추가 경로 |
| [운영 및 AI 설정](docs/operations.md) | 카카오 인증, 환경변수, 배포, 데이터 보관, AI 비용·처리 설정 |
| [디자인 적용 기록](design/README.md) | 색상·타이포그래피·Figma 적용 범위 |

---

<sub>사진과 꾸로 캐릭터는 제공된 Figma 목업을 사용했습니다. Pretendard v1.3.9는 <a href="public/fonts/OFL.txt">SIL Open Font License</a>에 따라 함께 제공합니다.</sub>
