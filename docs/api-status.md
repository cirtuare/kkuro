# API 구현 현황

사용자가 제외한 학교 인증·학교 공개를 빼고 PRD Must 25개를 구현했습니다. 활성 계약 83개 중 83개 경로가 등록되어 있으며 화면/동작/검증 범위는 [구현 현황](implementation.md)에 기록합니다. 경로 등록 숫자만으로 모든 운영 환경을 검증했다는 의미는 아닙니다.

- API-012 태그 수정은 API-008 `PATCH /records/{recordId}`의 `tagIds`로 통합했습니다.
- API-013 결과물 태그는 API-065 `PATCH /artifacts/{artifactId}`의 `tagIds`로 통합했습니다.
- API-055 외부 도구 가져오기는 Should/Could 범위로 제외합니다.
- `schoolProof`, `schoolId`, 학교 인증 및 학교 공개를 사용하지 않습니다. 공개 범위는 `private`/`participants`입니다.
- API-037/038 기록 및 주간 질문, API-081 알림 작업은 `INTERNAL_JOB_TOKEN` Bearer 인증이 필요합니다. 기본 배포는 Durable Object 알람으로 실행합니다.
- API-056 공유 미리보기의 `evidenceIds`는 공개할 자료 카드 목록이며 문단의 원본 의존성을 제거하지 않습니다.
- 질문/알림 설정의 알림은 앱 알림함 채널입니다. 링크 미리보기는 허용 호스트에서 제목만 가져오고 나머지는 수동 제목을 사용합니다.
- `/api` 접두어는 아래 표에서 생략합니다. 추가 화면 보조 경로는 표 아래에 기록합니다.

| ID | 기능 | Method | 경로 | 상태 |
|---|---|---|---|---|
| API-001 | 회원가입 | POST | `/auth/signup` | 구현 |
| API-002 | 로그인 | POST | `/auth/login` | 구현 |
| API-003 | 내 기록과 태그별 피드 | GET | `/feed` | 구현 |
| API-004 | 기록 상세 | GET | `/records/{recordId}` | 구현 |
| API-005 | 업로드 준비 | POST | `/uploads` | 구현 |
| API-006 | 업로드 완료 확인 | POST | `/uploads/{uploadId}/complete` | 구현 |
| API-007 | 사진 기록 등록 | POST | `/records` | 구현 |
| API-008 | 원본 기록 수정 | PATCH | `/records/{recordId}` | 구현 |
| API-009 | 원본 기록 삭제 | DELETE | `/records/{recordId}` | 구현 |
| API-010 | 프로젝트 태그 검색 | GET | `/tags` | 구현 |
| API-011 | 프로젝트 태그 생성 | POST | `/tags` | 구현 |
| API-012 | 통합됨: API-008의 tagIds | — | `—` | 통합/초기 제외 |
| API-013 | 통합됨: API-065의 tagIds | — | `—` | 통합/초기 제외 |
| API-014 | 함께한 사람과 DM 상대 찾기 | GET | `/users` | 구현 |
| API-015 | 함께한 사람 태그 | POST | `/records/{recordId}/collaborations` | 구현 |
| API-016 | 받은 참여 요청 | GET | `/me/collaborations` | 구현 |
| API-017 | 참여 수락과 연결 해제 | PATCH | `/records/{recordId}/collaborations/me` | 구현 |
| API-018 | 태그별 공동 자료 | GET | `/tags/{tagId}/items` | 구현 |
| API-019 | 댓글 목록 | GET | `/records/{recordId}/comments` | 구현 |
| API-020 | 댓글 작성 | POST | `/records/{recordId}/comments` | 구현 |
| API-021 | 내 댓글 수정 | PATCH | `/comments/{commentId}` | 구현 |
| API-022 | 내 댓글 삭제 | DELETE | `/comments/{commentId}` | 구현 |
| API-023 | 이모지 반응 | PUT | `/records/{recordId}/reactions/me` | 구현 |
| API-024 | 반응 취소 | DELETE | `/records/{recordId}/reactions/me` | 구현 |
| API-025 | 사람과 꾸로 DM 목록 | GET | `/conversations` | 구현 |
| API-026 | 사람 DM 시작 | POST | `/conversations` | 구현 |
| API-027 | DM 메시지 조회 | GET | `/conversations/{conversationId}/messages` | 구현 |
| API-028 | DM 메시지 전송 | POST | `/conversations/{conversationId}/messages` | 구현 |
| API-029 | DM 읽음 처리 | PUT | `/conversations/{conversationId}/read` | 구현 |
| API-030 | 보낸 메시지 취소 | DELETE | `/messages/{messageId}` | 구현 |
| API-031 | 기록에서 DM 보내기 | POST | `/records/{recordId}/replies` | 구현 |
| API-032 | 꾸로 회고 시작 | POST | `/reflection-sessions` | 구현 |
| API-033 | 회고 답변 | POST | `/reflection-sessions/{sessionId}/answers` | 구현 |
| API-034 | 회고 건너뛰기와 이어 하기 | PATCH | `/reflection-sessions/{sessionId}` | 구현 |
| API-035 | 내 회고 답변 수정 | PATCH | `/reflection-answers/{answerId}` | 구현 |
| API-036 | 내 회고 답변 삭제 | DELETE | `/reflection-answers/{answerId}` | 구현 |
| API-037 | 기록 질문 작업 | POST | `/internal/record-prompt-jobs` | 구현 |
| API-038 | 주간 질문 작업 | POST | `/internal/prompt-jobs` | 구현 |
| API-039 | 질문 미루기와 건너뛰기 | PATCH | `/prompts/{promptId}` | 구현 |
| API-040 | 성장 편지 요청 | POST | `/letters` | 구현 |
| API-041 | 내 성장 편지 목록 | GET | `/letters` | 구현 |
| API-042 | 성장 편지 본문 | GET | `/letters/{letterId}` | 구현 |
| API-043 | 편지 정정과 숨기기 | PATCH | `/letters/{letterId}` | 구현 |
| API-044 | 나의 웹사이트 조회 | GET | `/me/site` | 제거(웹사이트 삭제) |
| API-045 | 프로젝트와 시기별 보기 | GET | `/me/site/chapters` | 제거(웹사이트 삭제) |
| API-046 | 웹사이트 초안 열기 | POST | `/site-drafts` | 제거(웹사이트 삭제) |
| API-047 | 자료 선택과 입력 저장 | PATCH | `/site-drafts/{draftId}/inputs` | 제거(웹사이트 삭제) |
| API-048 | 직접 편집과 섹션 구성 | PATCH | `/site-drafts/{draftId}/sections/{sectionId}` | 제거(웹사이트 삭제) |
| API-049 | 작성 중 미리보기 | GET | `/site-drafts/{draftId}/preview` | 제거(웹사이트 삭제) |
| API-050 | 작성한 웹사이트 저장 | POST | `/site-drafts/{draftId}/apply` | 제거(웹사이트 삭제) |
| API-051 | 도우미 페이지 구성 | POST | `/site-drafts/{draftId}/compose` | 제거(웹사이트 삭제) |
| API-052 | 초안과 도우미 진행 조회 | GET | `/site-drafts/{draftId}` | 제거(웹사이트 삭제) |
| API-053 | 도우미 수정 요청 | POST | `/site-drafts/{draftId}/assistant-messages` | 제거(웹사이트 삭제) |
| API-054 | 원본 자료 연결 | GET | `/evidence/{evidenceId}` | 구현 |
| API-055 | 초기 제외: 조회 시 근거 상태 계산 | — | `—` | 통합/초기 제외 |
| API-056 | 외부 공유 미리보기 | GET | `/me/site/preview` | 제거(웹사이트 삭제) |
| API-057 | 공유 링크 발급 | POST | `/me/site/shares` | 제거(웹사이트 삭제) |
| API-058 | 공유 링크 회수 | DELETE | `/me/site/shares/{shareId}` | 제거(웹사이트 삭제) |
| API-059 | 공유 웹사이트 조회 | GET | `/sites/{shareToken}` | 제거(웹사이트 삭제) |
| API-060 | 내 과정 기록 목록 | GET | `/me/records` | 구현 |
| API-061 | 내 결과물 목록 | GET | `/me/artifacts` | 구현 |
| API-062 | 결과물 상세 | GET | `/artifacts/{artifactId}` | 구현 |
| API-063 | 파일과 링크 결과물 등록 | POST | `/artifacts` | 구현 |
| API-064 | 외부 링크 미리보기 | POST | `/link-previews` | 구현 |
| API-065 | 결과물 수정 | PATCH | `/artifacts/{artifactId}` | 구현 |
| API-066 | 결과물 삭제 | DELETE | `/artifacts/{artifactId}` | 구현 |
| API-067 | 나의 역할과 선택 이유 | PUT | `/records/{recordId}/contributions/me` | 구현 |
| API-068 | 나의 역할과 선택 이유 | PUT | `/artifacts/{artifactId}/contributions/me` | 구현 |
| API-069 | 통합 검색과 정렬 | GET | `/search` | 구현 |
| API-070 | 기록 공개 범위 조회 | GET | `/records/{recordId}/visibility` | 구현 |
| API-071 | 원본 공개 범위 변경 | PATCH | `/records/{recordId}/visibility` | 구현 |
| API-072 | 원본 공개 범위 변경 | PATCH | `/artifacts/{artifactId}/visibility` | 구현 |
| API-073 | 원본 외부 사용 범위 설정 | PUT | `/records/{recordId}/external-use-permissions` | 제거(웹사이트 삭제) |
| API-074 | 원본 외부 사용 범위 설정 | PUT | `/artifacts/{artifactId}/external-use-permissions` | 제거(웹사이트 삭제) |
| API-075 | 내 프로필 | GET | `/me` | 구현 |
| API-076 | 프로필 수정 | PATCH | `/me` | 구현 |
| API-077 | 로그아웃 | POST | `/auth/logout` | 구현 |
| API-078 | 계정 탈퇴 | DELETE | `/me` | 구현 |
| API-079 | 꾸로 질문과 알림 설정 조회 | GET | `/me/preferences` | 구현 |
| API-080 | 꾸로 질문과 알림 설정 저장 | PATCH | `/me/preferences` | 구현 |
| API-081 | 질문과 DM 알림 전달 | POST | `/internal/notification-jobs` | 구현 |
| API-082 | 내 차단 목록 | GET | `/blocks` | 구현 |
| API-083 | 사용자 차단 | PUT | `/blocks/{userId}` | 구현 |
| API-084 | 사용자 차단 해제 | DELETE | `/blocks/{userId}` | 구현 |
| API-085 | 기록과 대화 신고 | POST | `/reports` | 구현 |
| API-086 | 내 신고 내역 | GET | `/me/reports` | 구현 |

## 추가 경로

- `GET /auth/config`
- `PUT /uploads/:uploadId/content`
- `GET /artifacts/:id/visibility`
- `GET /me/notifications`
- `PATCH /notifications/:id`
- `GET /me/reflections`
- `GET /assets/:id`
- `GET /health`


> 2026-11-20: 나의 웹사이트·공유 링크·AI 작성 도우미·원본 외부 사용 범위 기능을 삭제했다. 위 '제거' API는 서버에서 더 이상 제공하지 않는다. 대신 `GET /me/projects?days=N`(프로젝트별 기록·감정 집계)을 추가했다. 운영 DB의 기존 `sites`·`shares` 등 표는 남겨 두었다(데이터 삭제 아님).

> 2026-11-24: Figma 주석 2차 반영 — 기분(`moods` 1~5)·역량(`skills` 0~5)은 직접 입력 가능한 다중 선택이고 기록의 프로젝트 태그는 1개입니다. 기록 `friendIds`로 친구를 태그하면 수락 없이 바로 열람되고 DM에 기록 카드가 가며 `visibility`는 서버가 정합니다. 프로젝트 태그는 `PATCH/DELETE /tags/:id`로 관리하고 `POST /me/projects/:tagId/end`로 종료하면 프로젝트 성장 편지가 만들어집니다. 기록 저장 시 회고 세션이 자동 시작되어 프로젝트별 꾸로 채팅(`kkuro-<userId>:<tagId>`)에 올라오고 3번째 답 뒤 꾸로가 기록에 마무리 댓글을 답니다(고정 문구를 먼저 달고, AI 동의·한도가 되면 같은 댓글을 AI 문구로 바꿈; 하루 30회, 실패하면 고정 문구 유지). 프로젝트 공개 링크(`/p/:token`)·프로젝트 친구 API·`/search`의 회고 답변은 제거했습니다.
> 2026-11-23: Figma 주석 반영. 기록에 `skills`(역량, 최대 3개: 문제 해결 능력·협업 능력·의사소통 능력·창의적 사고·자기 관리·끈기) 추가. `GET /users?q=`는 정확한 @아이디 또는 이름 2글자 이상 포함 검색(최대 20명, 차단·본인 제외). `GET/PUT /me/projects/:tagId/friends`(태그별 함께하는 친구, 최대 20명): 저장하면 그 태그의 내 기록에 초대, 이후 그 태그로 만든 기록은 자동 초대되고 visibility를 안 보내면 `participants`. 성장 편지는 회고마다 만들지 않고, 선호 설정 `letterDay`(1–28, 0=말일·기본) 이후 처음 `GET /letters`를 부를 때 지난 편지 다음 날부터 그날까지를 묶어 한 번(`automatic`, `period` YYYY-MM) 만든다.
> 2026-11-21: 프로젝트 API 정리. `GET /me/projects`는 기간 필터 없이 프로젝트(태그)별 `items`(내 기록·결과물의 제목·날짜·기분·대표 사진)와 `share`({token,on,showMoods,hiddenIds})를 준다. 공개 설정: `PUT /me/projects/:tagId/share`(on·showMoods·hiddenIds 토글, 처음 부르면 만들고 링크는 껐다 켜도 같다), `GET /p/:token`(로그인 없이 보기: 공개 켠 프로젝트의 숨기지 않은 기록의 사진·제목·날짜, showMoods면 기분. 본문·회고·댓글·친구·기록 id 제외), `GET /assets/:id?project=:token`(그 프로젝트에 보이는 사진만).
