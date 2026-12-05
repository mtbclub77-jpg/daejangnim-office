# 규칙 검증 도구

`database.rules.json`을 **배포 전에** 실제 룰 문자열 그대로 평가해 보는 도구다. Firebase 에뮬레이터(자바·노드) 없이 파이썬만으로 돈다.

```bash
# 1) 시나리오 72건 (계정별 발신·사칭·필수 필드·ack·office/files 상한(3,000,000자)·mime·privateSales)
python3 tools/rules-check/rules_test.py

# 2) 실데이터 회귀 — 지금 RTDB의 모든 메시지가 수정(ack)·생성 검증을 통과하는지
RTDB_AUTH=/path/to/auth.json python3 tools/rules-check/real_regress.py
```

- `rtdb_rules.py` — RTDB Rules 표현식 평가기(이 저장소 규칙이 쓰는 문법만 지원: `child/val/exists/isString/isNumber/hasChildren/matches/length`, `===`, `&&`, `||`, `!`, 삼항, `auth.uid`). 문자열 길이는 RTDB와 같이 **`val().length`(괄호 없는 속성)** 로 쓴다.
- `rules_test.py` — 시나리오 표. 기대값과 다르면 `FAIL`로 출력한다.
- `real_regress.py` — `RTDB_AUTH`(idToken·refreshToken이 든 auth.json)로 RTDB를 읽어 전 메시지를 검사한다. 읽기 전용이며 아무것도 쓰지 않는다.

한계: 조상 경로의 `.validate`, 다중 경로 update, `ServerValue.TIMESTAMP` 해석은 재현하지 않는다. 에뮬레이터 검증을 대체하는 것이 아니라 **배포 전 실수(오타·괄호·명의 목록)를 잡는 용도**다.
