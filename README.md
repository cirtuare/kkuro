<div align="center">
  <img src="public/design/kkuro-3d.webp" alt="꾸로 캐릭터" width="132" />
  <h1>꾸로 · KKURO</h1>
  <p><strong>우리의 순간, 나의 이야기.</strong></p>
  <p>사진과 기분으로 남긴 활동을 꾸로와 함께 돌아보고,<br />프로젝트별 성장 편지로 모아 주는 성장 기록 서비스입니다.</p>
  <p>
    26-2 창의연구실습<br />
    서울대학교 정보문화학 로꾸거 팀 × 거꾸로캠퍼스<br />
    카카오 임팩트재단 테크포임팩트 캠퍼스 (Tech for Impact Campus)
  </p>
  <p><a href="https://kkuro.cirtuare.workers.dev"><strong>꾸로 시작하기 ↗</strong></a></p>
</div>

<br />

![꾸로 피드](design/screenshots/feed-desktop.png)

## 서비스 소개

**기록하기 → 꾸로와 돌아보기 → 성장 편지**

- **기록**: 사진·결과물과 그때의 기분, 배운 점을 프로젝트별로 남깁니다.
- **회고**: 꾸로가 기록에 맞춘 질문을 건네고, 답하며 나의 선택과 역할을 돌아봅니다.
- **성장 편지**: 쌓인 기록을 매월, 그리고 프로젝트를 마칠 때 한 통의 편지로 모아 줍니다.
- **함께**: 친구를 태그해 같은 기록을 나누고 댓글과 반응을 남길 수 있습니다.

## 기술 스택

| 영역 | 구성 |
| --- | --- |
| 화면 | React · TypeScript · Vite |
| 서버·배포 | Cloudflare Workers |
| 데이터 | Durable Object(SQLite) |
| 인증·파일 | Supabase Auth · 카카오 로그인 · Supabase Storage |
| AI | OpenRouter |
| 검증 | Node.js Test Runner · Playwright · GitHub Actions |

## 실행하기

Node.js 24 이상이 필요합니다.

```sh
npm ci
cp .env.example .env
npm run dev
```

[localhost:5173](http://localhost:5173)에서 **체험 계정으로 시작하기**를 누르면 바로 둘러볼 수 있습니다.

```sh
npm test            # 서버 테스트
npm run test:e2e    # 브라우저 테스트
```
