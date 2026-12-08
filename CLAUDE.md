# 26_도름막대 (DoRm-bar)

화면 위에 늘 떠 있는 상태 막대. 일렉트론(맥·윈도우 한 벌), 공개 저장소 https://github.com/mfire-math/DoRm-bar (MIT).
옛 Swift 위젯 막대(20_스트림덱상태판)의 공개용 새 판. 개인용 기능(카톡·점프·도름스)은 넣지 않음.

- 실행 `npm start`, 맥 설치 파일 `npm run dist:mac`(mactemp 빌드+임시 서명 afterPack), 윈도우 `npm run dist:win`(맥에서 빌드됨)
- 시험: `DORM_SNAP=막대.png DORM_SNAP_SETTINGS=설정.png DORM_SNAP_SCROLL=1400 npx electron .` → 6초 뒤 화면 저장(화면에 내 설정이 보이니 공유 주의)
- 일렉트론 45.4.1: 클립보드는 비동기 API(read/write/ClipboardItem). macOS 13 이상
- IPC는 보낸 창+문서 주소 확인(fromBar/fromSettings). 설정 변경은 설정 창만, 단추 실행은 막대만
- 내 단추: config.custom[{name, buttons[{label,type:text|key|app|url,value,enter}]}], 페이지 id c0~c5, 한 페이지 30개
- AI 제공자 .js는 설정에서 켠 것만 실행(실행 직전 재확인)
- 글꼴: 빙그레 메로나체 파일은 넣지 않음(공식 페이지에 앱 동봉 허용 문구 없음, 12-08) — 설치돼 있으면 사용
- 깃: 공개 main은 커밋 하나로 시작(작성자 mfire-math noreply). 옛 이력은 로컬 local-history 가지에만(올리지 말 것)
- 저장소 보호: 규칙 "main 보호"(삭제·강제 푸시 금지, 풀 리퀘스트+승인 1, 관리자는 통과), 보안 알림·자동 보안 수정 켬
- 리뷰: GPT 3회(12-08) 반영. 남은 것: 붙여넣기 직후 80ms 안에 창을 바꾸면 엔터가 바뀐 창으로 갈 수 있음, 같은 글자를 서식과 함께 막 복사하면 복원될 수 있음
- 확인 남음: 윈도우 실기(설치·입력·미디어 키·캡처·온도), 맥에서 뚫기 중 조종 칸 클릭, 글자·단축키 실제 입력
- 제안만 받은 것(안티·GPT 12-08): 숨기기 단축키, 수업 타이머, 설정 내보내기·불러오기, 수업/코딩 모드, AI 작업 완료 알림
