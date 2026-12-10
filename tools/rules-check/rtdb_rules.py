"""RTDB Rules expression evaluator (subset used by daejangnim-office database.rules.json).

지원: child/val/exists/isString/isNumber/hasChildren/matches/length(문자열 길이) · 비교/논리/삼항 · auth.uid
"""
import re

TOKEN_RE = re.compile(r"""
  \s*(?:
    (?P<str>'[^']*') |
    (?P<num>\d+(?:\.\d+)?) |
    (?P<re>/(?:\\.|[^/\\])*/) |
    (?P<op>===|!==|>=|<=|==|!=|&&|\|\||[<>!?:().,\[\]]) |
    (?P<ident>[A-Za-z_$][A-Za-z0-9_$]*)
  )""", re.X)


class Tok:
    __slots__ = ("kind", "val")
    def __init__(self, kind, val): self.kind, self.val = kind, val
    def __repr__(self): return f"{self.kind}:{self.val}"


def tokenize(s):
    out, i = [], 0
    while i < len(s):
        m = TOKEN_RE.match(s, i)
        if not m:
            raise ValueError(f"token error at {i}: {s[i:i+20]!r}")
        i = m.end()
        for k in ("str", "num", "re", "op", "ident"):
            if m.group(k) is not None:
                out.append(Tok(k, m.group(k)))
                break
    return out


class Node:
    """RTDB rules data node."""
    __slots__ = ("d",)
    def __init__(self, d): self.d = d
    def child(self, k):
        return Node(self.d.get(k) if isinstance(self.d, dict) else None)


def unwrap(v):
    return v.d if isinstance(v, Node) else v


class Parser:
    def __init__(self, toks, ctx):
        self.t, self.i, self.ctx = toks, 0, ctx

    def peek(self, v=None):
        if self.i >= len(self.t):
            return None
        tk = self.t[self.i]
        return tk if (v is None or tk.val == v) else None

    def eat(self, v=None):
        tk = self.t[self.i]; self.i += 1
        if v is not None and tk.val != v:
            raise ValueError(f"expected {v!r} got {tk.val!r}")
        return tk

    def parse(self):
        v = self.ternary()
        if self.i != len(self.t):
            raise ValueError(f"trailing {self.t[self.i]!r}")
        return unwrap(v)

    def ternary(self):
        cond = unwrap(self.orx())
        if self.peek("?"):
            self.eat("?")
            a = self.ternary()
            self.eat(":")
            b = self.ternary()
            return a if cond else b
        return cond

    def orx(self):
        v = unwrap(self.andx())
        while self.peek("||"):
            self.eat("||")
            r = unwrap(self.andx())
            v = bool(v) or bool(r)
        return v

    def andx(self):
        v = unwrap(self.unary())
        while self.peek("&&"):
            self.eat("&&")
            r = unwrap(self.unary())
            v = bool(v) and bool(r)
        return v

    def unary(self):
        if self.peek("!"):
            self.eat("!")
            return not bool(unwrap(self.unary()))
        return self.cmp()

    def cmp(self):
        a = unwrap(self.primary())
        if self.i < len(self.t) and self.t[self.i].val in ("===", "==", "!==", "!=", ">", "<", ">=", "<="):
            op = self.eat().val
            b = unwrap(self.primary())
            try:
                if op in ("===", "=="): return a == b
                if op in ("!==", "!="): return a != b
                if op == ">": return a > b
                if op == "<": return a < b
                if op == ">=": return a >= b
                return a <= b
            except TypeError:
                return False  # RTDB: 비교 오류 = 거부
        return a

    def primary(self):
        tk = self.t[self.i]
        if tk.val == "(":
            self.eat("(")
            v = self.ternary()
            self.eat(")")
            return v
        if tk.kind == "str":
            self.i += 1
            return tk.val[1:-1]
        if tk.kind == "num":
            self.i += 1
            return float(tk.val) if "." in tk.val else int(tk.val)
        if tk.kind == "ident":
            self.i += 1
            if tk.val == "true": return True
            if tk.val == "false": return False
            if tk.val == "null": return None
            obj = self.ctx.get(tk.val)
            while (self.i + 1 < len(self.t) and self.t[self.i].val == "."
                   and self.t[self.i + 1].kind == "ident"):
                self.eat(".")
                name = self.eat().val
                obj = self.apply(obj, name)
            return obj
        raise ValueError("unexpected " + repr(tk))

    def apply(self, obj, name):
        if isinstance(obj, dict):
            return obj.get(name)
        if obj is None:
            return None  # RTDB: null 접근은 오류 → 거부. 여기서는 None 전파(비교는 False로 귀결)
        is_node = isinstance(obj, Node)
        if name == "child":
            self.eat("("); arg = unwrap(self.primary()); self.eat(")")
            return obj.child(arg) if is_node else Node(None)
        if name == "hasChildren":
            self.eat("("); self.eat("[")
            keys = []
            while not self.peek("]"):
                keys.append(unwrap(self.primary()))
                if self.peek(","):
                    self.eat(",")
            self.eat("]"); self.eat(")")
            d = obj.d if is_node else None
            return isinstance(d, dict) and all(k in d for k in keys)
        if name == "matches":
            self.eat("("); rt = self.eat(); self.eat(")")
            val = obj.d if is_node else obj
            return isinstance(val, str) and re.search(rt.val[1:-1], val) is not None
        # zero-argument accessors
        if self.peek("("):
            self.eat("("); self.eat(")")
        val = obj.d if is_node else obj
        if name == "val": return Node(val)
        if name == "length": return len(val) if isinstance(val, str) else None
        if name == "exists": return val is not None
        if name == "isString": return isinstance(val, str)
        if name == "isNumber": return isinstance(val, (int, float)) and not isinstance(val, bool)
        raise ValueError("unknown method " + name)


def eval_expr(expr, new_data, old_data, uid=None, email=None, vars=None):
    if isinstance(expr, bool):
        return expr
    ctx = {
        "newData": Node(new_data),
        "data": Node(old_data),
        "auth": {"uid": uid, "token": {"email": email}} if uid else None,
        "root": Node(None),
    }
    # $channel·$msg·$mid 같은 경로 와일드카드 변수(문자열로 바인딩)
    if vars:
        ctx.update(vars)
    try:
        return Parser(tokenize(expr), ctx).parse()
    except (TypeError, ValueError):
        return False  # RTDB: 표현식 오류 = 거부
