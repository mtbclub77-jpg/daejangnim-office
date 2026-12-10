import json, os, urllib.request, urllib.parse, collections
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
from rtdb_rules import eval_expr
RULES=json.load(open(ROOT / "database.rules.json"))["rules"]
V=RULES["office"]["channels"]["$channel"]["messages"]["$msg"][".validate"]
U={"daejangnim":"Dn2QuQ2arhceC2vmUWqYPNgAJRt1","maeng":"eyQJxnzg08Q9r9ZSvc9V2A9rT3I2","daeng":"T7yekCzoS0XdzPjhndgjvBzkoaq2","staff4":"jovek8v2lPZDaZMyTw6TFPlItRu2","staff5":"YWUWAAIRThgq6ugCH5mjEdFFohB2","staff6":"bBYe2l3oSGTheCHon1TP7F5UOu93","staff7":"4VsJ04QI9eMypvqqiYRKljORoKB3"}
BASE="https://daejangnim-office-default-rtdb.asia-southeast1.firebasedatabase.app"
tok=json.loads(Path(os.environ["RTDB_AUTH"]).read_text())["idToken"]
def get(p):
    u=f"{BASE}/{p}.json?auth={urllib.parse.quote(tok,safe='')}"
    with urllib.request.urlopen(urllib.request.Request(u,headers={"Accept-Encoding":"identity"}),timeout=60) as r:
        return json.loads(r.read(60_000_000).decode() or "null")
create_fail=collections.Counter(); update_fail=[]; total=0; refs=[]
for ch in ("command","sns","updates","meeting","lounge"):
    for k,m in (get(f"office/channels/{ch}/messages") or {}).items():
        if not isinstance(m,dict): continue
        total+=1
        for lst in ("photos","attachments"):
            arr=m.get(lst)
            if not isinstance(arr,list): continue
            for f in arr:
                if isinstance(f,dict) and f.get("id"): refs.append((ch,k,f["id"]))
        sid=m.get("senderId"); uid=U.get(sid)
        # create branch: 가정 = 각자 자기 계정으로 쓴다
        if uid:
            ok=eval_expr(V, m, None, uid)
            if ok is not True:
                reasons=[]
                if not isinstance(m.get("senderName"),str) or not m.get("senderName"): reasons.append("senderName")
                if not isinstance(m.get("ts"),(int,float)): reasons.append("ts")
                if not (m.get("text") or m.get("img") or m.get("imgs") or m.get("file")): reasons.append("body")
                create_fail[tuple(reasons) or ("other",)]+=1
        # update branch: ack PATCH 가능 여부
        if eval_expr(V, m, m, uid) is not True:
            update_fail.append((ch,k,sid))
print("총 메시지:",total)
print("생성 규칙 위반(자기 계정 가정):",sum(create_fail.values()),dict(create_fail))
print("수정(ack) 불가 메시지:",len(update_fail), update_fail[:5])

# 참조 무결성 — 메시지의 photos/attachments id가 office/files에 실제 있는지(키 목록만 읽음)
def get_shallow(p):
    u=f"{BASE}/{p}.json?shallow=true&auth={urllib.parse.quote(tok,safe='')}"
    with urllib.request.urlopen(urllib.request.Request(u,headers={"Accept-Encoding":"identity"}),timeout=60) as r:
        return json.loads(r.read().decode() or "null")
if refs:
    keys=set((get_shallow("office/files") or {}).keys())
    orphan=[r for r in refs if r[2] not in keys]
    print(f"사진·첨부 참조 {len(refs)}건 중 files에 본문 없음: {len(orphan)}건", orphan[:5])
else:
    print("사진·첨부 참조: 0건(검사 생략)")
