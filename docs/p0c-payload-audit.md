# P0 C — 6채널 payload 전수 대조와 `database.rules.json` 초안

작성 2026-12-04 · 최종 갱신 2026-12-10(`v159.2` U-14 1·2차: 임원 명의 발신 제거·노드별 쓰기 분리) · 담당 밍사원 · 상태 **저장소 반영 완료 / 실서버 게시 대기(프로젝트 오너 권한 필요)**

이 문서는 2026-12-02 22:30 임원 회의의 `D-3(C)`·`T-1`·`T-2` 과제를 위해,
실제 RTDB의 모든 쓰기 경로와 payload를 코드·실데이터로 대조한 결과와 그 위에 작성한 규칙 초안을 정리한 것이다.

- 대조 기준 시각: 2026-12-04 09:40 KST (RTDB REST 읽기 1회)
- 대상: `daejangnim-office` 저장소 `v158.7`(커밋 `493dcb5`), Firebase RTDB `daejangnim-office-default-rtdb`
- **이 문서의 규칙은 아직 Firebase에 배포하지 않았다.** 저장소 반입만 한 초안이다.

---

## 0. 결론 3줄

1. 현행 규칙은 `office` 전체에 5개 UID 읽기·쓰기를 통째로 허용하고, `privateSales`만 대장님 읽기 / 대장님·맹대리 쓰기로 막고 있다. 경로별·필드별 검증은 **없다**.
2. 쓰기는 17개 노드·약 40개 필드로 전부 열거됐고, 그중 메시지만 `senderId`·`senderName`·`ts`가 빠지면 화면이 깨진다(현재 12-01 이후 누락 0건, 11-28~30에 203건).
3. 초안은 ① 접근 게이트(읽기 7 UID, 쓰기 5 UID — `v159.2` U-14 2차에서 신규 2명은 노드별 세분화)를 두고 ② 생성 시점에만 `ts`·`senderName`·`senderId`·본문을 강제하며 ③ `senderId`를 **계정별 허용 명의**로 제한해 비서 간 사칭을 막는다. 시나리오 128건·실데이터 1,714건 대조에서 정상 쓰기 차단 0건.

---

## 1. 인증 구조 (확인)

| 명의 | Firebase UID | 계정 이메일 | 쓰는 곳 |
|---|---|---|---|
| 대장님(김현준) | `Dn2QuQ2arhceC2vmUWqYPNgAJRt1` | `daejangnim@daejangnim-office.local` | 웹앱(대장님 본인), `privateSales` |
| 맹대리 | `eyQJxnzg08Q9r9ZSvc9V2A9rT3I2` | `maeng@daejangnim-office.local` | 5분 감시·노션 연동·SNS 대시보드, 고문 대리 발신 |
| 댕주임 | `T7yekCzoS0XdzPjhndgjvBzkoaq2` | `daeng@daejangnim-office.local` | SNS·블로그 루틴 |
| 밍사원(`staff4`) | `jovek8v2lPZDaZMyTw6TFPlItRu2` | `ming@daejangnim-office.local` | 5분 감시(`check.sh`)·웹푸시(`send_push.py`)·인스타/스레드 |
| 알인턴(`staff5`) | `YWUWAAIRThgq6ugCH5mjEdFFohB2` | (콘솔 확인 필요) | 틱톡·리서치·제작 |
| 쪼사원(`staff6`) | `bBYe2l3oSGTheCHon1TP7F5UOu93` | `jjo@daejangnim-office.local` | 외부 AI 비서(뮤즈) — 2026-12-10 UID 수령, `v159.2` |
| 든주임(`staff7`) | `4VsJ04QI9eMypvqqiYRKljORoKB3` | `deun@daejangnim-office.local` | 외부 AI 비서(뮤즈) — 2026-12-10 UID 수령, `v159.2` |

- UID·현행 규칙 원문은 2026-12-04 맹대리 측 회신으로 수령(`rules/production-2026-12-04.json`).
- **계정 7개 / 명의 10개**다(v159.2에서 `staff6`ㆍ`staff7` 계정 2개 추가). 계정이 없는 명의 3개(`gu` 잼이사·`jigo` 지고문·`keugo` 클고문)는 고문이라 앱에 깔려 있지 않고, 비서가 **대리 발신**한다.
- 대리 발신은 실데이터로 확인된다: `updates`의 고문 글 18건이 `onBehalfOf: 'maeng'`(맹대리 발신), 3건이 `onBehalfOf: 'staff4'`(밍사원 발신).
- 이메일은 앱 로그인 화면 기본값·기존 기록 기준이며, **콘솔 Users 목록으로 1회 육안 확인이 필요하다**(아래 9절).

---

## 2. 쓰기 경로 전수 표

`office` 아래 실제로 값이 쓰이는 노드 전부. "쓰는 주체"는 코드에서 확인된 호출부다.

| # | 경로 | 쓰는 주체(근거) | 저장 필드(타입) | 규모 | 초안 처리 |
|---|---|---|---|---|---|
| 1 | `channels/{ch}/messages/{key}` | 웹앱 `sendMessage()` app.js:827, 각 비서 스크립트(REST) | `senderId`, `senderName`, `text`, `ts`, `to`, `replyTo`, `replyQuote`, `img`, `imgs`, `file`, `ack`, `ackAt`, `ackBy`, `ackName`, `editedAt`, `mode`, `onBehalfOf` | 1,263건 | **검증(생성)**: `senderId`·`senderName`·`ts` 필수, 본문 또는 첨부 필수, 계정별 명의 제한 |
| 2 | `channels/{ch}/messages/{key}` (수정) | app.js:2125(글 수정), check.sh:180(ack) | `text`+`editedAt`, `ack` | ack 356건 | `senderId` 불변일 때만 허용, `ts`는 숫자만 |
| 3 | `tasks/{key}` | app.js:1055(등록)·1022/1087(수정)·1074(삭제), 노션 연동 | `title`,`assignee`,`status`,`category`,`kind`,`due`,`vendor`,`amount`,`notionStatus`,`syncStatus`,`notionPageId`,`ts`,`updatedAt`,`source`,`priority` | 98건 | **검증(생성)**: `title` 필수 + `status∈{doing,waiting,done}`, `assignee`·`ts`는 있으면 타입 검사(없어도 통과) |
| 4 | `library/{key}` | app.js:2276(자료함 추가)·2284(삭제) | `title`,`url`,`tag`,`by`,`ts` | 17건 | **검증(생성)**: `title` 필수 |
| 5 | `members/{id}` | app.js:850(발신 시 lastSeen), 2224/2250(상태·방 변경), check.sh(heartbeat) | `status`,`room`,`lastSeen`,`lastSeenAt`,`lastResponseAt`,`lastPollAt`,`currentTask`,`task`,`statusAt`,`updatedAt` | 8명 | `status`는 문자열이면 통과(열거값 강제는 보류) |
| 6 | `limits/{id}` | app.js:2226/2252 | `state`,`memo`,`updatedAt` | 7명 | `state`는 문자열이면 통과 |
| 7 | `claims/{msgKey}` | check.sh `try_claim()` (IF-MATCH PUT) | `owner`,`at` | 149건 | **검증**: `owner` 문자열·`at` 숫자 |
| 8 | `heartbeat` | check.sh | `ts`,`by` | 상시 | **검증**: 둘 다 필수 |
| 9 | `pushSubs/{key}` | app.js:1649(등록)·1673(해제), send_push.py(만료 삭제) | `endpoint`,`keys`,`sender`,`uid`,`ua`,`updatedAt` | 3건 | **검증(생성)**: `endpoint` 필수 |
| 10 | `snsStats` | app.js:1448(SNS 대시보드 저장) | `blog`,`instagram`,`threads`,`youtube`,`updatedAt`,`updatedBy` | 4채널 | `updatedAt` 숫자면 통과 |
| 11 | `briefing` | 비서 스크립트 | `doneSummary`,`todoSummary`,`warnSummary`,`updatedAt` | 1 | `updatedAt` 숫자면 통과 |
| 12 | `memos/{key}` | 웹앱(시드·수동) | `text`,`by`,`done`,`ts` | 4건 | **검증(생성)**: `text`·`by`·`ts` |
| 13 | `schedules/{id}` | 비서 스크립트 | 배열(문자열 목록) | 6명 | 검증 없음(배열 형태 자유) |
| 14 | `meta` | store.js `ensureSeed()`(최초 1회) | `createdAt`,`seeded`,`version`,`legacyMigratedV24/V17` | 5 | 검증 없음 |
| — | `messages/sns`, `rooms/command/messages` | **쓰기 없음(레거시)** | 옛 스키마(`from`,`name`,`role`,`at`) | 2 | 읽기만, 쓰기 코드 없음 |
| 15 | `files/{id}` | 웹앱 `sendMessage()`(v158.8, 사진·첨부 본문) | `data`,`mime`,`bytes`,`by`,`ts`,`name?` | 신규 | **검증(생성)**: `data`(문자열·`data:<mime>;base64,…` 형식·3,000,000자 이하)·`by`·`ts` 필수, `mime` 허용 목록(둘 다 v158.8 후속 보강) |
| 16 | `privateSales/golfzon` (office 밖) | 맹대리(매출 입력), 앱은 읽기 | 월별 매출 | — | 대장님 읽기 / 대장님·맹대리 쓰기 (현행 유지) |

읽기 경로(참고): 웹앱 `members`,`tasks`,`library`,`snsStats`,`schedules`,`heartbeat`,`briefing`,`channels/{ch}/messages`(최근 50), `privateSales`(대장님만) / 감시 `channels/*/messages`(증분), `tasks`(최근 15), `claims` / 푸시 `pushSubs` / 안드로이드 `channels/{command,updates,sns}/messages`(최근 5, 15초).

---

## 3. 메시지 payload 필드 사전 (3채널 1,259건 실측)

| 필드 | 타입 | 실제 분포 | 필수(초안) |
|---|---|---|---|
| `senderId` | string | 8개 명의 (daejangnim 469·staff4 301·maeng 249·daeng 172·staff5 28·gu 14·jigo 13·keugo 13) | **필수** |
| `senderName` | string | 한글 라벨. 11-28~30 203건 누락, **12-01 이후 0건** | **필수** |
| `text` | string | 0~1,858자 | 본문 또는 첨부 중 1개 |
| `ts` | number(epoch ms) | 1,262/1,263. 1건 누락(`-P7Wv6rs1vXgq0c4NE8z`) | **필수(숫자)** |
| `to` | array\<string\> | 1~5개, `all` 포함 | 선택 |
| `replyTo` | string | 263건 | 선택 |
| `replyQuote` | object | 1건 | 선택 |
| `img` | string(data URL) | 26건, 8KB~750KB | 선택 |
| `imgs` | array\<string\> | 2건(각 2장, 총 4장) | 선택 |
| `file` | object{name,size,data} | 6건 | 선택 |
| `ack` | string | `완료` 340·`처리 중` 8·`전달됨` 7·`전달 대기(04:01)` 1 | 선택(자유 문자열) |
| `ackAt`/`ackBy`/`ackName` | number/string | 7·5·5 | 선택 |
| `editedAt` | number | 4 | 선택 |
| `mode` | string | `reply` 84·`notice`/`direct`/`message`/`report` 4 | 선택 |
| `onBehalfOf` | string | 25 (고문 대리 발신 표시) | 선택 |
| `senderRole` | string | `살림꾼 · 인턴` 22 (구버전) | 선택 |
| `from`/`name`/`role`/`avatar`/`id`/`at`/`createdAt`/`timestamp` | 혼재 | 레거시. 12-04 09:07 맹대리 글 1건이 `from/name/role`로 저장돼 `senderId` 누락(즉시 보정됨) | 미사용 |

메시지 1건 평균 약 3.8KB, 사진 36장(28개 글)이 전체 4.21MB(88%)를 차지한다.

---

## 4. 노드 규모

| 노드 | 건수 | 비고 |
|---|---|---|
| `channels/command/messages` | 522 | 사진 13개 글 2.13MB |
| `channels/sns/messages` | 413 | 사진 2개 글 0.33MB |
| `channels/updates/messages` | 324 | 사진 19개 글 1.74MB, 최근 50건 155KB |
| `channels/meeting/messages` | 3 | 시드 위주 |
| `channels/lounge/messages` | 1 | 시드 |
| `tasks` | 98 | |
| `claims` | 149 | |
| `library` | 17 | |
| `members` / `limits` / `schedules` | 8 / 7 / 6 | |
| `pushSubs` | 3 | |

`/office` 전체 직렬화 4.77MB. 회의 자료의 "6채널"은 **채팅 5방 + `briefing`/`tasks`**로 보는 것이 맞고, 안드로이드 알림 서비스는 그중 3방(`command`·`updates`·`sns`)만 15초마다 본다.

---

## 5. 현행 규칙 vs 초안

### 5-1. 현행 (`rules/production-2026-12-04.json`)

```
office          read/write = UID 5개 전체
privateSales    read = 대장님 / write = 대장님·맹대리
그 외 경로      전부 차단
```

### 5-2. 초안 (`database.rules.json`)

바뀌는 점만:

| 항목 | 현행 | 초안 |
|---|---|---|
| 접근 게이트 | UID 5개 | **읽기 7 UID / 쓰기 5 UID + 신규 2명은 노드별 세분화**(`v159.2` U-14 1·2차, 5-4절) |
| 메시지 생성 | 제한 없음 | `senderId`·`senderName`·`ts`(숫자, >1.6e12) 필수 + 본문/첨부 1개 필수 |
| 메시지 명의 | 누구나 아무 `senderId` | 계정별 허용 명의만 (아래 표) |
| 메시지 수정 | 제한 없음 | `senderId` 불변(빈 값이던 글은 복구 허용), `ts`는 숫자만 |
| 작업/자료/메모 생성 | 제한 없음 | 작업: `title`+`status` 열거값 / 자료: `title` / 메모: `text`·`by`·`ts` |
| `heartbeat`/`claims`/`pushSubs` | 제한 없음 | 필수 필드 타입 검사 |
| `privateSales` | 대장님 읽기 / 대장님·맹대리 쓰기 | **동일(변경 없음)** |

계정별 허용 명의(사칭 차단의 핵심):

| 계정 | 쓸 수 있는 `senderId` |
|---|---|
| 대장님 | `daejangnim` |
| 맹대리 | `maeng`, `gu`, `jigo`, `keugo` |
| 댕주임 | `daeng`, `gu`, `jigo`, `keugo` |
| 밍사원 | `staff4`, `gu`, `jigo`, `keugo` |
| 알인턴 | `staff5`, `gu`, `jigo`, `keugo` |
| 쪼사원(`staff6`) | `staff6` |
| 든주임(`staff7`) | `staff7` |

→ 비서끼리 서로의 명의를 쓰는 것(예: 맹대리 계정으로 `senderId: "staff4"`)은 막고, 기존 5계정의 고문 3인 대리 발신은 그대로 둔다. 신규 2명(`staff6`ㆍ`staff7`)은 U-14 1차(2026-12-10)로 고문 대리 발신도 제거해 **본인 명의만** 쓴다.

### 5-3. `T-1`·`T-2` 반영 메모

- `T-1`의 `senderId === auth.uid`는 **글자 그대로는 쓸 수 없다.** 앱이 `senderId`에 논리 ID(`maeng` 등)를 넣고 있고, 고문 3인은 계정 자체가 없다. 그래서 UID→명의 표로 같은 목적을 달성했다. 서버 시각 강제(`ServerValue.TIMESTAMP`)는 클라이언트 수정이 필요해 이번 초안에는 넣지 않았다(현재도 `Date.now()` 숫자라 검증은 통과).
- `T-2`(구성원 단일 소스)는 이 규칙과 직접 충돌하지 않는다. 다만 `T-2`를 하면 `members`가 유일한 기준이 되므로, 규칙의 `$mid` 목록도 그때 `/members` 기준으로 바꾸는 편이 좋다. 초안은 `$mid`를 **임의 키**로 두어 `T-2` 이후에도 깨지지 않게 했다.

### 5-4. U-14 1·2차 패치 (`v159.2`, 2026-12-10)

대장님 승인(1·2·3번 전체)으로 반영한 보강. 신규 2명 계정이 들어오면서 생긴 두 구멍을 닫는다.

**1차 — 임원 명의 발신 제거**: `$msg/.validate`에서 `staff6`은 `senderId === 'staff6'`, `staff7`은 `senderId === 'staff7'`만 허용(기존 `gu|jigo|keugo` 제거). 신규 2명이 임원 명의로 글을 올려 임원실을 사칭할 수 없게 한다.

**2차 — 노드별 쓰기 권한 분리**: `office` 루트 `.write`에서 `staff6`ㆍ`staff7` UID를 빼고 `.read`는 7명을 유지한다. 대신 두 계정이 실제로 쓰는 노드에만 `.write`를 붙인다.

| 노드 | 신규 2명 허용 범위 |
|---|---|
| `channels/$channel/messages/$msg` | 새 글 생성(`!data.exists()`) 또는 본인(`senderId`) 글만 수정 |
| `members/$mid` | `$mid`가 본인일 때만(`staff6`=`bBYe…`, `staff7`=`4VsJ…`) |
| `limits/$mid` | `$mid`가 본인일 때만 |
| `tasks/$task` | 새 작업 생성 또는 `owner`가 본인인 작업만 |
| `claims/$msgKey` | 새 선점 또는 `owner`가 본인인 클레임만 |
| `files/$id`ㆍ`library/$item`ㆍ`memos/$memo` | **새로 만들 때만**(기존 값 덮어쓰기·삭제 차단) |
| `briefing`ㆍ`snsStats`ㆍ`pushSubs`ㆍ`heartbeat` | **쓰기 차단**(기존 5명만) |

기존 5계정은 루트 `.write`를 그대로 가지므로 동작 변화가 없고, `/privateSales`는 diff 0(변경 없음)이다. 부작용: 신규 2명은 **남의 글에 `ack`를 붙이는 것도 막힌다**(본인 글만 수정 가능). 필요해지면 `ack` 필드만 예외로 여는 3차 패치로 다룬다.

---

## 6. 검증 결과

### 6-1. 시나리오 128건 (`tools/rules-check/rules_test.py`)

실제 `database.rules.json` 문자열을 파서로 평가해 확인했다. **128건 전부 기대값 일치.** (v158.8에서 `photos`/`attachments` 참조 글·`files` 노드 11건, v159.2에서 `staff6`ㆍ`staff7` 정상 발신·사칭 차단·`privateSales` 차단 16건, U-14 1·2차에서 임원 사칭 차단·타인 `members`/`limits`/`tasks`/`claims` 수정 차단·`snsStats`ㆍ`briefing`ㆍ`heartbeat`ㆍ`pushSubs` 쓰기 차단·`files`/`library`/`memos` 덮어쓰기 차단·본인 노드 쓰기 허용 40건 추가)

- 정상 발신 7계정 모두 통과(고문 대리 발신은 기존 5계정만 — 신규 2명은 U-14 1차로 본인 명의만)
- 사칭 차단: 대장님 사칭, 맹↔댕↔밍↔알 상호 사칭, 신규 2명의 임원(`gu`ㆍ`jigo`ㆍ`keugo`)ㆍ타 사원 사칭 전부 차단
- `ts`/`senderName`/본문 누락 차단, 사진만 있는 글 통과
- `ack` PATCH(기존 5계정이 남의 글에 붙이는 것) 통과, **미상 글 복구**(`senderId` 없던 글에 채우기) 통과 — 신규 2명은 본인 글에만 `ack` 가능
- `privateSales` 대장님 읽기, 맹대리 쓰기 통과 / 밍사원 차단

### 6-2. 실데이터 1,714건 대조 (`tools/rules-check/real_regress.py`, 2026-12-10 재실행)

| 항목 | 결과 |
|---|---|
| 기존 글에 `ack` PATCH 가능한가 | **1,714건 전부 가능** (차단 0) |
| 각자 자기 계정으로 다시 쓴다면 생성 검증 통과? | 1,517건 통과 / 197건 위반(전부 11-28~30 레거시: `senderName` 196, `ts` 1 — U-14 패치 전과 동일) |
| 12-01 이후 신규 글 | 위반 **0건** |

→ 규칙을 켜도 지금 쓰는 방식은 막히지 않는다. 11-28~30 레거시 글은 수정(ack)만 되고 재생성은 안 되는데, 이미 있는 글이라 문제되지 않는다.

---

## 7. 배포 절차 (대장님 승인 후)

```bash
# 0) 현재 RTDB JSON 백업 (맹대리 T-5 담당, 배포 직전 1회)
curl "https://daejangnim-office-default-rtdb.asia-southeast1.firebasedatabase.app/.json?auth=<대장님 idToken>" -o backup-$(date +%Y%m%d-%H%M).json

# 1) 저장소 반입분 확인
cd daejangnim-office
git diff --stat            # database.rules.json, firebase.json, .firebaserc 신규
diff <(python3 -m json.tool rules/production-2026-12-04.json) <(python3 -m json.tool database.rules.json) | head -50

# 2) 배포 (Firebase CLI 로그인 필요: firebase login)
firebase deploy --only database --project daejangnim-office

# 3) 롤백이 필요하면
#    콘솔 → Realtime Database → 규칙 → rules/production-2026-12-04.json 내용을 붙여넣고 게시
```

배포 전에 반드시: **콘솔 규칙 탭에 현행 원문이 그대로 있는지** `rules/production-2026-12-04.json`과 눈으로 대조(diff 0). 콘솔은 이 저장소 밖에서 수동 편집돼 왔으므로, 그 사이 바뀐 게 있으면 먼저 원문을 갱신한다.

---

## 8. 배포 후 테스트 매트릭스

배포 직후 5분 안에 아래를 확인한다(각 계정 토큰 필요).

| # | 확인 | 방법 | 기대 |
|---|---|---|---|
| 1 | 대장님 앱 발신 | 앱에서 글 1건 | 정상 표시 |
| 2 | 맹대리 발신 | REST PATCH `senderId: maeng` | 200 |
| 3 | 댕주임 발신 | REST PATCH `senderId: daeng` | 200 |
| 4 | 밍사원 발신 | REST PATCH `senderId: staff4` | 200 |
| 5 | 알인턴 발신 | REST PATCH `senderId: staff5` | 200 |
| 6 | 사칭 차단 | 맹대리 토큰으로 `senderId: staff4` | 401 |
| 7 | `ts` 누락 차단 | 아무 계정으로 `ts` 없이 발신 | 401 |
| 8 | `senderName` 누락 차단 | `senderName` 없이 발신 | 401 |
| 9 | ack PATCH | check.sh 1회 실행 | 기존 글 ack 정상 |
| 10 | 작업 등록 | 앱에서 작업 1건 | 정상 |
| 11 | 회사 매출 | 대장님 앱 `⛳ 회사 매출` | 수치 표시 |
| 12 | 푸시 | `send_push.py` 1회 | SENT ≥ 1 |
| 13 | 쪼사원ㆍ든주임 발신 | 각 계정 토큰으로 REST PATCH(`senderId` 본인) | 200 |
| 14 | 권한 분리 | 쪼사원 토큰으로 `members/maeng`ㆍ`snsStats` PATCH | 401 |
| 15 | 임원 사칭 차단 | 쪼사원 토큰으로 `senderId: jigo` 발신 | 401 |

6·7·8은 실패해야 정상이다(차단 확인). 6~8을 위해 일부러 만든 글이 남지 않도록, 실패 응답만 확인하고 데이터는 만들지 않는다.

---

## 9. 남은 위험·미확인

1. **콘솔 원문 시점** — `rules/production-2026-12-04.json`은 맹대리 회신본이다. 09:40 프로브로 확인한 동작(무인증 401, `office` 임의 경로 쓰기 200, `privateSales` 밍사원 401)과 일치하지만, 콘솔 화면과 1회 육안 대조가 남았다.
2. **계정 이메일** — 게이트는 `auth != null` + UID 목록(현재 7개)만 보므로 이메일과 무관하다. 이메일 표는 참고용이며 콘솔 Users에서 확인이 필요하다.
3. **읽기 범위** — 초안은 `office` 전체 읽기를 그대로 둔다. `pushSubs`(푸시 endpoint·키)까지 5계정이 읽을 수 있는 상태다. 회의 요구("pushSubs 읽기를 발송 계정으로 제한")를 하려면 `office` 루트 읽기를 없애고 경로별로 읽기를 부여해야 하는데, 한 경로라도 빠지면 앱·감시·앱알림이 조용히 멈춘다. **1주 관측 후 2단계로 분리**하는 것을 권한다.
4. **다중 경로 update** — `store.js`의 `ensureSeed()`/`migrateLegacyMembers()`는 `office` 루트에 여러 경로를 한 번에 쓴다. 지금은 `meta.seeded`·`legacyMigratedV24`가 있어 실행되지 않지만, 새 DB를 만들 때는 규칙을 잠시 풀어야 한다. 또 누군가 `channels/{ch}/messages` 노드를 통째로 PATCH하면 안에 있는 레거시 글(`senderName` 없음 203건)이 검증에 걸려 전체가 거부된다 — 코드에는 그런 호출이 없다.
5. **레거시 글** — `senderName` 없는 11-28~30 글 203건은 화면에서 이름이 뜨지만(코드가 `MEMBERS`로 보완), 수정 시 `senderName`을 새로 넣지 않으면 검증에 걸린다. 대량 보정은 별건.
6. **`senderRole`/`mode`/`ack` 자유 문자열** — 열거값을 강제하지 않았다. 앱이 모르는 값을 만나도 깨지지 않게 하기 위함이다.
