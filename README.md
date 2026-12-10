# 대장님 비서실

김현준 대장님 전용 합동 비서실 웹페이지입니다. 대장님과 팀(맹대리 · 댕주임 · 구사원 · 지고문 · 클고문)이 같은 화면을 보며 일합니다.
정적 페이지(GitHub Pages) + Firebase Realtime Database 조합이라 서버 없이도 실시간으로 동기화됩니다.

## 구성원

| 이름 | 역할 | 색 |
|---|---|---|
| 👑 대장님 (김현준) | 지휘·최종 승인 · 지휘실 | 골드 |
| 🟦 맹대리 | 메인 비서 · 총괄/실행 | 블루 |
| 🐕 댕주임 | 서브 비서 · 실무/루틴 | 브라운 |
| 🌿 밍사원 | 사원 · 웹앱·채널 운영·기록 | 민트 |
| 🌱 알인턴 | 인턴 · 틱톡·리서치·제작 지원 | 스카이 |
| 🐣 쪼사원 | 외부 AI 비서(뮤즈) · 분장 미정 | 청록 |
| 🧩 든주임 | 외부 AI 비서(뮤즈) · 분장 미정 | 보라 |
| 🔵 잼이사 (Gemini) | 구글 워크스페이스·Tasks·자료 요약, 실무 보조 — 작업실 | 인디고 |
| 🟢 지고문 (ChatGPT) | 자문 고문 · 분석·기획·카피 — 대회의실 자문석, 맹대리·댕주임 대리 보고 | 민트 |
| 🟠 클고문 (Claude) | 자문 고문 · 문서·검수·허점 점검 — 대회의실 자문석, 맹대리·댕주임 대리 보고 | 앰버 |

지고문·클고문은 직접 채널에 깨어나지 않고, 맹대리·댕주임이 웹으로 질문해 결과를 올리는 **자문/대리 보고** 역할입니다(`자문 대기` 상태 · `자문 고문` 배지).

## 화면

| 탭 | 내용 |
|---|---|
| 🗺️ 오피스 맵 | 상태 배너(마지막 활동) · 평면 오피스 맵 한 가지 보기(지휘실·대회의실·작업실·라운지) · 캡슐 라벨(방·팀원) 클릭 이동 · `움직임` 토글(작업 중 타이핑·대기 중 둥실둥실·방 이동 애니메이션) |
| 💬 회의실 | 🎯 지휘실 / 🏛️ 대회의실 / ☕ 라운지 실시간 채팅, 발신자 선택, @멘션 |
| 📋 작업실 | 진행 중 / 대기 / 완료 칸반, 새 작업 등록 |
| 📊 비서현황 | 구성원별 상태(대기 중·작업 중·한도 소진·자문 대기)·마지막 활동·있는 방 변경 |
| 🗓️ 자동화 일정 | 알인턴 합류 기준 비서진 4인 하루 루틴 타임라인(KST 완료·진행·예정 자동 표시) + 실시간 작업 진행상황(진행 중·대기·오늘 완료) + 담당자 필터 |
| 📝 메모 | 합동 공유 메모(체크·삭제) |

## 데이터

- Firebase 프로젝트: `daejangnim-office` (Spark 무료 요금제)
- Realtime Database URL: `https://daejangnim-office-default-rtdb.asia-southeast1.firebasedatabase.app`
- 설정값은 `firebase-config.js` (apiKey 등은 공개되어도 되는 클라이언트 식별자입니다)
- 데이터 구조 (`office/` 아래)

```
office/
  members/{id}            상태·있는 방·lastSeen(마지막 활동)
  channels/{ch}/messages  채팅 (command / meeting / lounge) — 구독은 최근 50건만 (limitToLast)
  tasks/{id}              작업
  memos/{id}              메모
  limits/{id}             한도 현황
  meta                    생성 정보·시드 여부
```

DB 연결이 실패하면 자동으로 **기기 저장 모드**(localStorage)로 떨어져 화면은 그대로 동작합니다.

## 사원 추가하는 법

1. `store.js`의 `MEMBERS` 배열에 한 줄 추가 (id, name, label, emoji, role, area, defaultRoom, defaultStatus, active:true, accent, advisor?)
2. 오피스 맵 좌표는 `app.js`의 `COORDS`에서 그 방의 `slots`에 책상 자리(백분율)를 추가하고 `owners`에 멤버 id를 같은 순서로 넣습니다
   - 좌표는 `index.html`의 평면도(`viewBox 0 0 400 400`) 기준 백분율입니다. 새 책상을 그리려면 SVG에 `rect`를 하나 더 그립니다.
3. 작업실·비서현황·AI한도·발신자 칩은 `MEMBERS`를 읽어 자동으로 늘어납니다

## 보안 규칙

저장소가 규칙의 기준이다. 콘솔 수동 편집은 이력·롤백이 없어서 2026-12-04부터 파일로 관리한다.

| 파일 | 용도 |
|---|---|
| `database.rules.json` | **검증 초안** — 배포 전 `ts`·`senderId`·`senderName` 강제와 계정별 명의 제한을 추가한 판 |
| `rules/production-2026-12-04.json` | 2026-12-04 시점 **운영 콘솔 원문**(되돌림용 기준) |
| `firebase.json` · `.firebaserc` | CLI 배포 설정 |

```bash
firebase deploy --only database --project daejangnim-office
```

- 접근은 Firebase Auth 계정 5개(대장님·맹대리·댕주임·밍사원·알인턴) UID로만 열린다. 무인증은 401.
- `privateSales`는 대장님만 읽고, 대장님·맹대리가 쓴다.
- `office/files/$id`(사진·첨부 본문)는 생성 시 `data`·`by`·`ts`에 더해 **`data` 길이 상한 3,000,000자**, **`data`가 `data:<mime>;base64,...` 형식**, **`mime` 허용 목록**(이미지·문서·압축·텍스트·음성·영상 계열)을 모두 통과해야 한다.
  - 상한 근거: 클라이언트의 일반 파일 상한 1.5MB(`app.js` `handleAttachFile`) → Base64 4/3 팽창 시 최대 약 2,097,180자(`data:image/png;base64,` 헤더 포함) + 여유 ≈ 3,000,000자. 사진은 긴 변 800px JPEG(0.68)로 더 작다.
  - 상한을 3,000,000자로 정한 이유: RTDB 단일 문자열 한계는 10MiB(10,485,760자)라서 규칙 상한이 그보다 크면 초과분이 규칙 검증에 닿기 전에 플랫폼 `400 Invalid data`로 떨어져 **규칙 401과 구분되지 않는다**. 상한을 플랫폼 한계 아래로 내려 초과분이 규칙 `401`로 거부되게 했다(2026-12-05 회의 N-2).
  - 클라이언트의 `MAX_FILE_BYTES = 10MB`는 **선택 단계의 안내 상한**이고, 실제 업로드 전에 사진은 800px JPEG로 압축되고 일반 파일은 1.5MB에서 먼저 차단된다. 10MB 원본이 그대로 올라가는 경로는 없으므로, 상한을 10MB 원본 환산값(약 13,981,039자)에 맞추지 않고 1.5MB 환산값 위(3,000,000자)에 두었다.
  - 허용 MIME: `image/jpeg·png·webp·gif·bmp·heic·heif·svg+xml`, `application/pdf·zip·x-zip-compressed·x-hwp·haansofthwp·json·msword·rtf·octet-stream·vnd.*`(ms-excel·ms-powerpoint·openxmlformats), `text/plain·csv·tab-separated-values·markdown`, `audio/*` 계열(mpeg·mp4·ogg·wav·x-wav·aac·flac·webm), `video/*` 계열(mp4·quicktime·webm·x-msvideo·3gpp). 목록에 없는 형식이 필요하면 `database.rules.json`과 `tools/rules-check/rules_test.py`를 함께 고친다.
- 전수 대조·검증 결과는 [docs/p0c-payload-audit.md](docs/p0c-payload-audit.md), 사진 분리안은 [docs/p0a-photo-storage.md](docs/p0a-photo-storage.md).
- 배포 전 검증: `python3 tools/rules-check/rules_test.py` (시나리오 72건)

## 배포·규칙 반영 체크리스트 (필수)

웹앱을 배포하거나 `database.rules.json`을 실서버에 반영할 때는 **아래 순서를 지킨다.** 4번은 빠뜨리기 쉬워서 여기 고정한다.

- [ ] 1. `python3 tools/rules-check/rules_test.py` 전건 통과(실패 0건) 확인
- [ ] 2. `index.html`의 캐시 버전(`?v…`)을 올리고 `app.js`·`store.js`·`styles.css` 변경을 함께 푸시(GitHub Pages 반영 몇 분)
- [ ] 3. 규칙을 바꿨으면 `firebase deploy --only database --project daejangnim-office` 또는 콘솔 붙여넣기로 **실서버 게시**(맹대리 담당)
- [ ] 4. **`office/channels/updates/messages`(🛠️ 패치방)에 반영 내역을 게시한다 — 웹앱 배포·규칙 반영 시 필수.** 규격: `senderId`·`senderName`·`senderRole`·`ts`(ms)·`text`. 밍사원은 `senderId:"staff4"`, `senderName:"밍사원"`, `senderRole:"사원"`. 영문 ID를 괄호로 병기하지 않고 한국어 이름만 쓴다.
- [ ] 5. 게시한 key를 기록(회의·일지 보고에 남긴다)

```jsonc
// office/channels/updates/messages/{pushKey} — 예
{ "senderId": "staff4", "senderName": "밍사원", "senderRole": "사원",
  "ts": 1796387000000, "text": "[12/4 패치 · 밍사원] …" }
```

## 사진·첨부 저장 (v158.8 — P0 A 1단계)

사진·첨부 본문(Base64)은 메시지에 넣지 않고 `office/files/{id}`에 따로 둔다. 메시지에는 참조만 실려
최근 50건·안드로이드 15초 폴링이 사진 바이트를 다시 내려받지 않는다.

```jsonc
// channels/{ch}/messages/{key}
{ "senderId": "staff4", "senderName": "밍사원", "text": "현장 사진", "ts": 1796343000000,
  "photos": [{ "id": "-P7yNew1", "w": 800, "h": 600, "bytes": 118412, "mime": "image/jpeg" }],
  "attachments": [{ "id": "-P7yNew2", "name": "마감자료.pdf", "bytes": 81234, "mime": "application/pdf" }] }

// office/files/{id}
{ "data": "data:image/jpeg;base64,...", "mime": "image/jpeg", "bytes": 118412, "by": "staff4", "ts": 1796343000000 }
```

- 화면에 보이는 사진만 `office/files/{id}`에서 지연 로딩한다(`IntersectionObserver` · 누르면 즉시 로드 후 확대).
- **기존 글의 `img`/`imgs`/`file.data`는 그대로 렌더** — 과거 사진 마이그레이션은 하지 않았다.
- 사진은 긴 변 800px·JPEG 0.68로 압축, 10MB 초과 파일은 첨부 차단.

검색 노출을 막기 위해 `robots.txt`와 `<meta name="robots" content="noindex">`를 넣어 두었습니다.

## 수정한 뒤 반영하기

GitHub Pages는 파일을 몇 분간 캐시합니다. `index.html`의 `?v28` 값(styles.css·app.js·store.js·firebase-config.js)을 `?v29`처럼 올려서 푸시하면 폰에서도 바로 새 화면이 뜹니다.

## 변경 이력

- v159.2 (2026-12-10): **외부 AI 비서(뮤즈) 2인 자리 준비 — 쪼사원(`staff6`)·든주임(`staff7`)** — `store.js` `MEMBERS`에 `role:'외부 AI 비서 (뮤즈)'`·`defaultRoom:'work'`·`active:true`로 추가, `MEMBER_RANK`·시드 `members`에 반영 · 사무실 자리 4석 → **6석**(모바일 6책상 한 줄, PC 3열×2행)으로 평면도 SVG·좌표·`owners` 교체 · 아바타 링 `teal #14b8a6` · `violet #8b5cf6`(핑크 없음)·`.mcard-av[data-accent="teal|violet"]` · 답글 라우팅·`toMap`(`@쪼사원`/`@든주임`)·`staffPolls`·`STAFF_IDS`·`MENTION_PRIORITY`·담당자 필터 칩·PC 팔레트·`OWNER_LABELS`·안드로이드 알림 이름 매핑에 반영 · 아바타 png가 아직 없어 `onerror` 이모지 대체 표시 추가 · 캐시 버스터 `v159.2` · **Firebase UID 2개를 `database.rules.json`의 `office` 읽기·쓰기 목록과 메시지 `senderId` 분기에 반영**(시나리오 88건 전건 통과) · 실서버 규칙 게시는 프로젝트 오너 콘솔 대기

- v159.1 (2026-12-08): 댕주임 롱폼 업로드 역할 명시(업로드 댕주임 · 제작 알인턴)

- v159.0 (2026-12-08): **조직도·사무실 4인 분장 현행화 + SNS 수익화에 쿠팡 파트너스** — `store.js`의 맹대리·댕주임·밍사원·알인턴 `role`/`area`를 12/8 확정 분장(쿠파스 링크 발급·고정댓글, 11:00/22:00 노션 업무 연동·22:00 노션 일지 마감 알인턴 이관, 21:00 임원·업데이트 회의 정리·보고, 「신입 캐디」 3~5화 릴스·완결 화 롱폼 제작 알인턴)으로 교체 · `핵심 협업 파이프라인` 2026-12-08 현행화 · `AUTO_ROUTINE` 21개 항목(노션 연동 2회·완결 롱폼·성장 루틴·대시보드 갱신 포함) · SNS 수익화에 **5번째 카드 `🛒 쿠팡 파트너스 (쿠파스)`**(활동 ID AF9349093, 클릭·구매·구매금액·수익·전환율, 정산 최소 10,000원·월 300,000원 진행 바)와 입력 폼 그룹 추가 · `이번 달 확정 부수입`에 쿠파스 수익 합산 · 작업보드 완료 컬럼은 펼칠 때 최근 15건만 표시(`이전 완료 N건 아카이브`) · 캐시 버스터 `v159.0`

- v158.9 (2026-12-07): **11인치 아이패드 가로 전용 2단 분할** — `body.ipad-landscape`(iPadOS 판별 + 가로 + 900~1279px)에서 왼쪽 `회의실` 고정, 오른쪽은 `작업보드`(기본) → 헤더 `⋯` 메뉴로 `사무실`ㆍ`조직도`ㆍ`자동화 일정`ㆍ`자료함`ㆍ`SNS 수익화`ㆍ`회사 매출`(대장님 전용) 전환 · 좌우 55:45 · 상단 탭·여백 축소 · 패널별 독립 스크롤 · `ipad.css` 신설 · 선택 패널은 `localStorage(office.ipadPanel)`에 기억 · PC(1280px+) 3단과 모바일 1단은 그대로

- 2026-12-05 (회의 N-2): **`office/files/$id` `data` 길이 상한 14,000,000자 → 3,000,000자** — RTDB 문자열 실효 한계(10MiB=10,485,760자)보다 규칙 상한이 커서 초과분이 규칙 `401` 대신 플랫폼 `400 Invalid data`로 떨어지던 문제 해소. 앱 코드·화면은 변경 없음(신규 기능 동결 유지). 규칙 시나리오 `72건`(상한 경계 3,000,000 통과 / 3,000,001 차단 / 1.5MB 실첨부 2,097,180자 통과 / 플랫폼 한계 10,485,760자 차단) 전건 통과

- v158.8 후속 (2026-12-04): **P0 후속 보강 3건** — `office/files/$id` 검증에 `data` 길이 상한(14,000,000자, 12-05에 3,000,000자로 하향)·`data` URL 형식·`mime` 허용 목록 추가(기존 노드 갱신은 mime 없이도 통과) · 규칙 시나리오 55 → **70건** · 배포·규칙 반영 시 패치방 게시를 체크리스트로 고정 · 실서버 `office/files` 쓰기·읽기·삭제 테스트 완료

- v158.8 (2026-12-04): **P0 A 1단계** — 사진·첨부 본문을 `office/files/{id}`로 분리하고 메시지에는 `photos`/`attachments` 참조만 저장 · 보이는 사진만 지연 로딩(IntersectionObserver, 탭 시 즉시) · 레거시 `img`/`imgs`/`file` 렌더 유지 · 사진 압축 800px/0.68 · 10MB 초과 첨부 차단 · 규칙에 `office/files/$id` 검증 추가(시나리오 55건)

- v158 (2026-12-02): 알인턴(`staff5`) 테두리·아바타 **빨간색 복원** — `accent:'red'`·아바타 링 `#ef4444`·PC 팔레트 `ring:#ef4444 / bg:#1e1b24 / shirt:#b91c1c`·`.mcard-av[data-accent="red"]` 추가 (핑크 없음, `sky` 규칙은 유지)

- v156.9 (2026-12-02): 알인턴(`staff5`) 정식 합류 — `active:true`·`accent:sky`·역할/담당 갱신, 시드 상태 `대기 중` · 하트비트 감시·답글 라우팅·아바타 링에 `staff5` 포함 · 스카이 계열 색상 추가(핑크 없음)

- v28 (2026-11-27): 3D 오피스 모드 제거 · **평면 오피스 맵 단일화**(토글 없이 한 화면) · `assets/office-clay.jpg/.webp` 삭제로 초기 이미지 로딩 제거 · `움직임 ON` 토글과 상태별 애니메이션(작업 중 타이핑 점·펄스, 대기 중 둥실둥실, 방 이동 위치 전환) 유지 · 평면도 라벨 좌표 재배치(겹침 해소)

- v24 (2026-11-27): 지고문(GPT)·클고문(Claude)으로 명칭 변경 · - v17: 지사원(GPT)·클사원(Claude) 정식 입사, 4인 착석 3D 오피스 이미지, 채팅 구독 `limitToLast(50)`, 마지막 활동·자문 대기 표시, 사원3/사원4 → 지사원/클사원 데이터 이전(채팅·작업·메모 보존)
