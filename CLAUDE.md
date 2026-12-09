# 도름막대(DoRm-bar) — AI로 고쳐 쓸 때 안내

이 파일은 Claude·Codex 같은 AI 코딩 도구가 먼저 읽는 안내입니다. 사람도 읽어 두면 좋습니다.

## 구조
- 일렉트론 앱 하나로 맥·윈도우를 함께 지원합니다. 프레임워크 없이 HTML·CSS·JS만 씁니다.
- `src/main.js`: 창·트레이·단축키·주기적으로 값 모으기·IPC
- `src/bar.*`: 막대 화면 / `src/settings.*`·`settings-buttons.js`: 설정 창
- `src/config.js`: 설정 기본값과 검증(새 설정 항목은 여기 `DEFAULTS`와 `sanitize`에 꼭 추가)
- `src/actions.js`·`keys.js`·`win-helper.js`: 단추 실행(글자·단축키·열기·웹 주소), 음악, 캡처

## 지켜 주세요
- 화면(렌더러)은 `contextIsolation`·`sandbox`를 켠 채로 둡니다. 새 기능은 `preload.js`에 함수 하나를 열고, `main.js`에서 `guard(fromBar|fromSettings, …)`로 보낸 창을 확인합니다.
- 렌더러가 보낸 값으로 셸 명령을 만들지 마세요. 실행할 내용은 설정(`config.js`에서 검증된 값)에서만 꺼냅니다.
- 비밀번호·토큰·개인 경로를 코드나 예시에 넣지 마세요.
- 일렉트론 45의 클립보드는 비동기 API입니다(`clipboard.read/write/readText/writeText`, `ClipboardItem`).

## 실행·시험
- `npm install` → `npm start`
- 화면 저장 시험: `DORM_SNAP=막대.png npx electron .` → 6초 뒤 그림과 `막대.png.json`(창 크기·단축키 등록 여부). `DORM_SNAP_SETTINGS=설정.png`(설정 창), `DORM_SNAP_JS="…"`(찍기 전 막대에서 실행), `DORM_SNAP_HIDE=1`(숨기기 시험), `DORM_SNAP_MOVE="x,y;x,y"`(그 자리로 옮긴 뒤 실제 자리 기록 — 자석 시험), `DORM_SNAP_MENU=1`(오른쪽 클릭 메뉴 띄우기), `DORM_SNAP_SETTINGS_JS="…"`(설정 창에서 실행 — 실제로 저장되니 설정 파일을 먼저 복사해 둘 것). 화면에 내 설정이 보이니 공유할 때 주의
- 설치 파일: `npm run dist:mac`(맥에서), `npm run dist:win`
