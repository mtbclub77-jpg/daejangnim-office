"""database.rules.json 동작 검증 — 실제 룰 텍스트를 평가기에 물려 시나리오 전체를 돌린다.
한계: 조상 경로의 .validate(이 초안에는 없음)와 다중 경로 update는 재현하지 않는다.
"""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
from rtdb_rules import eval_expr

RULES = json.load(open(ROOT / "database.rules.json"))["rules"]

U = {
    "owner": "Dn2QuQ2arhceC2vmUWqYPNgAJRt1",
    "maeng": "eyQJxnzg08Q9r9ZSvc9V2A9rT3I2",
    "daeng": "T7yekCzoS0XdzPjhndgjvBzkoaq2",
    "ming": "jovek8v2lPZDaZMyTw6TFPlItRu2",
    "al": "YWUWAAIRThgq6ugCH5mjEdFFohB2",
    "jjo": "bBYe2l3oSGTheCHon1TP7F5UOu93",
    "deun": "4VsJ04QI9eMypvqqiYRKljORoKB3",
    "stranger": "AAAAAAAAAAAAAAAAAAAAAAAAAAAA",
}


def chain(path):
    """경로상 (룰노드, 매칭키) 목록과 $와일드카드 바인딩. $키는 임의 세그먼트와 매칭."""
    out = [(RULES, "")]
    cur = RULES
    vars_ = {}
    for seg in path.split("/"):
        if not isinstance(cur, dict):
            break
        key = seg if seg in cur else next((k for k in cur if k.startswith("$")), seg)
        cur = cur.get(key)
        if cur is None:
            break
        if key.startswith("$"):
            vars_[key] = seg
        out.append((cur, key))
    return out, vars_


def can_write(path, new_data, old_data, uid):
    nodes, vars_ = chain(path)
    for node, _ in nodes:
        if isinstance(node, dict) and ".write" in node:
            if eval_expr(node[".write"], new_data, old_data, uid, vars=vars_) is True:
                return True
    return False


def valid(path, new_data, old_data, uid):
    nodes, vars_ = chain(path)
    deepest = None
    for node, _ in nodes:
        if isinstance(node, dict) and ".validate" in node:
            deepest = node[".validate"]
    if deepest is None:
        return True
    return eval_expr(deepest, new_data, old_data, uid, vars=vars_) is True


def allowed(path, new_data, old_data, uid):
    if not can_write(path, new_data, old_data, uid):
        return False
    if new_data is None:
        return True
    return valid(path, new_data, old_data, uid)


M = "office/channels/command/messages/-Ptest"
F = "office/files/-Ptestfile"

# data 크기 상한 경계값 — 헤더 22자 + Base64 본문
# 상한 3,000,000자는 RTDB 단일 문자열 한계(10MiB = 10,485,760자)보다 낮게 잡아
# 초과분이 플랫폼 400이 아니라 규칙 401로 떨어지게 한다(2026-12-05 회의 N-2).
_HDR = "data:image/png;base64,"
FILE_MAX_OK = _HDR + "A" * (3000000 - len(_HDR))
FILE_MAX_OVER = _HDR + "A" * (3000001 - len(_HDR))
FILE_PLATFORM_MAX = _HDR + "A" * (10485760 - len(_HDR))
assert len(FILE_MAX_OK) == 3000000 and len(FILE_MAX_OVER) == 3000001
assert len(FILE_PLATFORM_MAX) == 10485760 and 3000000 < 10485760


def msg(**kw):
    base = {"senderId": "maeng", "senderName": "맹대리", "text": "안녕", "ts": 1796343000000}
    base.update(kw)
    return {k: v for k, v in base.items() if v is not None}


CASES = [
    ("대장님 정상 발신", M, msg(senderId="daejangnim", senderName="대장님"), None, "owner", True),
    ("대장님이 맹대리 사칭", M, msg(senderId="maeng"), None, "owner", False),
    ("맹대리 정상 발신", M, msg(), None, "maeng", True),
    ("맹대리 → 고문 대리 발신(onBehalfOf)", M, msg(senderId="gu", senderName="잼이사", onBehalfOf="maeng"), None, "maeng", True),
    ("맹대리가 밍사원 사칭", M, msg(senderId="staff4", senderName="밍사원"), None, "maeng", False),
    ("댕주임 정상 발신", M, msg(senderId="daeng", senderName="댕주임"), None, "daeng", True),
    ("댕주임이 맹대리 사칭", M, msg(senderId="maeng"), None, "daeng", False),
    ("밍사원 정상 발신", M, msg(senderId="staff4", senderName="밍사원"), None, "ming", True),
    ("밍사원 → 고문 대리 발신", M, msg(senderId="keugo", senderName="클고문"), None, "ming", True),
    ("알인턴(staff5) 정상 발신", M, msg(senderId="staff5", senderName="알인턴"), None, "al", True),
    ("알인턴 → 잼이사 대리 발신", M, msg(senderId="gu", senderName="잼이사"), None, "al", True),
    ("알인턴이 대장님 사칭", M, msg(senderId="daejangnim", senderName="대장님"), None, "al", False),
    ("알인턴이 맹대리 사칭", M, msg(senderId="maeng"), None, "al", False),
    # v159.2 — 쪼사원(staff6)ㆍ든주임(staff7) 계정
    ("쪼사원(staff6) 정상 발신", M, msg(senderId="staff6", senderName="쪼사원"), None, "jjo", True),
    ("쪼사원이 고문(jigo) 사칭", M, msg(senderId="jigo", senderName="지고문"), None, "jjo", False),
    ("쪼사원이 잼이사 사칭", M, msg(senderId="gu", senderName="잼이사"), None, "jjo", False),
    ("쪼사원이 클고문 사칭", M, msg(senderId="keugo", senderName="클고문"), None, "jjo", False),
    ("쪼사원이 든주임 사칭", M, msg(senderId="staff7", senderName="든주임"), None, "jjo", False),
    ("쪼사원이 맹대리 사칭", M, msg(senderId="maeng"), None, "jjo", False),
    ("쪼사원이 대장님 사칭", M, msg(senderId="daejangnim", senderName="대장님"), None, "jjo", False),
    ("든주임(staff7) 정상 발신", M, msg(senderId="staff7", senderName="든주임"), None, "deun", True),
    ("든주임이 잼이사 사칭", M, msg(senderId="gu", senderName="잼이사"), None, "deun", False),
    ("든주임이 지고문 사칭", M, msg(senderId="jigo", senderName="지고문"), None, "deun", False),
    ("든주임이 쪼사원 사칭", M, msg(senderId="staff6", senderName="쪼사원"), None, "deun", False),
    ("든주임이 밍사원 사칭", M, msg(senderId="staff4", senderName="밍사원"), None, "deun", False),
    ("쪼사원 글에 ack PATCH(든주임)", M, {**msg(senderId="staff6", senderName="쪼사원"), "ack": "완료"}, msg(senderId="staff6", senderName="쪼사원"), "deun", False),
    ("쪼사원 본인 글 ack PATCH", M, {**msg(senderId="staff6", senderName="쪼사원"), "ack": "완료"}, msg(senderId="staff6", senderName="쪼사원"), "jjo", True),
    ("쪼사원이 남의 글 삭제(대장님 글)", M, None, msg(senderId="daejangnim", senderName="대장님"), "jjo", False),
    ("든주임이 남의 글 수정(밍사원 글)", M, {**msg(senderId="staff4", senderName="밍사원"), "text": "변조"}, msg(senderId="staff4", senderName="밍사원"), "deun", False),
    ("밍사원이 쪼사원 사칭", M, msg(senderId="staff6", senderName="쪼사원"), None, "ming", False),
    ("기존 계정이 든주임 사칭(댕주임)", M, msg(senderId="staff7", senderName="든주임"), None, "daeng", False),
    ("외부(비허용) 계정 발신", M, msg(), None, "stranger", False),
    ("ts 누락", M, msg(ts=None), None, "maeng", False),
    ("senderName 누락", M, msg(senderName=None), None, "maeng", False),
    ("senderName 빈 문자열", M, msg(senderName=""), None, "maeng", False),
    ("사진만 있는 글", M, {"senderId": "maeng", "senderName": "맹대리", "img": "data:image/jpeg;base64,AAA", "ts": 1796343000000}, None, "maeng", True),
    ("본문 없는 글", M, {"senderId": "maeng", "senderName": "맹대리", "ts": 1796343000000}, None, "maeng", False),
    ("ts가 문자열", M, msg(ts="1796343000000"), None, "maeng", False),
    ("ack PATCH (대장님 글, 밍사원)", M, {**msg(senderId="daejangnim", senderName="대장님"), "ack": "완료"}, msg(senderId="daejangnim", senderName="대장님"), "ming", True),
    ("ack PATCH (레거시 글, senderName 없음)", M, {"senderId": "daeng", "text": "x", "ts": 1796000000000, "ack": "완료"}, {"senderId": "daeng", "text": "x", "ts": 1796000000000}, "ming", True),
    ("미상 글 복구(senderId 없던 글)", M, {"senderId": "maeng", "senderName": "맹대리", "text": "x", "ts": 1796342862606}, {"text": "x", "ts": 1796342862606}, "ming", True),
    ("남의 글 senderId 변조", M, {"senderId": "daeng", "senderName": "댕주임", "text": "x", "ts": 1796342862606}, {"senderId": "maeng", "senderName": "맹대리", "text": "x", "ts": 1796342862606}, "ming", False),
    ("글 삭제", M, None, msg(), "maeng", True),
    # P0 A 1단계 — 사진·첨부 본문 분리(office/files/{id}) 및 photos/attachments 참조
    ("사진 참조만 있는 글(photos)", M, {"senderId": "maeng", "senderName": "맹대리", "text": "", "ts": 1796343000000, "photos": [{"id": "-Pphoto1", "w": 800, "h": 600, "bytes": 118412, "mime": "image/jpeg"}]}, None, "maeng", True),
    ("사진 참조 글(text 없음)", M, {"senderId": "maeng", "senderName": "맹대리", "ts": 1796343000000, "photos": [{"id": "-Pphoto1"}]}, None, "maeng", True),
    ("첨부 참조만 있는 글(attachments)", M, {"senderId": "maeng", "senderName": "맹대리", "text": "", "ts": 1796343000000, "attachments": [{"id": "-Pfile1", "name": "마감자료.pdf", "bytes": 812344, "mime": "application/pdf"}]}, None, "maeng", True),
    ("사진 본문 저장(files)", F, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000, "mime": "image/jpeg", "bytes": 3}, None, "ming", True),
    ("사진 본문 data 누락", F, {"by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("사진 본문 data 빈 값", F, {"data": "", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("사진 본문 by 누락", F, {"data": "data:image/jpeg;base64,AAA", "ts": 1796343000000}, None, "ming", False),
    ("사진 본문 ts 문자열", F, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": "1796343000000"}, None, "ming", False),
    ("사진 본문 삭제", F, None, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000}, "ming", True),
    ("사진 본문 재기록(기존 노드 존재)", F, {"data": "data:image/jpeg;base64,BBB", "by": "staff4", "ts": 1796343000001}, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000}, "ming", True),
    ("외부 계정 사진 본문 저장", F, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000}, None, "stranger", False),
    # P0 후속 보강 — files data 크기 상한(3,000,000자)·data URL 형식·mime 허용 목록
    ("본문 저장(pdf 첨부)", F, {"data": "data:application/pdf;base64,JVBERi0xLjQK", "mime": "application/pdf", "by": "staff4", "ts": 1796343000000}, None, "ming", True),
    ("본문 저장(xlsx 첨부)", F, {"data": "data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEsDBBQ=", "mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "by": "staff4", "ts": 1796343000000}, None, "ming", True),
    ("본문 저장(한글 hwp 첨부)", F, {"data": "data:application/x-hwp;base64,SEND", "mime": "application/x-hwp", "by": "staff4", "ts": 1796343000000}, None, "ming", True),
    ("본문 저장(종류 미상 → octet-stream)", F, {"data": "data:application/octet-stream;base64,AAECAwQ=", "mime": "application/octet-stream", "by": "staff4", "ts": 1796343000000}, None, "ming", True),
    ("본문 저장(상한 경계 3,000,000자)", F, {"data": FILE_MAX_OK, "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", True),
    ("본문 저장(상한 초과 3,000,001자)", F, {"data": FILE_MAX_OVER, "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(실제 1.5MB 첨부 = 2,097,180자)", F, {"data": _HDR + "A" * (2097180 - len(_HDR)), "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", True),
    ("본문 저장(플랫폼 한계 10MiB=10,485,760자 → 규칙이 먼저 거부)", F, {"data": FILE_PLATFORM_MAX, "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(mime 비허용 text/html)", F, {"data": "data:text/html;base64,PGI+eDwvYj4=", "mime": "text/html", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(mime 비허용 application/javascript)", F, {"data": "data:application/javascript;base64,YWxlcnQoMSk=", "mime": "application/javascript", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(mime 비허용 application/x-msdownload)", F, {"data": "data:application/octet-stream;base64,TVqQ", "mime": "application/x-msdownload", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(신규인데 mime 누락)", F, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 갱신(기존 노드·mime 없는 레코드 유지)", F, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000}, {"data": "data:image/jpeg;base64,AAA", "by": "staff4", "ts": 1796343000000}, "ming", True),
    ("본문 저장(data가 data URL 형식 아님)", F, {"data": "javascript:alert(1)", "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(data 헤더 mime 비허용 text/html)", F, {"data": "data:text/html;base64,PGI+eDwvYj4=", "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(base64 아닌 data URL)", F, {"data": "data:image/png,plain", "mime": "image/png", "by": "staff4", "ts": 1796343000000}, None, "ming", False),
    ("본문 저장(by 빈 문자열)", F, {"data": "data:image/jpeg;base64,AAA", "mime": "image/jpeg", "by": "", "ts": 1796343000000}, None, "ming", False),
    ("작업 등록 정상", "office/tasks/-Ptest", {"title": "t", "assignee": "maeng", "status": "waiting", "ts": 1}, None, "maeng", True),
    ("작업 등록 status 오류", "office/tasks/-Ptest", {"title": "t", "assignee": "maeng", "status": "진행 중", "ts": 1}, None, "maeng", False),
    ("작업 상태 변경(기존)", "office/tasks/-Ptest", {"title": "t", "assignee": "maeng", "status": "done", "ts": 1}, {"title": "t", "assignee": "maeng", "status": "waiting", "ts": 1}, "ming", True),
    ("작업 등록 ts 없이(허용)", "office/tasks/-Ptest", {"title": "t", "assignee": "maeng", "status": "waiting"}, None, "maeng", True),
    ("작업 등록 title 없음", "office/tasks/-Ptest", {"assignee": "maeng", "status": "waiting"}, None, "maeng", False),
    ("자료함 등록", "office/library/-Ptest", {"title": "x", "url": "", "by": "daejangnim", "ts": 1}, None, "ming", True),
    ("자료함 등록(title 없음)", "office/library/-Ptest", {"url": "x", "by": "daejangnim", "ts": 1}, None, "ming", False),
    ("멤버 상태 변경", "office/members/maeng", {"status": "작업 중", "lastSeen": 1}, {"status": "대기 중"}, "ming", True),
    ("한도 상태 변경", "office/limits/maeng", {"state": "퇴근", "updatedAt": 1}, {"state": "출근"}, "ming", True),
    ("heartbeat", "office/heartbeat", {"ts": 1, "by": "staff4"}, None, "ming", True),
    ("heartbeat by 누락", "office/heartbeat", {"ts": 1}, None, "ming", False),
    ("claims 선점", "office/claims/-Ptest", {"owner": "staff4", "at": 1}, None, "ming", True),
    ("pushSubs 등록", "office/pushSubs/abc", {"endpoint": "https://x", "keys": {}, "updatedAt": 1}, None, "owner", True),
    ("pushSubs endpoint 누락", "office/pushSubs/abc", {"keys": {}}, None, "owner", False),
    ("briefing 갱신", "office/briefing", {"doneSummary": "a", "updatedAt": 1}, None, "ming", True),
    ("snsStats 갱신", "office/snsStats", {"instagram": {"followers": 5}, "updatedAt": 1}, None, "ming", True),
    ("privateSales 읽기(밍)", "privateSales/golfzon", None, {"k": 1}, "ming", False),
    ("privateSales 쓰기(맹)", "privateSales/golfzon", {"k": 1}, None, "maeng", True),
    ("privateSales 쓰기(밍)", "privateSales/golfzon", {"k": 1}, None, "ming", False),
    ("privateSales 읽기(쪼사원)", "privateSales/golfzon", None, {"k": 1}, "jjo", False),
    ("privateSales 쓰기(쪼사원)", "privateSales/golfzon", {"k": 1}, None, "jjo", False),
    ("privateSales 읽기(든주임)", "privateSales/golfzon", None, {"k": 1}, "deun", False),
    ("privateSales 쓰기(든주임)", "privateSales/golfzon", {"k": 1}, None, "deun", False),
    # v159.2 — U-14 2차: 노드별 쓰기 권한 분리(신규 2명만 세분화, 기존 5명 루트 쓰기 유지)
    # ① office 루트 .write 제거 확인 — 루트 하위 임의 경로
    ("office 루트 임의 경로 쓰기 차단(쪼사원)", "office/unknown/x", {"k": 1}, None, "jjo", False),
    ("office 루트 임의 경로 쓰기 차단(든주임)", "office/unknown/x", {"k": 1}, None, "deun", False),
    # ② members — 본인 상태만
    ("본인 상태 변경(쪼사원)", "office/members/staff6", {"status": "작업 중", "lastSeen": 1}, {"status": "대기 중"}, "jjo", True),
    ("본인 상태 변경(든주임)", "office/members/staff7", {"status": "작업 중", "lastSeen": 1}, {"status": "대기 중"}, "deun", True),
    ("타인 상태 변경 차단(쪼사원→맹대리)", "office/members/maeng", {"status": "작업 중"}, {"status": "대기 중"}, "jjo", False),
    ("타인 상태 변경 차단(든주임→쪼사원)", "office/members/staff6", {"status": "작업 중"}, {"status": "대기 중"}, "deun", False),
    ("대장님 상태 변경 차단(쪼사원)", "office/members/daejangnim", {"status": "재실"}, {"status": "재실"}, "jjo", False),
    ("기존 계정 상태 변경 유지(맹대리→밍사원)", "office/members/staff4", {"status": "작업 중"}, {"status": "대기 중"}, "maeng", True),
    # ③ limits — 본인 한도만
    ("본인 한도 변경(쪼사원)", "office/limits/staff6", {"state": "퇴근", "updatedAt": 1}, {"state": "출근"}, "jjo", True),
    ("본인 한도 변경(든주임)", "office/limits/staff7", {"state": "출근", "updatedAt": 1}, {"state": "퇴근"}, "deun", True),
    ("타인 한도 변경 차단(쪼사원→든주임)", "office/limits/staff7", {"state": "퇴근"}, {"state": "출근"}, "jjo", False),
    ("타인 한도 변경 차단(든주임→맹대리)", "office/limits/maeng", {"state": "퇴근"}, {"state": "출근"}, "deun", False),
    # ④ briefing·snsStats·pushSubs·heartbeat — 신규 2명 쓰기 차단
    ("snsStats 쓰기 차단(쪼사원)", "office/snsStats", {"instagram": {"followers": 5}, "updatedAt": 1}, {"instagram": {"followers": 4}}, "jjo", False),
    ("snsStats 쓰기 차단(든주임)", "office/snsStats", {"instagram": {"followers": 5}, "updatedAt": 1}, {"instagram": {"followers": 4}}, "deun", False),
    ("briefing 쓰기 차단(쪼사원)", "office/briefing", {"doneSummary": "a", "updatedAt": 1}, {"doneSummary": "b", "updatedAt": 0}, "jjo", False),
    ("heartbeat 쓰기 차단(든주임)", "office/heartbeat", {"ts": 1, "by": "staff7"}, {"ts": 0, "by": "staff4"}, "deun", False),
    ("pushSubs 등록 차단(쪼사원)", "office/pushSubs/abc", {"endpoint": "https://x", "updatedAt": 1}, None, "jjo", False),
    ("snsStats 쓰기 유지(밍사원)", "office/snsStats", {"instagram": {"followers": 5}, "updatedAt": 2}, {"instagram": {"followers": 4}, "updatedAt": 1}, "ming", True),
    # ⑤ tasks — 신규 생성 또는 본인 소유만
    ("작업 신규 등록(쪼사원)", "office/tasks/-Pnew6", {"title": "t", "status": "doing", "owner": "staff6", "ts": 1}, None, "jjo", True),
    ("본인 작업 상태 변경(쪼사원)", "office/tasks/-Pnew6", {"title": "t", "status": "done", "owner": "staff6", "ts": 1}, {"title": "t", "status": "doing", "owner": "staff6", "ts": 1}, "jjo", True),
    ("타인 작업 수정 차단(쪼사원→맹대리 작업)", "office/tasks/-Pmaeng", {"title": "t", "status": "done", "owner": "maeng", "ts": 1}, {"title": "t", "status": "doing", "owner": "maeng", "ts": 1}, "jjo", False),
    ("타인 작업 수정 차단(든주임→쪼사원 작업)", "office/tasks/-Pnew6", {"title": "t", "status": "done", "owner": "staff6", "ts": 1}, {"title": "t", "status": "doing", "owner": "staff6", "ts": 1}, "deun", False),
    ("본인 작업 삭제(든주임)", "office/tasks/-Pnew7", None, {"title": "t", "status": "done", "owner": "staff7", "ts": 1}, "deun", True),
    # ⑥ claims — 신규 선점 또는 본인 클레임만
    ("클레임 신규 선점(쪼사원)", "office/claims/-Pm6", {"owner": "staff6", "at": 1}, None, "jjo", True),
    ("본인 클레임 갱신(쪼사원)", "office/claims/-Pm6", {"owner": "staff6", "at": 2}, {"owner": "staff6", "at": 1}, "jjo", True),
    ("남의 클레임 덮어쓰기 차단(든주임→쪼사원 클레임)", "office/claims/-Pm6", {"owner": "staff7", "at": 2}, {"owner": "staff6", "at": 1}, "deun", False),
    ("남의 클레임 삭제 차단(쪼사원→든주임 클레임)", "office/claims/-Pm7", None, {"owner": "staff7", "at": 1}, "jjo", False),
    # ⑦ files·library·memos — 신규 생성만(덮어쓰기·삭제 차단)
    ("사진 본문 저장(쪼사원)", F, {"data": "data:image/jpeg;base64,AAA", "mime": "image/jpeg", "by": "staff6", "ts": 1796343000000}, None, "jjo", True),
    ("기존 본문 덮어쓰기 차단(쪼사원)", F, {"data": "data:image/jpeg;base64,BBB", "mime": "image/jpeg", "by": "staff6", "ts": 1796343000001}, {"data": "data:image/jpeg;base64,AAA", "mime": "image/jpeg", "by": "staff6", "ts": 1796343000000}, "jjo", False),
    ("기존 본문 삭제 차단(든주임)", F, None, {"data": "data:image/jpeg;base64,AAA", "mime": "image/jpeg", "by": "staff7", "ts": 1796343000000}, "deun", False),
    ("자료함 등록(쪼사원)", "office/library/-Plib6", {"title": "x", "url": ""}, None, "jjo", True),
    ("자료함 덮어쓰기 차단(든주임)", "office/library/-Plib0", {"title": "y"}, {"title": "x"}, "deun", False),
    ("메모 등록(든주임)", "office/memos/-Pmemo7", {"text": "x", "by": "staff7", "ts": 1}, None, "deun", True),
    ("메모 덮어쓰기 차단(쪼사원)", "office/memos/-Pmemo0", {"text": "y", "by": "staff6", "ts": 2}, {"text": "x", "by": "staff4", "ts": 1}, "jjo", False),
]

fails = 0
for desc, path, new_data, old_data, uid_key, expect in CASES:
    uid = U[uid_key]
    if path.startswith("privateSales"):
        node = RULES["privateSales"]
        expr = node[".read"] if new_data is None else node[".write"]
        got = eval_expr(expr, new_data, old_data, uid) is True
    else:
        got = allowed(path, new_data, old_data, uid)
    ok = got == expect
    fails += 0 if ok else 1
    print(("PASS " if ok else "FAIL ") + desc + f"  (기대 {expect}, 실제 {got})")

print(f"\n총 {len(CASES)}건 중 실패 {fails}건")
