# API 구현 현황

활성 계약 83개 중 40개 경로가 초기 범위로 연결되어 있습니다. 경로가 있다는 뜻이며, 전체 기능 계약 완료를 의미하지 않습니다. 개인 흐름 밖의 처리와 미구현 세부항목은 [구현 현황](implementation.md)을 봅니다.

명세 경로 앞에는 실제 서버에서 `/api`가 붙습니다. API-012·013은 통합했고 API-055는 초기 제외했습니다. 추가 전송/화면 조회 경로는 표 아래에 적습니다.

학교 범위 제거: API-001 가입은 `accountProof`, `nickname`만 받으며 `schoolProof`를 요구하지 않습니다. API-002 로그인도 Supabase에서 검증된 카카오 계정을 사용하며 이메일은 요구하지 않습니다. API-003 피드·API-010/011 태그는 본인 범위로 제한하고 기록/결과물 `visibility`는 `private`만 받습니다. 사용자·원본의 `schoolId`를 제거했습니다. 카카오 OAuth 전환과 데이터 이전은 [구현 현황](implementation.md)에 정리했습니다. 아래 변경사항은 기존 XLSX 전체 기획 명세보다 우선합니다.

OpenRouter 연결 확장: API-032 `POST /reflection-sessions`는 `mode: "manual" | "ai"`를 받으며 생략 시 기존 기본 질문을 사용합니다. `ai`는 본인 `recordId`와 비어 있지 않은 기록 글이 필요합니다. 서버에서 질문 3개를 만든 뒤 세션에 저장하며 `session.questionSource`로 구분합니다. `/me/reflections`의 `aiAvailable`은 서버 설정 유무입니다. 생성 실패나 원본 변경 시 세션을 생성하지 않습니다. 사용자당 하루 5회(UTC) 제한, `AI_DAILY_LIMIT`(429), `AI_IN_PROGRESS`/`RECORD_CHANGED`(409), `AI_NOT_CONFIGURED`/`AI_UNAVAILABLE`/`AI_BUDGET_EXHAUSTED`(503), `AI_INVALID_RESPONSE`(502)를 반환합니다. 예산·실제 배포 상태는 [README](../README.md#openrouter-회고-질문)를 봅니다.

| ID | 기능 | Method | 경로 | 상태 |
|---|---|---|---|---|
| API-001 | 회원가입 | POST | `/auth/signup` | 초기 범위 연결 |
| API-002 | 로그인 | POST | `/auth/login` | 초기 범위 연결 |
| API-003 | 내 기록과 태그별 피드 | GET | `/feed` | 초기 범위 연결 |
| API-004 | 기록 상세 | GET | `/records/{recordId}` | 초기 범위 연결 |
| API-005 | 업로드 준비 | POST | `/uploads` | 초기 범위 연결 |
| API-006 | 업로드 완료 확인 | POST | `/uploads/{uploadId}/complete` | 초기 범위 연결 |
| API-007 | 사진 기록 등록 | POST | `/records` | 초기 범위 연결 |
| API-008 | 원본 기록 수정 | PATCH | `/records/{recordId}` | 초기 범위 연결 |
| API-009 | 원본 기록 삭제 | DELETE | `/records/{recordId}` | 초기 범위 연결 |
| API-010 | 프로젝트 태그 검색 | GET | `/tags` | 초기 범위 연결 |
| API-011 | 프로젝트 태그 생성 | POST | `/tags` | 초기 범위 연결 |
| API-012 | 통합됨: API-008의 tagIds | — | `—` | 통합/초기 제외 |
| API-013 | 통합됨: API-065의 tagIds | — | `—` | 통합/초기 제외 |
| API-014 | 함께한 사람과 DM 상대 찾기 | GET | `/users` | 미구현 |
| API-015 | 함께한 사람 태그 | POST | `/records/{recordId}/collaborations` | 미구현 |
| API-016 | 받은 참여 요청 | GET | `/me/collaborations` | 미구현 |
| API-017 | 참여 수락과 연결 해제 | PATCH | `/records/{recordId}/collaborations/me` | 미구현 |
| API-018 | 태그별 공동 자료 | GET | `/tags/{tagId}/items` | 미구현 |
| API-019 | 댓글 목록 | GET | `/records/{recordId}/comments` | 미구현 |
| API-020 | 댓글 작성 | POST | `/records/{recordId}/comments` | 미구현 |
| API-021 | 내 댓글 수정 | PATCH | `/comments/{commentId}` | 미구현 |
| API-022 | 내 댓글 삭제 | DELETE | `/comments/{commentId}` | 미구현 |
| API-023 | 이모지 반응 | PUT | `/records/{recordId}/reactions/me` | 미구현 |
| API-024 | 반응 취소 | DELETE | `/records/{recordId}/reactions/me` | 미구현 |
| API-025 | 사람과 꾸로 DM 목록 | GET | `/conversations` | 초기 범위 연결 |
| API-026 | 사람 DM 시작 | POST | `/conversations` | 미구현 |
| API-027 | DM 메시지 조회 | GET | `/conversations/{conversationId}/messages` | 초기 범위 연결 |
| API-028 | DM 메시지 전송 | POST | `/conversations/{conversationId}/messages` | 미구현 |
| API-029 | DM 읽음 처리 | PUT | `/conversations/{conversationId}/read` | 미구현 |
| API-030 | 보낸 메시지 취소 | DELETE | `/messages/{messageId}` | 미구현 |
| API-031 | 기록에서 DM 보내기 | POST | `/records/{recordId}/replies` | 미구현 |
| API-032 | 꾸로 회고 시작 | POST | `/reflection-sessions` | 초기 범위 연결 |
| API-033 | 회고 답변 | POST | `/reflection-sessions/{sessionId}/answers` | 초기 범위 연결 |
| API-034 | 회고 건너뛰기와 이어 하기 | PATCH | `/reflection-sessions/{sessionId}` | 초기 범위 연결 |
| API-035 | 내 회고 답변 수정 | PATCH | `/reflection-answers/{answerId}` | 초기 범위 연결 |
| API-036 | 내 회고 답변 삭제 | DELETE | `/reflection-answers/{answerId}` | 초기 범위 연결 |
| API-037 | 기록 질문 작업 | POST | `/internal/record-prompt-jobs` | 미구현 |
| API-038 | 주간 질문 작업 | POST | `/internal/prompt-jobs` | 미구현 |
| API-039 | 질문 미루기와 건너뛰기 | PATCH | `/prompts/{promptId}` | 미구현 |
| API-040 | 성장 편지 요청 | POST | `/letters` | 미구현 |
| API-041 | 내 성장 편지 목록 | GET | `/letters` | 미구현 |
| API-042 | 성장 편지 본문 | GET | `/letters/{letterId}` | 미구현 |
| API-043 | 편지 정정과 숨기기 | PATCH | `/letters/{letterId}` | 미구현 |
| API-044 | 나의 웹사이트 조회 | GET | `/me/site` | 초기 범위 연결 |
| API-045 | 프로젝트와 시기별 보기 | GET | `/me/site/chapters` | 미구현 |
| API-046 | 웹사이트 초안 열기 | POST | `/site-drafts` | 초기 범위 연결 |
| API-047 | 자료 선택과 입력 저장 | PATCH | `/site-drafts/{draftId}/inputs` | 초기 범위 연결 |
| API-048 | 직접 편집과 섹션 구성 | PATCH | `/site-drafts/{draftId}/sections/{sectionId}` | 초기 범위 연결 |
| API-049 | 작성 중 미리보기 | GET | `/site-drafts/{draftId}/preview` | 초기 범위 연결 |
| API-050 | 작성한 웹사이트 저장 | POST | `/site-drafts/{draftId}/apply` | 초기 범위 연결 |
| API-051 | 도우미 페이지 구성 | POST | `/site-drafts/{draftId}/compose` | 미구현 |
| API-052 | 초안과 도우미 진행 조회 | GET | `/site-drafts/{draftId}` | 초기 범위 연결 |
| API-053 | 도우미 수정 요청 | POST | `/site-drafts/{draftId}/assistant-messages` | 미구현 |
| API-054 | 원본 자료 연결 | GET | `/evidence/{evidenceId}` | 초기 범위 연결 |
| API-055 | 초기 제외: 조회 시 근거 상태 계산 | — | `—` | 통합/초기 제외 |
| API-056 | 외부 공유 미리보기 | GET | `/me/site/preview` | 초기 범위 연결 |
| API-057 | 공유 링크 발급 | POST | `/me/site/shares` | 초기 범위 연결 |
| API-058 | 공유 링크 회수 | DELETE | `/me/site/shares/{shareId}` | 초기 범위 연결 |
| API-059 | 공유 웹사이트 조회 | GET | `/sites/{shareToken}` | 초기 범위 연결 |
| API-060 | 내 과정 기록 목록 | GET | `/me/records` | 초기 범위 연결 |
| API-061 | 내 결과물 목록 | GET | `/me/artifacts` | 초기 범위 연결 |
| API-062 | 결과물 상세 | GET | `/artifacts/{artifactId}` | 초기 범위 연결 |
| API-063 | 파일과 링크 결과물 등록 | POST | `/artifacts` | 초기 범위 연결 |
| API-064 | 외부 링크 미리보기 | POST | `/link-previews` | 미구현 |
| API-065 | 결과물 수정 | PATCH | `/artifacts/{artifactId}` | 초기 범위 연결 |
| API-066 | 결과물 삭제 | DELETE | `/artifacts/{artifactId}` | 초기 범위 연결 |
| API-067 | 나의 역할과 선택 이유 | PUT | `/records/{recordId}/contributions/me` | 미구현 |
| API-068 | 나의 역할과 선택 이유 | PUT | `/artifacts/{artifactId}/contributions/me` | 미구현 |
| API-069 | 통합 검색과 정렬 | GET | `/search` | 초기 범위 연결 |
| API-070 | 기록 공개 범위 조회 | GET | `/records/{recordId}/visibility` | 미구현 |
| API-071 | 원본 공개 범위 변경 | PATCH | `/records/{recordId}/visibility` | 미구현 |
| API-072 | 원본 공개 범위 변경 | PATCH | `/artifacts/{artifactId}/visibility` | 미구현 |
| API-073 | 원본 외부 사용 범위 설정 | PUT | `/records/{recordId}/external-use-permissions` | 미구현 |
| API-074 | 원본 외부 사용 범위 설정 | PUT | `/artifacts/{artifactId}/external-use-permissions` | 미구현 |
| API-075 | 내 프로필 | GET | `/me` | 초기 범위 연결 |
| API-076 | 프로필 수정 | PATCH | `/me` | 초기 범위 연결 |
| API-077 | 로그아웃 | POST | `/auth/logout` | 초기 범위 연결 |
| API-078 | 계정 탈퇴 | DELETE | `/me` | 미구현 |
| API-079 | 꾸로 질문과 알림 설정 조회 | GET | `/me/preferences` | 미구현 |
| API-080 | 꾸로 질문과 알림 설정 저장 | PATCH | `/me/preferences` | 미구현 |
| API-081 | 질문과 DM 알림 전달 | POST | `/internal/notification-jobs` | 미구현 |
| API-082 | 내 차단 목록 | GET | `/blocks` | 미구현 |
| API-083 | 사용자 차단 | PUT | `/blocks/{userId}` | 미구현 |
| API-084 | 사용자 차단 해제 | DELETE | `/blocks/{userId}` | 미구현 |
| API-085 | 기록과 대화 신고 | POST | `/reports` | 미구현 |
| API-086 | 내 신고 내역 | GET | `/me/reports` | 미구현 |

## 추가 경로

- `GET /auth/config`
- `PUT /uploads/:uploadId/content`
- `GET /me/reflections`
- `GET /me/site/shares`
- `GET /assets/:id`
- `GET /health`
