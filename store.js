/* =========================================================
   store.js — 데이터 계층
   - Firebase Realtime Database 실시간 동기화
   - 연결이 안 되면 자동으로 기기 저장(localStorage) 모드로 동작
   두 모드는 완전히 같은 인터페이스를 씁니다.
   ========================================================= */

const FB_APP = 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
const FB_DB = 'https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js';
const FB_AUTH = 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
const ROOT = 'office';
const LS_KEY = 'daejangnim-office-v1';

/* ---------------- 멤버 설정 (여기에 한 줄 추가하면 사원이 늘어나고, active:false면 빈자리) ----------------
   정렬 순서 고정(v153): 대표 → 비서진 6명(맹대리·댕주임·밍사원·알인턴·쪼사원·든주임) → 임원 3명(잼이사·지고문·클고문).
   상단 멤버 상태 바·미니 리스트·조직도가 모두 이 순서를 그대로 따릅니다. */
export const MEMBERS = [
  { id:'daejangnim', name:'김현준', label:'대장님', emoji:'👑', role:'지휘실 · 총괄 의사결정', chief:true, active:true, accent:'gold',
    area:'최종 의사결정 · 방향 지시 · 결재', defaultRoom:'command', defaultStatus:'재실' },
  { id:'maeng', name:'맹대리', label:'맹대리', emoji:'💼', role:'총괄 · 조정', active:true, accent:'blue',
    area:'블로그 소통 4회(10:30/13:30/16:30/20:30) 백업 · 네이버페이 · 회사 매출 · 임원 회의(21:00) · 최종 검수', defaultRoom:'work', defaultStatus:'대기 중' },
  { id:'daeng', name:'댕주임', label:'댕주임', emoji:'🐕', role:'블로그 · 유튜브', active:true, accent:'warm',
    area:'10:00 블로그 발행 · 11:00 클레이 유튜브 · 15:00 장비/이슈 롱폼(쿠파스 고정댓글 적용) · 18:00 신입 캐디 유튜브 · 19:00 완결 화 롱폼 유튜브 업로드(제작 알인턴)', defaultRoom:'work', defaultStatus:'대기 중' },
  { id:'staff4', name:'밍사원', label:'밍사원', emoji:'🌿', role:'인스타 · 스레드 · 웹앱 · 쿠파스', active:true, accent:'mint',
    area:'11:00/18:00 인스타 릴스 업로드 · 11:30 스레드 6컷 업로드 · 성장 루틴(13:30/21:40) · 쿠파스 링크 발급/인스타 프로필 · 웹앱/대시보드(09:00/21:00)', defaultRoom:'work', defaultStatus:'대기 중' },
  /* 비서진 4번째 자리 — v156.9 알인턴 정식 합류(활성화). active:false로 되돌리면 빈자리(충원 예정)로 그려진다 */
  /* v158 — 대장님 지시로 테두리·아바타를 빨간색(#ef4444)으로 복원. accent:'red' */
  { id:'staff5', name:'알인턴', label:'알인턴', emoji:'🌱', role:'조사 · 제작 · 틱톡 · 노션연동', active:true, accent:'red',
    area:'매일 11:00/22:00 노션 업무 연동(작업보드 정리 포함) · 22:00 노션 비서실 일지 마감 · 오전 클레이(풍자 믹스)/스레드 6컷 제작 · 「신입 캐디」 3~5화 세로 릴스 및 완결 화 단독 롱폼 제작 · 11:00/18:00 틱톡 업로드 · 21:00 임원·업데이트 회의 정리·보고 · 매주 목(12/10~) 차주 3종 편성 · 인수 뉴스 3회', defaultRoom:'work', defaultStatus:'대기 중' },
  /* v159.2 — 외부 AI 비서(뮤즈) 2인 합류 확정(2026-12-10). 세부 분장은 미정이라 role은 '외부 AI 비서 (뮤즈)'로 두고,
     자리·필터·조직도에 먼저 세운다. Firebase UID 2개가 도착하면 database.rules.json에 권한을 추가한다.
     accent는 핑크·로즈 금지 — staff6 orange(#f97316), staff7 violet(#8b5cf6, 핑크가 아닌 보라) */
  { id:'staff6', name:'쪼사원', label:'쪼사원', emoji:'🐣', role:'외부 AI 비서 (뮤즈)', active:true, accent:'orange',
    area:'뮤즈(Muse) 외부 AI 비서 · 분장 미정 · 대장님 지시 대기', defaultRoom:'work', defaultStatus:'대기 중' },
  { id:'staff7', name:'든주임', label:'든주임', emoji:'🧩', role:'외부 AI 비서 (뮤즈)', active:true, accent:'violet',
    area:'뮤즈(Muse) 외부 AI 비서 · 분장 미정 · 대장님 지시 대기', defaultRoom:'work', defaultStatus:'대기 중' },
  { id:'gu', name:'잼이사', label:'잼이사', emoji:'💎', role:'임원실 · 자료조사·요약', active:true, advisor:true, accent:'indigo',
    badge:'임원', area:'Gemini — 구글 검색 기반 1차 자료조사·요약 · Google Tasks 보조 · 알인턴 대리 발신·수령', defaultRoom:'meeting', defaultStatus:'자문 대기' },
  { id:'jigo', name:'지고문', label:'지고문', emoji:'🧠', role:'임원실 · 기획·구조 설계', active:true, advisor:true, accent:'mint',
    badge:'자문 고문', area:'ChatGPT — 기획·구조 설계 자문 및 1차 교차검증 · 알인턴 대리 발신·수령', defaultRoom:'meeting', defaultStatus:'자문 대기' },
  { id:'keugo', name:'클고문', label:'클고문', emoji:'🦉', role:'임원실 · 보안·리스크 검증', active:true, advisor:true, accent:'amber',
    badge:'자문 고문', area:'Claude — 보안·리스크·논리·프롬프트 검증 · 알인턴 대리 발신·수령', defaultRoom:'meeting', defaultStatus:'자문 대기' },
];

export const CHANNELS = {
  command: { label:'💬 통합 회의실', short:'통합 회의실', icon:'💬', desc:'대장님 지시 · 전체 보고 통합 채널' },
  sns:     { label:'💰 부수입·SNS방', short:'부수입·SNS방', icon:'💰', desc:'블로그 · 스레드 · 유튜브 · 인스타 및 부수입 자동화 전용 보고·지시방' },
  updates: { label:'🛠️ 패치방', short:'패치방', icon:'🛠️', desc:'맹대리 · 밍사원 · 임원단 비서실 패치 및 배포 안내' },
};

export const ROOMS = {
  command: { icon:'🎯', name:'대표실' },
  meeting: { icon:'🏛️', name:'임원실' },
  work:    { icon:'💼', name:'사무실' },
  lounge:  { icon:'🛏️', name:'당직실' },
};

export const STATUSES = ['대기 중', '작업 중', '한도 소진'];
export const ADVISOR_STATUSES = ['자문 대기', '작업 중', '한도 소진'];
export const TASK_STATUS = { doing:'진행 중', waiting:'대기', done:'완료' };

export const memberById = id => MEMBERS.find(m => m.id === id) || { id, name:id, emoji:'🙂', label:id, active:true };

/* 상태 바 정렬 보증 — 혹시 MEMBERS 순서가 흔들려도 비서진이 임원보다 앞에 오도록 한 번 더 고정 */
export const MEMBER_RANK = ['maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7', 'gu', 'jigo', 'keugo'];
export const sortByRank = list => [...list].sort((a, b) => {
  const ia = MEMBER_RANK.indexOf(a.id);
  const ib = MEMBER_RANK.indexOf(b.id);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
});

/* ---------------- 초기 시드 ---------------- */
export function seedData() {
  const now = Date.now();
  const min = m => now - m * 60000;
  const mk = (senderId, text, ts) => ({ senderId, text, ts, id: 'seed-' + ts + '-' + senderId });
  return {
    meta: { createdAt: now, seeded: true, version: 1 },
    members: {
      daejangnim:{ status:'재실',      room:'command' },
      maeng:     { status:'대기 중',    room:'work' },
      daeng:     { status:'대기 중',    room:'work' },
      gu:        { status:'자문 대기',  room:'meeting' },
      jigo:      { status:'자문 대기',  room:'meeting' },
      keugo:     { status:'자문 대기',  room:'meeting' },
      staff4:    { status:'대기 중',    room:'work' },
      staff5:    { status:'대기 중',    room:'work' },
      staff6:    { status:'대기 중',    room:'work' },
      staff7:    { status:'대기 중',    room:'work' },
    },
    channels: {
      command: { messages: {
        'seed-a1': mk('maeng', '대장님, 비서실 문 열었습니다.\n오피스 맵 · 회의실 · 작업실 · 메모 전부 실시간으로 연결해 뒀어요. 폰이나 PC 어디서 보셔도 바로 같이 바뀝니다.', min(95)),
        'seed-a2': mk('daeng', '저도 대기 중입니다! 블로그 초안과 뉴스 리서치는 제가 맡을게요. 지시만 주세요 🐕', min(88)),
        'seed-a3': mk('daejangnim', '좋아. 오늘은 12월 마감자료 준비부터 시작하자.', min(80)),
        'seed-a4': mk('maeng', '네, 대장님. 마감자료 초안 제가 잡고 작업실에 올려 두겠습니다. 시작하면 바로 보고드릴게요.', min(76)),
      } },
      meeting: { messages: {
        'seed-b1': mk('maeng', '공지 — 이번 주 금요일 15시 주간회의 자료는 제가 취합합니다. 각 담당은 목요일 18시까지 공유해 주세요.', min(240)),
      } },
      lounge: { messages: {
        'seed-c1': mk('daeng', '잠깐 커피 한 잔 하고 올게요 ☕', min(300)),
      } },
    },
    tasks: {
      'seed-t1': { title:'12월 마감자료 초안 정리', assignee:'maeng', status:'doing',   ts: min(90) },
      'seed-t2': { title:'블로그 주간 초안 3편 작성', assignee:'daeng', status:'waiting', ts: min(120) },
      'seed-t3': { title:'주간회의 자료 취합',        assignee:'maeng', status:'waiting', ts: min(200) },
      'seed-t4': { title:'비서실 웹페이지 오픈',      assignee:'all',   status:'done',    ts: min(30) },
    },
    memos: {
      'seed-n1': { text:'작업 지시를 받으면 시작 전에 "실행하겠습니다" 먼저 보고하기', done:false, by:'maeng', ts:min(400) },
      'seed-n2': { text:'금요일 15시 주간회의 — 자료는 목요일까지 취합', done:false, by:'maeng', ts:min(300) },
      'seed-n3': { text:'비서실 웹페이지 배포 완료 (11/27)', done:true, by:'maeng', ts:min(60) },
    },
    limits: {
      maeng: { used:42, limit:100, memo:'일정·문서 위주, 조사는 댕주임에게 분배', updatedAt: min(70) },
      daeng: { used:18, limit:100, memo:'블로그·뉴스 리서치 담당', updatedAt: min(70) },
    },
  };
}

/* =========================================================
   Firebase 백엔드
   ========================================================= */
class FirebaseStore {
  constructor(mod, db) { this.mod = mod; this.db = db; this.mode = 'firebase'; }
  _ref(p) { return this.mod.ref(this.db, p ? ROOT + '/' + p : ROOT); }

  watch(path, cb, onErr, opts) {
    const base = this._ref(path);
    const target = (opts && opts.limit && this.mod.query && this.mod.limitToLast)
      ? this.mod.query(base, this.mod.limitToLast(opts.limit))
      : base;
    return this.mod.onValue(target,
      snap => cb(snap.val()),
      err => { console.warn('[fb]', path, err); onErr && onErr(err); });
  }
  watchRoot(absPath, cb, onErr) {
    return this.mod.onValue(this.mod.ref(this.db, absPath),
      snap => cb(snap.val()),
      err => { console.warn('[fb-root]', absPath, err); onErr && onErr(err); });
  }
  async get(path) {
    const snap = await this.mod.get(this._ref(path));
    return snap.val();
  }
  async set(path, val) { await this.mod.set(this._ref(path), val); }
  async update(path, patch) { await this.mod.update(this._ref(path), patch); }
  async push(path, val) {
    const r = await this.mod.push(this._ref(path), val);
    return r.key;
  }
  async remove(path) { await this.mod.remove(this._ref(path)); }
  watchConnection(cb) {
    return this.mod.onValue(this.mod.ref(this.db, '.info/connected'), s => cb(!!s.val()));
  }
}

/* =========================================================
   기기 저장 백엔드 (Firebase 불가 시)
   ========================================================= */
class LocalStore {
  constructor() {
    this.mode = 'local';
    this.watchers = new Set();
    this.state = this._load();
    this.bc = ('BroadcastChannel' in window) ? new BroadcastChannel('daejangnim-office') : null;
    if (this.bc) this.bc.onmessage = () => { this.state = this._load(); this._emit(); };
    window.addEventListener('storage', e => {
      if (e.key === LS_KEY) { this.state = this._load(); this._emit(); }
    });
  }
  _load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.members) return parsed;
      }
    } catch (e) { console.warn('[local] load failed', e); }
    const s = seedData();
    try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (e) {}
    return s;
  }
  _save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(this.state)); } catch (e) { console.warn(e); }
    this._emit();
    if (this.bc) this.bc.postMessage({ t:'sync' });
  }
  _emit() {
    this.watchers.forEach(w => { try { w.cb(w.get()); } catch (e) { console.warn(e); } });
  }
  _parts(path) { return path.split('/').filter(Boolean); }
  _read(path) {
    let cur = this.state;
    for (const p of this._parts(path)) { if (cur == null) return null; cur = cur[p]; }
    return cur === undefined ? null : cur;
  }
  _write(path, val) {
    const parts = this._parts(path);
    if (!parts.length) { this.state = val; return; }
    let cur = this.state;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
      cur = cur[k];
    }
    const last = parts[parts.length - 1];
    if (val === null) delete cur[last]; else cur[last] = val;
  }

  watch(path, cb, onErr, opts) {
    const limit = opts && opts.limit ? opts.limit : 0;
    const read = () => {
      const v = this._read(path);
      if (!limit || !v || typeof v !== 'object') return v;
      const keys = Object.keys(v).sort();
      const keep = keys.slice(Math.max(0, keys.length - limit));
      const out = {};
      keep.forEach(k => { out[k] = v[k]; });
      return out;
    };
    const w = { cb, get: read };
    this.watchers.add(w);
    queueMicrotask(() => cb(read()));
    return () => this.watchers.delete(w);
  }
  watchRoot(absPath, cb) {
    queueMicrotask(() => cb(null));
    return () => {};
  }
  async get(path) { return this._read(path); }
  async set(path, val) { this._write(path, val); this._save(); }
  async update(path, patch) {
    const cur = this._read(path) || {};
    const next = Object.assign({}, cur, patch);
    Object.keys(patch).forEach(k => { if (patch[k] === null) delete next[k]; });
    this._write(path, next); this._save();
  }
  async push(path, val) {
    const key = 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this._write(path + '/' + key, val); this._save();
    return key;
  }
  async remove(path) { this._write(path, null); this._save(); }
  watchConnection(cb) { cb(false); return () => {}; }
}

/* =========================================================
   생성 + 시드 보장
   ========================================================= */
export async function initAuth(config) {
  if (!config || !config.apiKey) return null;
  const [appMod, authMod] = await Promise.all([import(FB_APP), import(FB_AUTH)]);
  const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(config);
  const auth = authMod.getAuth(app);
  try {
    await authMod.setPersistence(auth, authMod.browserLocalPersistence);
  } catch (e) {
    console.warn('[auth] setPersistence failed', e);
  }
  return {
    auth,
    waitForUser: () => new Promise(resolve => {
      const unsub = authMod.onAuthStateChanged(auth, user => {
        unsub();
        resolve(user || null);
      }, () => { unsub(); resolve(null); });
    }),
    signIn: (email, password) => authMod.signInWithEmailAndPassword(auth, email, password),
    signOut: () => authMod.signOut(auth),
    getCurrentUser: () => auth.currentUser,
  };
}

export async function createStore(config) {
  let store = null;
  if (config && config.databaseURL) {
    try {
      const [appMod, dbMod] = await Promise.all([import(FB_APP), import(FB_DB)]);
      const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(config);
      const db = dbMod.getDatabase(app);
      const probe = new FirebaseStore(dbMod, db);
      const ok = await Promise.race([
        probe.get('meta').then(v => true).catch(() => false),
        new Promise(res => setTimeout(() => res(false), 7000)),
      ]);
      if (ok) store = probe;
      else console.warn('[store] firebase 응답 없음 → 기기 저장 모드');
    } catch (e) {
      console.warn('[store] firebase 초기화 실패 → 기기 저장 모드', e);
    }
  }
  if (!store) store = new LocalStore();
  try { await ensureSeed(store); } catch (e) { console.warn('[store] seed check failed', e); }
  try { await migrateLegacyMembers(store); } catch (e) { console.warn('[store] member migration failed', e); }
  return store;
}

/* 사원3·사원4(빈자리) 데이터를 지사원·클사원으로 옮깁니다 (한 번만, 채팅·작업·메모는 그대로) */
const LEGACY_IDS = { jisa: 'jigo', keul: 'keugo' };
async function migrateLegacyMembers(store) {
  if (store.mode === 'local') return;
  const meta = await store.get('meta');
  if (meta && meta.legacyMigratedV24) return;
  const [members, tasks, memos, limits] = await Promise.all([
    store.get('members'), store.get('tasks'), store.get('memos'), store.get('limits'),
  ]);
  const patch = {};
  let touched = false;

  Object.entries(LEGACY_IDS).forEach(([oldId, newId]) => {
    const oldV = (members || {})[oldId];
    if (!oldV) return;
    touched = true;
    if (!(members || {})[newId]) {
      const keep = oldV.status && oldV.status !== '충원 예정' ? oldV.status : '자문 대기';
      patch['members/' + newId] = { status: keep, room: 'meeting' };
      if (typeof oldV.lastSeen === 'number') patch['members/' + newId].lastSeen = oldV.lastSeen;
    }
    patch['members/' + oldId] = null;
  });

  if (touched) {
    Object.entries(tasks || {}).forEach(([id, t]) => {
      if (t && LEGACY_IDS[t.assignee]) patch['tasks/' + id + '/assignee'] = LEGACY_IDS[t.assignee];
    });
    Object.entries(memos || {}).forEach(([id, m]) => {
      if (m && LEGACY_IDS[m.by]) patch['memos/' + id + '/by'] = LEGACY_IDS[m.by];
    });
    Object.entries(LEGACY_IDS).forEach(([oldId, newId]) => {
      if (limits && limits[oldId] && !limits[newId]) {
        patch['limits/' + newId] = limits[oldId];
        patch['limits/' + oldId] = null;
      }
    });
  }
  patch['meta/legacyMigratedV24'] = true;
  await store.update('', patch);
}

/* 처음 한 번만 기본 데이터를 채웁니다 (이미 데이터가 있으면 건드리지 않음) */
async function ensureSeed(store) {
  if (store.mode === 'local') return;             // LocalStore는 자체 시드 보유
  const meta = await store.get('meta');
  if (meta && meta.seeded) return;
  const seed = seedData();
  const messages = seed.channels;
  const build = (obj, prefix) => {
    const out = {};
    Object.entries(obj).forEach(([k, v]) => { out[prefix + k] = v; });
    return out;
  };
  const flat = {};
  Object.assign(flat, build(seed.members, 'members/'));
  Object.assign(flat, build(seed.tasks, 'tasks/'));
  Object.assign(flat, build(seed.memos, 'memos/'));
  Object.assign(flat, build(seed.limits, 'limits/'));
  Object.assign(flat, build(messages.command.messages, 'channels/command/messages/'));
  Object.assign(flat, build(messages.meeting.messages, 'channels/meeting/messages/'));
  Object.assign(flat, build(messages.lounge.messages, 'channels/lounge/messages/'));
  flat['meta'] = seed.meta;
  await store.update('', flat);
}
