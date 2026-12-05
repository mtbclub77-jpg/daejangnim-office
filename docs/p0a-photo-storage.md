# P0 A — 사진 Base64 외부 분리 설계안

작성 2026-12-04 · 담당 밍사원 · 상태 **1단계(A-1) 구현 완료 2026-12-04 · 실서버 규칙 게시 대기 · 2단계(Storage)는 카드 결제 결정 대기**

---

## 0. 결론

1. 지금 사진은 **메시지 본문에 Base64 문자열로** 들어간다(`app.js:749 compressImageFile` → `app.js:838 payload.img/imgs`, `readSmallFile` → `payload.file.data`). 메시지를 조회할 때마다 사진 바이트가 통째로 다시 내려온다.
2. 현재 용량은 작다 — 사진 36장 4.21MB, DB 전체 4.77MB. **문제는 용량이 아니라 전송량**이다. 사진 한 장이 최근 5건 창에 걸리면 안드로이드 알림 서비스(15초 폴링)가 하루 600MB~1GB를 그 한 장에 쓴다.
3. 그래서 **결제 없이 오늘 바로 할 수 있는 1단계(별도 노드 분리 + 지연 로딩)** 를 먼저 권하고, **2단계(Firebase Storage 이관)** 는 대장님이 카드 결제를 결정하실 때 하도록 순서를 나눴다.

---

## 1. 지금 구조 (코드 확인)

```js
// app.js:749  사진 압축 — 긴 변 1000px, JPEG quality 0.74
resolve({ kind:'image', name:file.name, data: canvas.toDataURL('image/jpeg', 0.74) });

// app.js:764  파일 — 압축 없음, 크기 제한 없음
resolve({ kind:'file', name:file.name, size:file.size, data: reader.result });

// app.js:838~845 발신 payload
if (imgs.length === 1) payload.img = imgs[0].data;
else if (imgs.length > 1) payload.imgs = imgs.map(a => a.data);
if (files.length) payload.file = { name: files[0].name, size: files[0].size, data: files[0].data };
```

실측(2026-12-04 09:40):

| 항목 | 값 |
|---|---|
| 사진이 들어간 글 | 28건 (사진 36장 + 파일 6건) |
| 사진 바이트 합계 | 4.21MB (DB 전체 4.77MB의 88%) |
| 장당 평균 / 최대 | 120KB / 750KB |
| 채널별 | command 13글 2.13MB · updates 19글 1.74MB · sns 2글 0.33MB |
| 최근 50건 창 | command 22KB · sns 27KB · **updates 155KB** |

---

## 2. 왜 문제인가 (전송량 계산)

- 웹앱은 채널당 최근 50건을 구독한다(`MSG_LIMIT=50`). 사진이 그 창에 있으면 열 때마다, 새 글이 올 때마다 다시 내려온다.
- 안드로이드 `OfficeNotifyService`는 `command`·`updates`·`sns`를 **15초마다** `limitToLast=5`로 조회한다 → 하루 17,280회.
- 사진 120KB가 최근 5건 안에 남아 있는 동안: 120KB × 17,280 ≈ **2.0GB/일**(그 채널 하나). 회의 자료의 "사진 1장에 4GB대"와 같은 계산이다.
- 5분 감시(비서 3대)도 증분 조회로 바뀌었지만 첫 조회·폴백에서 창을 읽는다.

→ **본문에서 사진을 떼기만 해도** 이 위험이 사라진다. 저장 위치가 DB 안이든 밖이든 상관없다.

---

## 3. 선택지 비교

| 방안 | 4명+대장님 바로 사용 | 준비물 | 사진 공개 범위 | 월 비용(현 사용량) | 작업량 | 판단 |
|---|---|---|---|---|---|---|
| **A-1 별도 노드 + 지연 로딩** (`office/files/{id}`) | 가능(같은 Auth·같은 규칙) | 없음 | 현행과 동일(비공개 DB) | **0원** | 중(클라 수정) | **권장 1단계** |
| **A-2 Firebase Storage** | 가능(같은 Auth) | **Blaze 업그레이드 + 카드**, 버킷 위치 | 버킷 규칙으로 제어 | 저장 ≈ 0.01달러, 전송 수GB ≈ 0.5~1달러 | 중 | **권장 2단계** |
| A-3 Cloudflare R2 | 가능 | Cloudflare 계정, 업로드용 Worker(토큰을 브라우저에 둘 수 없음) | 공개 버킷 또는 서명 URL | 무료 10GB·전송 무료 | 큼(서버 1개 추가) | 보류 |
| A-4 Google Drive | **불가**(앱에서 OAuth 업로드 불가) | 비서가 대행 업로드 | 링크 공개 설정 필요 | 0원(15GB) | 중(대행만) | 대행 보조용 |
| A-5 GitHub 저장소 | 불가(공개 저장소 = 사진 공개, 토큰 노출) | — | **전체 공개** | 0원 | — | 부적합 |
| A-6 현행 유지(압축만 강화) | 가능 | 없음 | 현행 | 0원 | 소 | 임시 |

### Firebase Storage 사실 확인 (2026-12 기준)

- Cloud Storage for Firebase는 **Blaze(종량제) 요금제가 필수**다. Spark에서는 버킷 접근이 402/403으로 막힌다. Blaze로 올려도 무료 한도는 남는다.
- 무료 한도는 버킷 위치에 따라 다르다. `*.firebasestorage.app` 버킷의 무료 한도(5GB 저장·월 100GB 전송·월 5천 업로드)는 **us-central1/us-west1/us-east1에 만든 버킷만** 해당된다. 아시아 리전이면 무료 한도 없이 Google Cloud Storage 요금이 붙는다.
- 즉 "무료로 쓸 수 있는지"는 **버킷 리전**에 달려 있고, 그건 콘솔에서 확인해야 한다. 카드 등록과 예산 알림은 필수다.
- 출처: Firebase 문서 `storage/faqs-storage-changes-announced-sept-2024`, Firebase 요금 페이지.

---

## 4. 권장안 — 1단계: 별도 노드 + 지연 로딩 (결제 없음)

### 4-1. 저장 규격

메시지 본문에는 **참조만** 넣는다. (기존 `img`/`imgs`/`file`은 읽기 전용으로 계속 지원)

```jsonc
// channels/{ch}/messages/{key}
{
  "senderId": "staff4",
  "senderName": "밍사원",
  "text": "현장 사진",
  "ts": 1796343000000,
  "photos": [
    { "id": "-P7yNew1", "w": 1000, "h": 750, "bytes": 118412, "mime": "image/jpeg" }
  ],
  "attachments": [
    { "id": "-P7yNew2", "name": "마감자료.pdf", "bytes": 812344, "mime": "application/pdf" }
  ]
}

// office/files/{id}   ← 사진 본문만 따로
{ "data": "data:image/jpeg;base64,...", "by": "staff4", "ts": 1796343000000, "msg": "-P7yNew0" }
```

- 메시지 구독(50건·5건)에는 참조만 실려 전송량이 1/100 수준으로 줄어든다.
- 사진 본문은 **보이는 사진만** `store.get('files/{id}')`로 한 번 받아 캐시한다(IntersectionObserver 또는 탭 시 로드).
- 참조만 받으므로 안드로이드 15초 폴링 부담이 사라진다. 알림 서비스는 손댈 필요 없다(메시지 payload가 가벼워짐).

### 4-2. 바꿀 곳

| 파일 | 변경 |
|---|---|
| `app.js:749` `compressImageFile` | 긴 변 1000→**800**, quality 0.74→**0.68**, 결과에서 `data` 대신 `blob` 유지 |
| `app.js:764` `readSmallFile` | **10MB 상한** 추가(현재 무제한) |
| `app.js:838~845` `sendMessage` | 사진마다 `store.push('files', {...})` → 메시지에는 `photos:[{id,...}]`만 |
| `app.js:507` `msgHtml` | `photos`가 있으면 `<img data-photo-id>` 자리표시 → 보일 때 `files/{id}` 로드. `img`/`imgs`는 그대로 렌더 |
| `store.js` | `get()` 그대로 사용(추가 API 불필요) |
| `database.rules.json` | `office/files/{id}` 노드 검증 추가(아래) |

규칙 추가분:

```json
"files": {
  "$id": {
    ".validate": "!data.exists() ? (newData.hasChildren(['data','by','ts']) && newData.child('data').isString() && newData.child('ts').isNumber()) : true"
  }
}
```

### 4-3. 한계

- 사진이 **DB 안에** 남는다(1GB 한도). 지금은 4.8MB라 여유가 크지만, 하루 6장씩 쌓이면 연 260MB 수준.
- 사진 한 장을 열 때 DB 읽기가 1회 더 발생한다(전송량은 사진 크기 그대로, 다만 **조회 시점에 1회**).
- RTDB 값 하나의 크기 상한(10MB)은 그대로 적용된다 → 10MB 상한을 클라이언트에서 강제해야 한다.

---

## 5. 2단계 — Firebase Storage 이관 (대장님 결정 시)

1. Blaze 업그레이드 + **예산 알림(예: 1,000원)** 설정. 버킷 리전은 `asia-northeast3(서울)` 또는 무료 한도가 있는 `us-central1` 중 선택 — 무료 한도를 원하면 미국 리전, 속도를 원하면 서울.
2. Storage 규칙: 로그인 + 5개 UID만 쓰기, 읽기는 같은 5개 UID.
   ```
   rules_version = '2';
   service firebase.storage {
     match /b/{bucket}/o {
       match /office/{allPaths=**} {
         allow read: if request.auth != null;
         allow write: if request.auth != null
                      && request.resource.size < 5 * 1024 * 1024;
       }
     }
   }
   ```
3. 클라이언트: `uploadBytes` → `getDownloadURL()` → 메시지에는 `photos:[{url,...}]`. **1단계 스키마에서 `id` 대신 `url`만 바꾸면 되도록** 설계해 두면 이관이 쉽다.
4. 기존 사진 36장은 승인 후 이관(회의 결정: 기존 Base64 삭제는 승인 필요). 이관 스크립트로 `files/{id}` → Storage 업로드 후 메시지 참조 교체.

예상 비용(현재 사용량 4.2MB, 월 20MB 증가 가정): 저장 0.2GB → **월 0.005달러 미만**, 전송은 사진을 볼 때만 발생해 **월 1달러 미만**. 무료 한도(미국 리전)면 0원.

---

## 6. 검증 기준 (회의 수용 기준)

- [x] 신규 발신 글에 `img`/`imgs`/`file.data` **0건**, `photos`/`attachments` 참조만 존재 — 발신 경로(`sendMessage`)에서 본문 필드를 더 이상 싣지 않음
- [x] 사진이 있는 글을 열었을 때 이미지가 정상 표시(지연 로딩), 스크롤 시 로드 — 코드 반영, **실기기 확인은 배포 후 첫 사진 발신 때**
- [x] 기존 사진 글 28건이 그대로 보임(레거시 렌더 유지) — `img`/`imgs` 분기 그대로 둠
- [ ] 최근 50건 창 크기: updates 155KB → **40KB 이하** — 새 사진 글이 쌓인 뒤 측정(코드상 참조만 실림)
- [x] 안드로이드 알림이 그대로 동작(메시지 payload에 변화 없음) — 알림 서비스는 `text`만 읽고, APK는 원격 페이지를 로드하므로 재빌드 불필요
- [x] 10MB 초과 파일 선택 시 안내 후 차단
- [x] `office/files/$id` 규칙 보강(v158.8 후속): `data` 길이 상한·`data` URL 형식·`mime` 허용 목록 — 로컬 규칙 시뮬레이터 경계 시나리오(상한 통과 / 상한+1 차단) 포함 전건 통과(2026-12-05 시점 72건, 상한 3,000,000자)
- [x] 실서버 `office/files` 쓰기·읽기·삭제 1회 테스트(테스트 데이터 삭제 완료) — 상세는 아래 9절

---

## 7. 대장님 결정 사항

1. **1단계(무료)부터 할지** — 저장소 결정을 미룬 채 전송량 문제를 먼저 없앨 수 있다. (권장)
2. **2단계를 지금 할지** — Blaze 업그레이드(카드 등록)와 버킷 리전 선택이 필요하다. 비용은 월 1달러 미만 예상이나 **카드가 등록되고 예산 알림이 걸린다**는 점이 결정 사항이다.
3. 기존 사진 36장 이관·삭제 시점.

---

## 8. 1단계(A-1) 구현 결과 (2026-12-04, v158.8)

| 파일 | 변경 |
|---|---|
| `app.js` | `uploadFileBody()`·`loadFileBody()`·`observePendingPhotos()`·`hydratePhoto()` 추가. `sendMessage()`가 사진·첨부 본문을 `office/files/{id}`에 먼저 올리고 메시지에는 `photos`/`attachments` 참조만 저장. `msgHtml()`이 참조 사진을 `data-photo-id` 자리표시로 그리고 `#chatScroll` 루트 IntersectionObserver(rootMargin 400px)로 보일 때 로드. 사진 탭 시 즉시 로드 후 확대, 첨부 탭 시 본문을 받아 내려받기. `compressImageFile()` 1000/0.74 → **800/0.68** (+w/h/bytes 기록), `readSmallFile()` **10MB 상한** |
| `styles.css` | `.m-img.is-lazy`(로딩 전 자리) · `.m-img.is-loading` · `.m-img.is-broken` 추가 |
| `database.rules.json` | `office/files/$id` `.validate` 추가 — 생성 시 `data`(비어있지 않은 문자열)·`by`·`ts`(숫자, >1.6e12) 필수, 기존 노드는 통과. 메시지 본문 조건에 `photos`/`attachments` 추가 |
| `tools/rules-check/rules_test.py` | `photos`/`attachments` 참조 글과 `files` 노드 시나리오 **11건 추가 → 총 55건** |
| `index.html` | `app.js`·`styles.css` 캐시 버전 `v158.8` |

검증 결과:

- `python3 tools/rules-check/rules_test.py` → **55건 중 실패 0건**
- `RTDB_AUTH=... python3 tools/rules-check/real_regress.py` → 메시지 **1,264건**, 수정(ack) 불가 **0건**, 생성 규칙 위반 197건(전부 11-28~30 레거시: `senderName` 196 · `ts` 1). 규칙 변경 전과 동일.
- 앱은 배포 즉시 사진을 `office/files`로 올린다. **현행 운영 규칙도 `office` 전체 쓰기를 열어 두므로 규칙 게시 전에도 업로드는 동작**하고, 새 규칙은 게시 후부터 검증만 추가된다.

남은 일:

1. `database.rules.json` 실서버 게시(콘솔 또는 `firebase deploy --only database`) — 이 환경에는 Firebase CLI·로그인이 없어 미완.
2. 배포 후 첫 사진 발신으로 실기기 지연 로딩·확대 확인(대장님 또는 비서 계정 1회).
3. 기존 사진 36장·파일 6건 마이그레이션은 **승인 전 보류**(레거시 렌더로 정상 표시 중).

---

## 9. v158.8 후속 보강 — `office/files` 검증 강화·실서버 쓰기 테스트 (2026-12-04 21시 회의 요청)

### 규칙 변경 (`database.rules.json` → `office/files/$id/.validate`)

| 항목 | 이전 | 이후 |
|---|---|---|
| `data` 형식 | 비어있지 않은 문자열만 | `data:<mime>;base64,<Base64>` 전체 일치(RE2) |
| `data` 길이 | 상한 없음 | `<= 3,000,000`자 (2026-12-05 하향, 이전 14,000,000) |
| `mime` | 검사 없음 | 허용 목록(이미지·문서·텍스트·음성·영상 계열) — **생성 시 필수**, 기존 노드 갱신 시 생략 가능 |
| 기존 노드 | 무조건 통과(`: true`) | 같은 검사를 그대로 받되 `mime` 생략은 허용(레거시 호환) |

- 3,000,000자의 근거: 클라이언트 일반 파일 상한 1.5MB(`handleAttachFile`) → Base64 4/3 팽창 + `data:image/png;base64,` 헤더 = 최대 약 2,097,180자 → 여유를 둔 3,000,000자. 사진은 800px JPEG(0.68)로 더 작다.
- 상한을 플랫폼 한계 아래로 내린 이유: RTDB 단일 문자열 한계가 10MiB(10,485,760자)라 상한이 그보다 크면 초과분이 규칙 `401`이 아니라 플랫폼 `400 Invalid data`로 떨어진다(2026-12-05 회의 N-2). 아래 4번 실측이 그 증거다.
- 웹앱은 사진을 긴 변 800px·JPEG 0.68로 압축하고 일반 파일은 1.5MB까지만 받으므로 실제 payload는 2MB 안쪽이다.

### 실서버 쓰기·읽기·삭제 테스트 (2026-12-04 21:1x, 규칙 게시 전·현행 운영 규칙 기준)

계정: 밍사원(`staff4`) · 테스트 키는 모두 `office/files/-Ptest-p0fup-*`로 쓰고 **삭제 후 `office/files`가 `null`임을 재확인**했다.

| # | 테스트 | 페이로드 | 결과 |
|---|---|---|---|
| 1 | 규칙 상태 판별 | `{"data":"plain-string","mime":"image/png","by":"staff4","ts":…}` | **200 통과** → 실서버는 아직 v158.8 초안(존재 검사만)이고, 이번 보강분은 **미게시** |
| 2 | 실파일 형태 | 1.5MB 원본(PDF 가정) → data URL **2,097,180자** | 200 · 읽기 복원 SHA-256 **일치** · `mime`/`bytes`/`name` 보존 |
| 3 | 상한 직전 | 9,900,000자 data URL | 200 · 읽기 길이 9,900,000자 일치 |
| 4 | 10MiB 경계 | 10,485,700자 / 10,500,000자 | 앞 **통과** · 뒤 **400 거부** → 실효 상한은 RTDB 문자열 10MiB(10,485,760자) |
| 5 | 정리 | 테스트 키 5개 삭제 | 삭제 200 · `office/files` = `null` |

- 확인된 사실: 웹앱의 `MAX_FILE_BYTES = 10MB`(원본 기준)는 Base64 팽창으로 **13,981,039자**가 되어 RTDB 문자열 상한에 걸린다. 다만 일반 파일은 1.5MB, 사진은 800px JPEG로 먼저 줄이므로 실제 사용 경로에서는 문제되지 않는다. 상한 이름을 실제값(≈7.5MB 원본)으로 맞추는 것은 클라이언트 변경이므로 이번 범위에서 제외했다.
- 남은 확인(2026-12-05 종결): 보강 규칙의 실서버 게시는 같은 날 프로브(정상 200 / mime 누락·비허용 mime 401)로 확인했고, 상한 3,000,000자 반영 뒤 상한 직전 200 / 상한+1 401 경계 프로브까지 마쳤다(결과는 10절).

---

## 10. 상한 하향 14,000,000 → 3,000,000자 (2026-12-05 21시 회의 N-2)

### 바꾼 것

| 위치 | 이전 | 이후 |
|---|---|---|
| `database.rules.json` `office/files/$id` `.validate` | `data.length <= 14000000` | `data.length <= 3000000` |
| `tools/rules-check/rules_test.py` | 상한 경계 14,000,000 / 14,000,001 | 상한 경계 3,000,000 / 3,000,001 + 1.5MB 실첨부(2,097,180자) 통과 + 플랫폼 한계(10,485,760자) 차단 |
| `README.md`·`docs/p0c-payload-audit.md`·`tools/rules-check/README.md` | 14,000,000자·70건 | 3,000,000자·72건 |

앱 코드(`app.js`·`index.html`·`store.js`·`styles.css`)는 변경하지 않았다(신규 기능 동결 유지).

### 근거

- 클라이언트가 실제로 올리는 최대치는 일반 파일 1.5MB(≈2,097,180자), 사진 800px JPEG — 둘 다 3,000,000자 안쪽이다.
- 규칙 상한이 RTDB 문자열 한계(10MiB)보다 크면 초과분이 규칙 `401`에 닿지 못하고 플랫폼 `400 Invalid data`로 떨어져 9절 4번 실측처럼 경계 검증이 불가능했다. 상한을 10MiB 아래로 내려 상한+1이 규칙 `401`로 거부되게 한다.

### 검증

- `python3 tools/rules-check/rules_test.py` → **72건 중 실패 0건** (상한 경계 통과 / 상한+1 차단 / 1.5MB 실첨부 통과 / 플랫폼 한계 차단 포함)

### 실서버 게시·경계 프로브 — 2026-12-05 21:27 KST 확인

규칙 게시 담당(맹대리)이 Firebase Console에서 실서버에 게시하고 경계 프로브까지 수행했다.

| 확인 항목 | 결과 |
|---|---|
| 게시본 | 5,554자·72줄 · 정규화 SHA-256 `f6ea1898` — 저장소 `database.rules.json`(커밋 `2f09eab`)의 정규화 해시와 일치 |
| 상한 직전 | data URL `2,999,900자` PUT → **HTTP 200**, 즉시 DELETE 후 `office/files = null` 재확인 |
| 상한+1 | data URL `3,000,001자` PUT → **HTTP 401 `Permission denied`** 차단 |
| 기존 보안 경계 | `privateSales` 비인가 접근 차단 · 무인증 401 · 타 계정 사칭 401 유지 |
| 패치방 게시 기록 | `office/channels/updates/messages/-P859sePO_gcvVYNeM6H` |

- 상한+1이 플랫폼 `400 Invalid data`가 아니라 규칙 **401**로 떨어진 것으로, 규칙 상한이 실서버에서 10MiB 문자열 한계 아래에서 동작함을 확인했다.
- 프로브 데이터는 모두 삭제해 `office/files`가 비어 있는 상태(`null`)를 재확인했다.
