# 꾸로 디자인 적용 기록

대상: Figma `tr6x4yOctyhtQrH9LIMKfr`, 목업 페이지 `17:64`. 와이어프레임 페이지는 수정하지 않았습니다.

- 16개 주요 화면과 보조 상태/공통 컴포넌트에 primary `#2B52A3`, secondary `#B3C4E9` 및 파생 중성색 적용
- 글자 크기 12/14/16/20/24/32/48, 본문 150%, 제목 125%의 로컬 텍스트 스타일로 통일
- 아이콘과 주요 버튼의 대비 보완, 기록/태그 통합 저장 및 원본 재확인 안내 문구 반영
- 앱은 Pretendard를 자체 제공하며 브라우저의 폰트 로딩까지 검증

**남은 제한:** Figma MCP의 실행 환경에는 Pretendard가 없습니다. `listAvailableFontsAsync`에서 없음을 확인했고 정확한 `Pretendard Bold` 로드도 실패했습니다. 따라서 Figma 텍스트 자체는 Noto Sans KR로 남아 있습니다. `typography/family=Pretendard` 설계 토큰과 스타일 설명은 지정했지만 실제 적용 완료로 표시하지 않습니다. 로컬 글꼴이 설치되어 있다는 사실만으로 클라우드 편집 도구가 그 글꼴을 쓸 수는 없습니다. 사용자 컴퓨터 조작은 진행하지 않았습니다.

`figma-state.json`에 파일/페이지/핵심 노드 ID를 보관했습니다. `update-mockup.js`는 적용 시점의 마이그레이션 기록이며 현재 캔버스에 무조건 재실행하는 용도가 아닙니다. `figma-feed.png`는 최종 색상과 아이콘 대비를 확인한 Figma 화면입니다. `screenshots/`는 실제 앱 E2E에서 찍은 화면입니다.

Figma 글꼴이 사용 가능해지면 Mockup/type 스타일과 해당 페이지의 텍스트에 Pretendard Regular/Medium/Bold를 적용하고 재검증하는 작업이 남아 있습니다.

카카오 로그인 버튼: [공식 디자인 가이드](https://developers.kakao.com/docs/ko/kakaologin/design-guide)의 노란색과 [공식 SVG 리소스](https://developers.kakao.com/tool/images/resource/preview/login-complete-ko.svg)의 말풍선 심볼을 사용합니다. 앱 텍스트는 Pretendard로 유지합니다.
