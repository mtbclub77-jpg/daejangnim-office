/* =========================================================
   app.js — 대장님 비서실 화면 로직
   ========================================================= */
import { createStore, initAuth, MEMBERS, CHANNELS, ROOMS, STATUSES, ADVISOR_STATUSES, TASK_STATUS, memberById, sortByRank } from './store.js?v159.2';
import { FIREBASE_CONFIG } from './firebase-config.js?v77';
import { PC_COORDS, renderPcRoster, renderPcSched } from './pc-layout.js?v159.2';
import { renderSnsDashboard } from './sns-dashboard.js?v159.2';
import { renderSalesDashboard } from './sales-dashboard.js?v145';

const OWNER_UID = 'Dn2QuQ2arhceC2vmUWqYPNgAJRt1';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

const ASSISTANTS = sortByRank(MEMBERS.filter(m => !m.chief && m.active));
const ADVISORS = ASSISTANTS.filter(m => m.advisor);
const SEATS = MEMBERS.filter(m => !m.active);
const MSG_LIMIT = 50;   // 채널당 한 번에 받는 최근 메시지 수

let store = null;
const state = {
  view: 'map',
  motion: 'on',
  notify: localStorage.getItem('office.notify') === 'on',
  channel: 'command',
  taskCat: 'all',
  schedFilter: 'all',
  sender: 'daejangnim',
  members: {},
  tasks: {},
  library: {},
  snsStats: {},
  limits: {},
  schedules: {},
  messages: { command: [], meeting: [], lounge: [] },
  loadedChannels: new Set(),
  seen: { command: 0, meeting: 0, lounge: 0 },
  unread: { command: 0, meeting: 0, lounge: 0 },
  activeRoom: null,
  ipadPanel: 'tasks',
  storeMode: 'connect',
  connected: null,
  loaded: false,
};

/* ---------------- 좌표 (평면도, %) ---------------- */
/* v156 배치 순서 — 대표실(위) → 사무실(비서진 6인, 주인공) → 임원실(고문·이사 3인, 뒤) → 당직실 */
const COORDS = {
  command: { label: [50, 9.6], anchor: [45, 24], slots: [[45, 24]], owners: ['daejangnim'] },
  work:    { label: [50, 38.5], anchor: [50, 52], slots: [[13, 52], [27.75, 52], [42.5, 52], [57.25, 52], [72, 52], [86.75, 52]], owners: ['maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7'] },
  meeting: { label: [33.5, 75.6], anchor: [38, 88], slots: [[15, 88], [38, 88], [61, 88]], owners: ['jigo', 'keugo', 'gu'] },
  lounge:  { label: [85, 75.6], anchor: [85, 88], slots: [[85, 88]] },
};

/* 상태 → 애니메이션 키 */
const STATUS_KEY = { '작업 중': 'busy', '한도 소진': 'off', '자문 대기': 'adv', '재실': 'idle', '대기 중': 'idle' };
const statusKey = s => STATUS_KEY[s] || 'idle';

/* ---------------- 시간 ---------- */
const pad = n => String(n).padStart(2, '0');
function fmtTime(ts) {
  if (!ts || !Number.isFinite(Number(ts))) return '시간 미상';
  const d = new Date(Number(ts)), h = d.getHours();
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${pad(d.getMinutes())}`;
}
function fmtDay(ts) {
  const d = new Date(ts), n = new Date();
  const s = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((s(n) - s(d)) / 86400000);
  if (diff === 0) return '오늘';
  if (diff === 1) return '어제';
  return `${d.getFullYear() !== n.getFullYear() ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일`;
}
function timeAgo(ts) {
  if (!ts) return '';
  const d = Date.now() - ts;
  if (d < 60000) return '방금';
  if (d < 3600000) return `${Math.floor(d / 60000)}분 전`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}시간 전`;
  return `${Math.floor(d / 86400000)}일 전`;
}

/* ---------------- 상태 헬퍼 ---------------- */
function memState(id) {
  const m = memberById(id), s = state.members[id] || {};
  const rawRoom = s.room === 'exec' ? 'meeting' : s.room;
  const room = (rawRoom && ROOMS[rawRoom]) ? rawRoom : m.defaultRoom;
  const savedResp = Number(s.lastResponseAt) || 0;
  const seen = lastSeenOf(id);
  return {
    status: s.status || m.defaultStatus,
    room,
    lastPollAt: Number(s.lastPollAt) || 0,
    lastResponseAt: Math.max(savedResp, seen),
    currentTask: typeof s.currentTask === 'string' ? s.currentTask : '',
  };
}
function statusPillCls(status, active = true) {
  if (!active) return 'empty';
  if (status === '작업 중') return 'busy';
  if (status === '한도 소진') return 'off';
  if (status === '자문 대기') return 'adv';
  if (status === '재실') return 'on';
  return 'on';
}

/* 마지막 활동 — 저장된 lastSeen과 실제 기록(메시지·작업·메모) 중 가장 최근 시각 */
function lastSeenOf(id) {
  let t = Number((state.members[id] || {}).lastSeen) || 0;
  Object.values(state.messages || {}).forEach(arr => (arr || []).forEach(m => {
    if (m && m.senderId === id && m.ts > t) t = m.ts;
  }));
  Object.values(state.tasks || {}).forEach(x => {
    if (x && x.assignee === id && x.ts > t) t = x.ts;
  });
  Object.values(state.library || {}).forEach(x => {
    if (x && x.by === id && x.ts > t) t = x.ts;
  });
  return t;
}
function fmtAbsolute(ts) {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${fmtTime(ts)}`;
}
function lastSeenText(m) {
  const t = lastSeenOf(m.id);
  if (t) return timeAgo(t);
  return m.advisor ? '자문 대기' : '기록 없음';
}
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('is-on'), 2200);
}

/* =========================================================
   오피스 맵
   ========================================================= */
function renderMap() {
  const active = MEMBERS.filter(m => m.active);
  const lastEl = $('#mapLastSeen');
  if (lastEl) renderLastSeen();

  const roomsOn = Object.keys(ROOMS).filter(r => active.some(m => memState(m.id).room === r)).length;
  $('#roomsOn').textContent = roomsOn;
  $('#peopleOn').textContent = active.length;
  $('#seatsEmpty').textContent = SEATS.length;
  const seatChip = $('#chipSeats');
  if (seatChip) seatChip.hidden = SEATS.length === 0;
  const seatLegend = $('#legendSeat');
  if (seatLegend) seatLegend.hidden = SEATS.length === 0;

  renderOverlay();
  renderMiniList();
  renderPcRosterNow();
  if (state.activeRoom) renderRoomSheet(state.activeRoom);
  scheduleFit();
}

/* 모바일에서 평면도가 화면 아래로 잘리지 않도록 남은 높이에 맞춰 정사각형 크기를 다시 맞춥니다 */
let fitRaf = 0;
function scheduleFit() {
  if (fitRaf) return;
  fitRaf = requestAnimationFrame(() => { fitRaf = 0; fitStage(); });
}
function fitStage() {
  const stage = $('#stage');
  const view = $('#view-map');
  if (!stage || !view) return;
  // PC는 지도 뷰 자체가 숨김이고, 760px+ 태블릿은 2단 그리드가 폭을 잡으므로 건드리지 않는다
  if (isPcWide() || !window.matchMedia('(max-width:759px)').matches) { stage.style.width = ''; return; }
  const vr = view.getBoundingClientRect();
  if (!vr.height) return;
  const above = Math.max(0, stage.getBoundingClientRect().top - vr.top);
  const legend = view.querySelector('.legend');
  const legendH = legend ? legend.getBoundingClientRect().height : 0;
  const availH = vr.height - above - legendH - 4;
  const availW = view.clientWidth - 4;
  const size = Math.max(268, Math.min(availW, availH));
  if (!Number.isFinite(size) || size <= 0) return;
  stage.style.width = Math.round(size) + 'px';
}

/* PC 좌측 조직도 — 비서별 상태·최근 응답 시간 카드 */
function renderPcRosterNow() {
  renderPcRoster({
    MEMBERS,
    memState,
    ROOMS,
    onSelectMember: id => {
      const m = memberById(id);
      if (m && typeof insertMention === 'function') insertMention(m.label);
    },
  });
}

/* 배너의 마지막 활동 줄만 갱신 — 메시지·작업·메모가 늦게 로드돼도 바로 반영 */
function refreshStatusSeen() {
  if (state.view === 'status') renderStatus();
}

function renderLastSeen() {
  const lastEl = $('#mapLastSeen');
  if (!lastEl) return;
  lastEl.innerHTML = ASSISTANTS.map(a => {
    const t = lastSeenOf(a.id);
    const st = memState(a.id).status;
    const dotCls = st === '작업 중' ? 'is-busy' : (st === '한도 소진' ? 'is-off' : 'is-on');
    return `<span class="bl-pill" title="${t ? esc(fmtAbsolute(t)) : ''}"><i class="bl-dot ${dotCls}"></i><b>${esc(a.label)}</b><span>${esc(lastSeenText(a))}</span></span>`;
  }).join('');
}

const isPcWide = () => window.matchMedia && window.matchMedia('(min-width: 1280px)').matches;
function coords() { return isPcWide() ? PC_COORDS : COORDS; }
if (window.matchMedia) {
  const pcMq = window.matchMedia('(min-width: 1280px)');
  if (pcMq.addEventListener) pcMq.addEventListener('change', () => { renderMap(); applyRoute(); });
}

/* =========================================================
   v158.9 — 11인치 아이패드 가로 전용 2단 분할
   왼쪽 = 회의실 고정 / 오른쪽 = 작업보드(기본) + ⋯ 전환
   ========================================================= */
const IPAD_PANEL_META = {
  tasks: ['📋', '작업보드'],
  map: ['🗺️', '사무실'],
  status: ['👥', '조직도'],
  schedule: ['⏰', '자동화 일정'],
  library: ['📁', '자료함'],
  sns: ['📊', 'SNS 수익화'],
  sales: ['⛳', '회사 매출'],
};
const IPAD_PANEL_VIEWS = Object.keys(IPAD_PANEL_META);
let ipadMode = false;

function savedIpadPanel() {
  let p = 'tasks';
  try { p = localStorage.getItem('office.ipadPanel') || 'tasks'; } catch {}
  return IPAD_PANEL_VIEWS.includes(p) ? p : 'tasks';
}
state.ipadPanel = savedIpadPanel();

/* iPadOS 판별(맥 데스크톱과 구분: MacIntel + 터치) + 가로 + 11인치대 폭 */
function isIpadLandscape() {
  if (!window.matchMedia) return false;
  const ua = navigator.userAgent || '';
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const ipad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && touch);
  if (!ipad) return false;
  const w = window.innerWidth || document.documentElement.clientWidth || 0;
  const h = window.innerHeight || document.documentElement.clientHeight || 0;
  const landscape = w > h && window.matchMedia('(orientation: landscape)').matches;
  return landscape && w >= 900 && w <= 1279;
}

function applyIpadPanelUI() {
  const panel = IPAD_PANEL_VIEWS.includes(state.ipadPanel) ? state.ipadPanel : 'tasks';
  IPAD_PANEL_VIEWS.forEach(p => document.body.classList.toggle('ipad-panel-' + p, p === panel));
  const meta = IPAD_PANEL_META[panel];
  const title = $('#ipadSideTitle');
  if (title && meta) title.textContent = `${meta[0]} ${meta[1]}`;
  $$('#ipadSideMenu [data-ipad-panel]').forEach(b => {
    if (b.dataset.ipadPanel === panel) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  });
}

function renderIpadPanel() {
  const panel = IPAD_PANEL_VIEWS.includes(state.ipadPanel) ? state.ipadPanel : 'tasks';
  if (panel === 'tasks') renderTasks();
  else if (panel === 'map') { renderMap(); scheduleFit(); }
  else if (panel === 'status') renderStatus();
  else if (panel === 'schedule') renderSchedule();
  else if (panel === 'library') renderLibrary();
  else if (panel === 'sns') renderSns();
  else if (panel === 'sales') renderSales();
}

/* 판별 결과가 바뀌었으면 body 클래스만 갱신하고 true를 돌려준다 */
function syncIpadMode() {
  const next = isIpadLandscape();
  if (next === ipadMode) return false;
  ipadMode = next;
  document.body.classList.toggle('ipad-landscape', next);
  if (next) {
    if (state.ipadPanel === 'sales' && !state.isOwner) state.ipadPanel = 'tasks';
    applyIpadPanelUI();
  }
  return true;
}

function switchIpadPanel(panel) {
  if (!IPAD_PANEL_VIEWS.includes(panel)) return;
  if (panel === 'sales' && !state.isOwner) return;
  state.ipadPanel = panel;
  try { localStorage.setItem('office.ipadPanel', panel); } catch {}
  applyIpadPanelUI();
  $$('.view').forEach(s => s.classList.toggle('is-on', s.id === 'view-chat' || s.id === 'view-' + panel));
  renderIpadPanel();
  try { history.replaceState(null, '', '#' + panel); } catch {}
}

/* 움직임 토글 상태를 화면에 반영 */
function applyMotion() {
  const on = state.motion !== 'off';
  $('#stage').dataset.motion = on ? 'on' : 'off';
  const btn = $('#motionToggle');
  if (btn) {
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  const st = $('#motionState');
  if (st) st.textContent = on ? 'ON' : 'OFF';
}

function positionsFor(roomKey) {
  const c = coords()[roomKey];
  const inRoom = MEMBERS.filter(m => memState(m.id).room === roomKey);
  const map = {};
  if (c.slots) {
    // 방마다 정해 둔 자리 주인(owners)을 먼저 앉히고, 나머지는 빈자리 순서대로
    const owners = c.owners || [];
    const taken = new Set();
    owners.forEach((id, i) => {
      const m = inRoom.find(x => x.id === id);
      if (m && !map[m.id] && i < c.slots.length) { map[m.id] = c.slots[i]; taken.add(i); }
    });
    const free = c.slots.map((_, i) => i).filter(i => !taken.has(i));
    inRoom.filter(m => !map[m.id]).forEach((m, k) => {
      if (k < free.length) map[m.id] = c.slots[free[k]];
    });
  }
  // 자리가 모자라면 방 중앙 기준으로 흩뿌리되 무대 밖으로 나가지 않게 가둡니다
  const used = Object.values(map);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  inRoom.forEach(m => {
    if (map[m.id]) return;
    const i = used.length;
    map[m.id] = [
      clamp(c.anchor[0] + (i - (inRoom.length - 1) / 2) * 16, 8, 92),
      clamp(c.anchor[1] + (i % 2 ? 5 : -5), 5, 94),
    ];
    used.push(map[m.id]);
  });
  return map;
}

const TAG_NODES = new Map();   // key → 실제 버튼 요소 (방 이동 시 위치가 미끄러지도록 재사용)

function renderOverlay() {
  const c = coords();
  const host = $('#overlay');
  const want = new Map();

  // 방 라벨 — 방마다 다른 색(대표실 골드·임원실 실버·사무실 블루·당직실 그레이)으로 구분
  Object.entries(ROOMS).forEach(([key, r]) => {
    const pos = c[key].label;
    const n = MEMBERS.filter(m => m.active && memState(m.id).room === key).length;
    want.set('room:' + key, {
      cls: `tag tag-room ${state.activeRoom === key ? 'is-on' : ''}`,
      title: `${r.name} · ${n ? n + '명' : '비어 있음'}`,
      left: pos[0], top: pos[1], bob: null,
      attrs: { 'data-room': key },
      inner: `<span class="room-ico">${r.icon}</span><span class="room-txt">${esc(r.name)}</span>${n ? `<b class="room-n">${n}</b>` : ''}`,
    });
  });

  // 인원 라벨 (빈자리 포함) — 상태에 따라 숨쉬기/타이핑 애니메이션
  Object.keys(ROOMS).forEach(room => {
    const posMap = positionsFor(room);
    MEMBERS.filter(m => memState(m.id).room === room).forEach((m, i) => {
      const p = posMap[m.id] || c[room].anchor;
      const st = memState(m.id);
      const dot = statusPillCls(st.status, m.active);
      const key = m.active ? (m.chief ? 'chief' : statusKey(st.status)) : 'empty';
      const label = m.active ? esc(m.label) : `${esc(m.name)} <em>예정</em>`;
      const typing = m.active && !m.chief && st.status === '작업 중'
        ? '<span class="type-dots" aria-hidden="true"><i></i><i></i><i></i></span>'
        : '';
      const av = AVATAR_IDS.has(m.id)
        ? `<img class="tag-av-img" src="./assets/avatars/${m.id}.png?v159.2" alt="" data-ava-emoji="${esc(m.emoji || '🙂')}" loading="lazy" onerror="officeAvaFallback(this)">`
        : `<span class="tag-av-emo">${m.emoji}</span>`;
      const crown = m.chief ? '<span class="tag-crown" aria-hidden="true">👑</span>' : '';
      const led = m.chief ? '' : `<i class="tag-led ${dot}" aria-hidden="true"></i>`;
      want.set('member:' + m.id, {
        cls: `tag ${m.active ? 'tag-member' : 'tag-seat'} st-${key}${m.chief ? ' is-chief' : ''}`,
        title: `${m.label} · ${m.chief ? '총괄' : (m.active ? st.status : '충원 예정')}`,
        left: p[0], top: p[1], bob: (-((i % 3) * 1.25)).toFixed(2) + 's',
        attrs: { 'data-member': m.id, 'data-room': room },
        inner: `<span class="tag-av">${av}${crown}${led}</span><span class="tag-nm">${label}${typing}</span>`,
      });
    });
  });

  // 없어진 라벨 제거
  Array.from(TAG_NODES.keys()).forEach(key => {
    if (want.has(key)) return;
    const el = TAG_NODES.get(key);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    TAG_NODES.delete(key);
  });

  // 새로 만들거나, 같은 요소를 움직여 자리 이동을 애니메이션으로 보여 줍니다
  want.forEach((v, key) => {
    const sig = v.cls + '|' + v.title + '|' + v.inner;
    let el = TAG_NODES.get(key);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      Object.entries(v.attrs).forEach(([a, b]) => el.setAttribute(a, b));
      el.className = v.cls;
      el.title = v.title;
      el.style.left = v.left + '%';
      el.style.top = v.top + '%';
      if (v.bob) el.style.setProperty('--bob', v.bob);
      el.dataset.sig = sig;
      el.innerHTML = v.inner;
      TAG_NODES.set(key, el);
      host.appendChild(el);
      return;
    }
    el.style.left = v.left + '%';
    el.style.top = v.top + '%';
    Object.entries(v.attrs).forEach(([a, b]) => { if (el.getAttribute(a) !== b) el.setAttribute(a, b); });
    if (el.dataset.sig !== sig) {
      el.className = v.cls;
      el.title = v.title;
      el.dataset.sig = sig;
      el.innerHTML = v.inner;
    }
  });
}

function renderMiniList() {
  const host = $('#memberMiniList');
  host.innerHTML = MEMBERS.map(m => {
    const st = memState(m.id);
    const room = ROOMS[st.room] || ROOMS.work;
    return `<button class="mini-row" data-member="${m.id}">
      <span class="mini-av"${avRingStyle(m)}>${avHtml(m)}</span>
      <span class="mini-txt">
        <b>${esc(m.label)}${m.advisor ? ` <span class="badge-delegate">${esc(m.badge || '자문 고문')}</span>` : ''} <span class="mini-role">${esc(m.role)}</span></b>
        <span>${room.icon} ${room.name} · ${esc(m.area)}</span>
      </span>
      <span class="mini-right"><span class="pill ${m.chief ? 'is-wait' : statusPillCls(st.status, m.active)}">${esc(m.chief ? '최종 결정' : (m.active ? st.status : '충원 예정'))}</span></span>
    </button>`;
  }).join('');
}

function renderRoomSheet(roomKey) {
  const r = ROOMS[roomKey];
  const people = MEMBERS.filter(m => memState(m.id).room === roomKey);
  const sheet = $('#roomSheet');
  const chOf = { command: 'command', meeting: 'meeting', lounge: 'lounge' }[roomKey];
  sheet.hidden = false;
  sheet.innerHTML = `
    <h3><span>${r.icon} ${esc(r.name)}</span><button type="button" data-sheet="close" aria-label="닫기">✕</button></h3>
    <div class="sheet-people">
      ${people.length ? people.map(m => `<span class="sheet-person"><span class="sheet-av"${avRingStyle(m)}>${avHtml(m)}</span> ${esc(m.label)} · <b style="color:var(--muted);font-weight:600">${esc(m.chief ? '총괄' : (m.active ? memState(m.id).status : '충원 예정'))}</b></span>`).join('')
        : '<span class="sheet-person">아직 아무도 없어요</span>'}
    </div>
    <div class="sheet-actions">
      ${chOf ? `<button class="primary-btn" type="button" data-sheet="chat" data-channel="${chOf}">💬 이 방에서 대화</button>` : ''}
      ${roomKey === 'work' ? `<button class="ghost-btn" type="button" data-sheet="tasks">📋 작업실 열기</button>` : ''}
      <button class="ghost-btn" type="button" data-sheet="status">📊 비서현황</button>
    </div>`;
}

/* =========================================================
   회의실
   ========================================================= */
function renderChatHud() {
  const hud = $('#chatHud');
  if (!hud) return;
}

function renderChanTabs() {
  const wrap = $('#chanTabs');
  if (!wrap) return;
  wrap.innerHTML = Object.entries(CHANNELS).map(([k, info]) => {
    const on = k === state.channel;
    const u = state.unread[k] || 0;
    const badge = (!on && u > 0) ? `<span class="chan-tab-badge">${u > 9 ? '9+' : u}</span>` : '';
    return `<button class="chan-tab ${on ? 'is-on' : ''}" type="button" role="tab" aria-selected="${on}" data-chan="${k}">${esc(info.icon)} ${esc(info.short)}${badge}</button>`;
  }).join('');
}

function renderChat(scrollBottom = false) {
  const ch = state.channel;
  renderChanTabs();
  const sqb = $('#snsQuickBar');
  if (sqb) sqb.hidden = ch !== 'sns';
  const on = MEMBERS.filter(m => m.active && memState(m.id).status !== '한도 소진').length;
  $('#chanOn').textContent = `ON ${on}명`;
  renderChatHud();

  const arr = state.messages[ch] || [];
  const list = $('#chatList');
  if (mediaObserver) mediaObserver.disconnect();
  if (!arr.length) {
    list.innerHTML = `<div class="msg-empty">아직 대화가 없어요.<br><b>첫 메시지</b>를 보내 보세요.</div>`;
  } else {
    let html = '', day = '';
    arr.forEach(m => {
      if (m.ts > 0) {
        const d = fmtDay(m.ts);
        if (d !== day) { html += `<div class="day-sep">${esc(d)}</div>`; day = d; }
      }
      html += msgHtml(m);
    });
    list.innerHTML = html;
    observePendingPhotos(list);   // 보이는 사진만 office/files/{id}에서 지연 로딩
  }
  renderComposerSender();
  const sc = $('#chatScroll');
  if (scrollBottom && sc) {
    requestAnimationFrame(() => { sc.scrollTop = sc.scrollHeight; updateScrollBottomBtn(); });
  } else {
    requestAnimationFrame(updateScrollBottomBtn);
  }
}

function updateScrollBottomBtn() {
  const sc = $('#chatScroll'), btn = $('#chatScrollBottom');
  if (!sc || !btn) return;
  const dist = sc.scrollHeight - sc.scrollTop - sc.clientHeight;
  btn.hidden = dist <= 80;
}

const AVATAR_IDS = new Set(['daejangnim', 'maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7', 'gu', 'jigo', 'keugo']);
const AVA_RING = {
  daejangnim: '#a855f7',
  maeng:      '#60a5fa',
  daeng:      '#f59e0b',
  staff4:     '#34d399',
  staff5:     '#ef4444',
  staff6:     '#14b8a6',
  staff7:     '#8b5cf6',
  jigo:       '#7dd3fc',
  keugo:      '#94a3b8',
  gu:         '#38bdf8',
};
/* 아바타 사진이 아직 없는 멤버(신규 합류 등)는 이모지로 대신합니다 — png를 넣으면 자동으로 사진으로 바뀝니다 */
function avaFallback(img) {
  const emoji = img.getAttribute('data-ava-emoji') || '🙂';
  const span = document.createElement('span');
  span.className = 'ava-emo';
  span.textContent = emoji;
  const style = img.getAttribute('style');
  if (style) span.setAttribute('style', style.replace(/object-fit:[^;]+;?/g, ''));
  if (img.parentNode) img.parentNode.replaceChild(span, img);
}
if (typeof window !== 'undefined') window.officeAvaFallback = avaFallback;
function avHtml(mb, cls = '') {
  if (mb && AVATAR_IDS.has(mb.id)) {
    return `<img class="${cls ? cls + ' ' : ''}ava-photo" src="./assets/avatars/${mb.id}.png?v159.2" alt="${esc(mb.label || mb.id)}" data-ava-emoji="${esc(mb.emoji || '🙂')}" loading="lazy" onerror="officeAvaFallback(this)">`;
  }
  return mb ? mb.emoji : '❓';
}
function avRingStyle(mb) {
  const c = mb && AVA_RING[mb.id];
  return c ? ` style="border:2px solid ${c};box-shadow:0 0 0 1px ${c}33"` : '';
}

function resolveMsgSender(senderId) {
  if (!senderId) return { id: 'unknown', label: '미상 (발신자 누락)', emoji: '❓', role: '미확인', unknown: true };
  if (senderId === 'system') return { id: 'system', label: '시스템', emoji: '⚙️', role: '자동 알림' };
  const found = MEMBERS.find(m => m.id === senderId);
  if (found) return found;
  return { id: String(senderId), label: `미등록 (${senderId})`, emoji: '❓', role: '미확인', unknown: true };
}

function renderComposerSender() {
  const el = $('#composerSender');
  if (!el) return;
  const s = memberById(state.sender);
  const proxy = state.sender !== 'daejangnim';
  el.classList.toggle('is-proxy', proxy);
  el.innerHTML = proxy
    ? `⚠️ 현재 발신자: <b>${s.emoji} ${esc(s.label)}</b> (대리 발신 모드)`
    : `${s.emoji} <b>${esc(s.label)}</b>으로 발신 중`;
}

function formatMsgText(raw) {
  if (!raw) return '';
  const escaped = esc(raw);
  return escaped
    .replace(/https?:\/\/[^\s<]+/g, url => {
      const clean = url.replace(/[.,!?)]+$/, '');
      const trail = url.slice(clean.length);
      return `<a class="m-link" href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${trail}`;
    })
    .replace(/@([가-힣A-Za-z0-9_]+)/g, '<span class="m-mention">@$1</span>');
}

/* =========================================================
   P0 A 1단계 — 사진·첨부 본문 분리(office/files/{id}) + 지연 로딩
   - 신규 글: 본문(Base64)은 office/files/{id}에, 메시지에는 photos/attachments 참조만
   - 레거시 글(img/imgs/file.data)은 그대로 렌더 (하위 호환)
   ========================================================= */
const FILE_CACHE_MAX = 120;          // 앱이 들고 있는 사진 본문 수 상한(장당 수백 KB)
const fileCache = new Map();         // id -> { id, data, name, mime, bytes, ... }
const fileInflight = new Map();      // id -> Promise (중복 조회 방지)
let mediaObserver = null;

function dataUrlInfo(dataUrl) {
  const s = String(dataUrl || '');
  const comma = s.indexOf(',');
  const head = comma >= 0 ? s.slice(0, comma).replace(/^data:/i, '') : '';
  const body = comma >= 0 ? s.slice(comma + 1) : '';
  const mime = (head.split(';')[0] || '') || 'application/octet-stream';
  const isBase64 = /;base64/i.test(head);
  const pad = isBase64 ? (body.match(/=+$/) || [''])[0].length : 0;
  const bytes = isBase64 ? Math.max(0, Math.floor(body.length * 3 / 4) - pad) : body.length;
  return { mime, bytes, isBase64 };
}

function cacheFile(id, rec) {
  if (!id || !rec) return;
  fileCache.set(id, rec);
  while (fileCache.size > FILE_CACHE_MAX) {
    const oldest = fileCache.keys().next().value;
    if (oldest === id) break;
    fileCache.delete(oldest);
  }
}

/* 사진·첨부 본문을 office/files/{id}에 올리고 참조 정보를 돌려준다 */
async function uploadFileBody(dataUrl, meta = {}) {
  if (!store) throw new Error('저장소가 연결되지 않았습니다');
  const info = dataUrlInfo(dataUrl);
  const rec = { data: dataUrl, mime: info.mime, bytes: info.bytes, by: state.sender, ts: Date.now() };
  if (meta.name) rec.name = String(meta.name);
  const id = await store.push('files', rec);
  cacheFile(id, Object.assign({ id }, rec));
  return { id, bytes: info.bytes, mime: info.mime };
}

/* office/files/{id} 본문을 한 번만 받아 캐시한다 */
async function loadFileBody(id) {
  if (!id) return null;
  const hit = fileCache.get(id);
  if (hit) return hit;
  if (fileInflight.has(id)) return fileInflight.get(id);
  if (!store) return null;
  const p = store.get(`files/${id}`)
    .then(v => {
      fileInflight.delete(id);
      if (!v || typeof v.data !== 'string' || !v.data) return null;
      const rec = Object.assign({ id }, v);
      cacheFile(id, rec);
      return rec;
    })
    .catch(err => { fileInflight.delete(id); console.warn('[files]', id, err); return null; });
  fileInflight.set(id, p);
  return p;
}

function ensureMediaObserver() {
  if (mediaObserver || typeof IntersectionObserver === 'undefined') return mediaObserver;
  mediaObserver = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      const el = en.target;
      mediaObserver.unobserve(el);
      hydratePhoto(el);
    });
  }, { root: $('#chatScroll') || null, rootMargin: '400px 0px' });
  return mediaObserver;
}

/* 화면에 붙은 사진 자리(placeholder) 중 아직 안 받은 것만 관측한다 */
function observePendingPhotos(scope) {
  const nodes = Array.from((scope || document).querySelectorAll('img.m-img[data-photo-id]:not([data-loaded])'));
  if (!nodes.length) return;
  const ob = ensureMediaObserver();
  nodes.forEach(el => {
    const id = el.dataset.photoId;
    if (id && fileCache.has(id)) { hydratePhoto(el); return; }
    if (ob) ob.observe(el);
    else hydratePhoto(el);   // IntersectionObserver 없는 환경: 즉시 로드
  });
}

async function hydratePhoto(imgEl) {
  if (!imgEl || imgEl.dataset.loaded) return;
  const id = imgEl.dataset.photoId;
  if (!id) return;
  if (!imgEl.dataset.loaded) imgEl.classList.add('is-loading');
  const rec = await loadFileBody(id);
  imgEl.classList.remove('is-loading');
  if (rec && typeof rec.data === 'string' && rec.data) {
    imgEl.src = rec.data;
    imgEl.dataset.loaded = '1';
    imgEl.classList.remove('is-lazy');
  } else {
    imgEl.classList.add('is-broken');
    imgEl.alt = '사진을 불러오지 못했습니다';
  }
}

/* 사진 참조의 화면 크기(width/height 속성) — 늦게 로드돼도 레이아웃이 튀지 않게 */
function photoBoxAttrs(p) {
  const w = Number(p && p.w) || 0;
  const h = Number(p && p.h) || 0;
  if (!w || !h) return '';
  const k = Math.min(1, 220 / Math.max(w, h));
  return ` width="${Math.max(1, Math.round(w * k))}" height="${Math.max(1, Math.round(h * k))}"`;
}

function downloadFileBody(dataUrl, name) {
  try {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = name || '첨부 파일';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    toast('내려받기를 시작하지 못했어요');
  }
}

function msgHtml(m) {
  const mb = resolveMsgSender(m.senderId);
  const me = m.senderId === 'daejangnim';
  const text = formatMsgText(m.text);
  const photoRefs = Array.isArray(m.photos) ? m.photos.filter(p => p && p.id) : [];
  const legacyImgs = Array.isArray(m.imgs) && m.imgs.length ? m.imgs : (m.img ? [m.img] : []);
  const mediaItems = legacyImgs.map(src => `<img class="m-img" src="${esc(src)}" alt="첨부 사진" loading="lazy">`);
  photoRefs.forEach(p => {
    // 본문(Base64)은 HTML에 넣지 않는다 — renderChat 직후 hydratePhoto가 캐시/서버에서 받아 src로 붙인다
    mediaItems.push(`<img class="m-img is-lazy"${photoBoxAttrs(p)} data-photo-id="${esc(p.id)}" alt="첨부 사진" loading="lazy">`);
  });
  const imgHtml = mediaItems.length > 1
    ? `<div class="m-imgs">${mediaItems.join('')}</div>`
    : (mediaItems[0] || '');
  const attachRefs = Array.isArray(m.attachments) ? m.attachments.filter(a => a && a.id) : [];
  let fileHtml = m.file ? `<a class="m-file" href="${esc(m.file.data)}" download="${esc(m.file.name)}">📎 ${esc(m.file.name)} <span>(${Math.max(1, Math.round((m.file.size || 0) / 1024))}KB)</span></a>` : '';
  attachRefs.forEach(a => {
    const kb = Math.max(1, Math.round((Number(a.bytes) || 0) / 1024));
    fileHtml += `<a class="m-file" data-attach-id="${esc(a.id)}" data-attach-name="${esc(a.name || '첨부 파일')}" href="#">📎 ${esc(a.name || '첨부 파일')} <span>(${kb}KB)</span></a>`;
  });
  const ackCls = (m.ack === '전달됨' || m.ack === '처리 중') ? 'is-wait' : (m.ack === '실패' ? 'is-err' : '');
  const ackHtml = (me && m.ack) ? `<span class="m-ack ${ackCls}">${esc(m.ack)}</span>` : '';
  const toList = Array.isArray(m.to) ? m.to : (m.to ? [m.to] : []);
  const toHtml = toList.length ? `<span class="m-to">→ ${toList.map(id => esc(memberById(id).label)).join(', ')}</span>` : '';
  const behalfHtml = m.onBehalfOf ? `<span class="m-behalf">대리 · ${esc(memberById(m.onBehalfOf).label)}</span>` : '';
  const refMsg = m.replyTo ? (state.messages[state.channel] || []).find(x => x && x.id === m.replyTo) : null;
  const qWho = (m.replyQuote && m.replyQuote.senderName) || (refMsg && resolveMsgSender(refMsg.senderId).label) || '';
  const qTxt = (m.replyQuote && m.replyQuote.text) || (refMsg && (refMsg.text || (refMsg.img || (refMsg.imgs && refMsg.imgs.length) || (refMsg.photos && refMsg.photos.length) ? '사진' : '첨부'))) || '';
  const quoteHtml = (m.replyTo && (qWho || qTxt))
    ? `<div class="m-quote" data-jump-id="${esc(m.replyTo)}"><b>↩ ${esc(qWho || '원문')}</b><span>${esc(qTxt)}</span></div>`
    : '';
  const canEdit = Boolean(m.id && (m.senderId === state.sender || (state.isOwner && m.senderId === 'daejangnim')));
  const editedTag = m.editedAt ? `<span class="m-edited">(수정됨)</span>` : '';
  const editBtn = canEdit ? `<button class="m-reply-btn m-edit-btn" type="button" data-edit-id="${esc(m.id)}" title="글 수정" aria-label="글 수정">✏️</button>` : '';
  const replyBtn = m.id ? `<button class="m-reply-btn" type="button" data-reply-id="${esc(m.id)}" title="답글 달기" aria-label="답글 달기">↩</button>` : '';
  const actsHtml = (editBtn || replyBtn) ? `<span class="m-meta-acts">${editBtn}${replyBtn}</span>` : '';
  return `<div class="msg ${me ? 'me' : ''}" data-msg-id="${esc(m.id || '')}">
      <span class="m-av"${avRingStyle(mb)}>${avHtml(mb)}</span>
      <div class="m-body">
        <div class="m-meta"><b>${esc(mb.label)}</b><span>${esc(mb.role || '')}</span>${behalfHtml}${toHtml}<span>${fmtTime(m.ts)}</span>${editedTag}${ackHtml}${actsHtml}</div>
        <div class="m-bubble">${quoteHtml}${imgHtml}${fileHtml}${text ? `<div class="m-text">${text}</div>` : ''}</div>
      </div>
    </div>`;
}

function renderHeartbeat() {
  const el = $('#hbWarn');
  if (!el) return;
  const staffPolls = ['maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7']
    .filter(id => memState(id).status !== '한도 소진')
    .map(id => Number((state.members[id] || {}).lastPollAt) || 0)
    .filter(Boolean);
  const hbTs = Number(state.heartbeat && state.heartbeat.ts) || 0;
  const ts = Math.max(hbTs, ...(staffPolls.length ? staffPolls : [0]));
  if (!ts) { el.hidden = true; return; }
  const ageMs = Date.now() - ts;
  if (ageMs > 11 * 60 * 1000) {
    el.innerHTML = `<span>⚠️ <b>자동 감시 멈춤</b> · 마지막 폴링 ${esc(timeAgo(ts))} (11분 초과 · 한도 소진·퇴근 상태일 수 있음)</span>`;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

function onMessages(channel, obj) {
  const arr = Object.entries(obj || {})
    .map(([id, v]) => {
      if (!v || typeof v !== 'object') return null;
      let ts = Number(v.ts);
      if (!Number.isFinite(ts) || ts <= 0) {
        const parsed = v.createdAt ? Date.parse(v.createdAt) : NaN;
        ts = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      }
      return Object.assign({ id }, v, { ts });
    })
    .filter(Boolean)
    .sort((a, b) => (a.ts || Number.MAX_SAFE_INTEGER) - (b.ts || Number.MAX_SAFE_INTEGER))
    .slice(-MSG_LIMIT);
  state.messages[channel] = arr;
  const maxTs = arr.length ? arr[arr.length - 1].ts : 0;

  if (!state.loadedChannels.has(channel)) {
    state.loadedChannels.add(channel);
    state.seen[channel] = maxTs;
  } else {
    const prevMax = state.seen[channel] || 0;
    const incoming = arr.filter(m => m.ts > prevMax && m.senderId !== 'daejangnim');
    if (incoming.length && state.notify) {
      notifyIncoming(incoming[incoming.length - 1]);
    }
    const open = state.view === 'chat' && state.channel === channel;
    if (open) {
      state.seen[channel] = maxTs;
    } else {
      const missed = arr.filter(m => m.ts > state.seen[channel]).length;
      if (missed) state.unread[channel] = (state.unread[channel] || 0) + missed;
    }
  }
  updateBadge();
  renderLastSeen();
  refreshStatusSeen();
  if (state.view === 'chat' && state.channel === channel) {
    const sc = $('#chatScroll');
    const atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 90;
    renderChat(atBottom);
  }
}

function playChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [587.33, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.11;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  } catch {}
}

function notifyIncoming(m) {
  playChime();
  const mb = memberById(m.senderId);
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try {
      new Notification(`${mb.emoji} ${mb.label}`, {
        body: m.text.slice(0, 120),
        icon: 'assets/icon-192.png?v50',
        tag: 'daejangnim-office-msg',
      });
    } catch {}
  }
}

function renderNotifyBtn() {
  const b = $('#notifyBtn');
  if (!b) return;
  b.classList.toggle('is-on', state.notify);
  b.textContent = state.notify ? '🔔 알림' : '🔕 알림';
}

function updateBadge() {
  const total = Object.values(state.unread).reduce((a, b) => a + b, 0);
  const b = $('#badgeChat');
  b.hidden = total === 0;
  b.title = total ? `새 메시지 ${total}건` : '';
}
function markChannelSeen(channel) {
  state.seen[channel] = (state.messages[channel] || []).reduce((a, m) => Math.max(a, m.ts), 0);
  state.unread[channel] = 0;
  updateBadge();
}

function renderSenderChips() {
  const mentions = ASSISTANTS.filter(a => !a.advisor).map(a => '@' + a.label);
  $('#mentionRow').innerHTML = mentions.map(m => `<button class="mention" type="button" data-mention="${m}">${esc(m)}</button>`).join('');
}

function renderReplyPreview() {
  const host = $('#replyPreview');
  if (!host) return;
  const rt = state.replyTarget;
  if (!rt) { host.hidden = true; host.innerHTML = ''; return; }
  const previewTxt = rt.text || '사진·첨부';
  host.innerHTML = `<div class="reply-preview-body"><span class="reply-preview-who">↩ ${esc(rt.senderName)}에게 답글</span><span class="reply-preview-txt">${esc(previewTxt)}</span></div><button type="button" id="replyClear" aria-label="답글 취소">✕</button>`;
  host.hidden = false;
  const clr = $('#replyClear');
  if (clr) clr.addEventListener('click', () => { state.replyTarget = null; renderReplyPreview(); });
}

function clearTextSelection() {
  try {
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.removeAllRanges) sel.removeAllRanges();
  } catch {}
}

function openMsgActionMenu(msgId, msgEl) {
  const m = (state.messages[state.channel] || []).find(x => x && x.id === msgId);
  if (!m) return;
  clearTextSelection();
  const old = $('#msgActionMenu');
  if (old) old.remove();
  const menu = document.createElement('div');
  menu.id = 'msgActionMenu';
  menu.className = 'msg-menu';
  menu.innerHTML = `<div class="msg-menu-box" role="dialog" aria-label="메시지 동작 선택">
    <button type="button" data-act="reply">↩ 답글 달기</button>
    <button type="button" data-act="copy">📋 전체 복사</button>
    <button type="button" data-act="select">✍️ 문장 선택하기</button>
  </div>`;
  document.body.appendChild(menu);
  const close = () => menu.remove();
  menu.addEventListener('click', async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) { if (e.target === menu) close(); return; }
    const act = btn.dataset.act;
    close();
    if (act === 'reply') {
      setReplyTarget(msgId);
    } else if (act === 'copy') {
      const txt = m.text || '';
      try { await navigator.clipboard.writeText(txt); toast('메시지를 복사했습니다'); }
      catch { toast('복사할 내용이 없거나 브라우저가 막았어요'); }
    } else if (act === 'select') {
      const bubble = msgEl && msgEl.querySelector('.m-bubble');
      if (bubble) {
        bubble.classList.add('is-select-mode');
        toast('원하는 문장을 길게 눌러 선택·복사하세요');
        setTimeout(() => bubble.classList.remove('is-select-mode'), 12000);
      }
    }
  });
}

function setReplyTarget(msgId) {
  if (!msgId) return;
  const m = (state.messages[state.channel] || []).find(x => x && x.id === msgId);
  if (!m) return;
  const mb = resolveMsgSender(m.senderId);
  const txt = (m.text || '').trim() || ((m.img || (m.imgs && m.imgs.length) || (m.photos && m.photos.length)) ? '사진' : '첨부 파일');
  state.replyTarget = { id: m.id, senderId: m.senderId, senderName: mb.label, text: txt.slice(0, 80) };
  renderReplyPreview();
  const input = $('#msgInput');
  if (input) input.focus();
}

function renderAttachPreview() {
  const host = $('#attachPreview');
  if (!host) return;
  const list = Array.isArray(state.pendingAttaches) ? state.pendingAttaches : [];
  if (!list.length) { host.hidden = true; host.innerHTML = ''; return; }
  const chips = list.map((att, idx) => {
    const thumb = att.kind === 'image' ? `<img src="${esc(att.data)}" alt="">` : '📎';
    return `<span class="attach-chip">${thumb}<span>${esc(att.name)}</span><button type="button" data-att-del="${idx}" aria-label="첨부 삭제">✕</button></span>`;
  }).join('');
  const clearAll = list.length > 1 ? `<button type="button" class="attach-clear-all" id="attachClearAll">전체 삭제</button>` : '';
  host.innerHTML = `${chips}${clearAll}`;
  host.hidden = false;
  host.querySelectorAll('[data-att-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.attDel);
      state.pendingAttaches.splice(idx, 1);
      renderAttachPreview();
    });
  });
  const clrAll = $('#attachClearAll');
  if (clrAll) clrAll.addEventListener('click', () => { state.pendingAttaches = []; renderAttachPreview(); });
}

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const maxSide = 800;
        let w = img.width, h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) { h = Math.round(h * maxSide / w); w = maxSide; }
          else { w = Math.round(w * maxSide / h); h = maxSide; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const data = canvas.toDataURL('image/jpeg', 0.68);
        resolve({ kind: 'image', name: file.name, data, w, h, bytes: dataUrlInfo(data).bytes });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;   // RTDB 값 1개 상한(10MB)보다 작게

function readSmallFile(file) {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_FILE_BYTES) { reject(new Error('too-large')); return; }
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const data = reader.result;
      resolve({ kind: 'file', name: file.name, size: file.size, data, mime: dataUrlInfo(data).mime || file.type || '' });
    };
    reader.readAsDataURL(file);
  });
}

function getMsgText(el) {
  return (el.innerText || '').replace(/\u00a0/g, ' ');
}
function placeCaretAtEnd(el) {
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}
function insertPlainTextAtCaret(text) {
  const el = $('#msgInput');
  if (!el) return;
  el.focus();
  if (!document.execCommand || !document.execCommand('insertText', false, text)) {
    el.textContent = getMsgText(el) + text;
    placeCaretAtEnd(el);
  }
}

async function sendMessage() {
  const input = $('#msgInput');
  const text = getMsgText(input).trim();
  const list = Array.isArray(state.pendingAttaches) ? state.pendingAttaches : [];
  if ((!text && !list.length) || !store) return;
  const sender = memberById(state.sender);
  const now = Date.now();
  const dedupKey = `${sender.id}|${state.channel}|${text}`;
  if (!list.length && state.lastSentKey === dedupKey && (now - (state.lastSentAt || 0)) < 3000) {
    toast('같은 메시지를 방금 보냈습니다');
    return;
  }
  state.lastSentKey = dedupKey;
  state.lastSentAt = now;
  input.textContent = '';
  autoGrow(input);
  const rt = state.replyTarget;
  state.pendingAttaches = [];
  state.replyTarget = null;
  renderAttachPreview();
  renderReplyPreview();
  const payload = { senderId: sender.id, senderName: sender.label, text, ts: now };
  const toMap = { '맹대리': 'maeng', '댕주임': 'daeng', '밍사원': 'staff4', '밍인턴': 'staff4', '알인턴': 'staff5', '쪼사원': 'staff6', '든주임': 'staff7' };
  const to = [];
  for (const [k, v] of Object.entries(toMap)) {
    if (text.includes('@' + k) && !to.includes(v)) to.push(v);
  }
  if (rt && rt.id) {
    payload.replyTo = rt.id;
    payload.replyQuote = { senderId: rt.senderId, senderName: rt.senderName, text: rt.text };
    if (['maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7'].includes(rt.senderId) && !to.includes(rt.senderId)) {
      to.push(rt.senderId);
    }
  }
  if (to.length) payload.to = to;
  const imgs = list.filter(a => a.kind === 'image');
  const files = list.filter(a => a.kind === 'file');
  const uploadedIds = [];
  // P0 A 1단계: 사진·첨부 본문은 office/files/{id}로 먼저 올리고 메시지에는 참조만 넣는다
  if (imgs.length || files.length) {
    try {
      const photoRefs = [];
      for (const att of imgs) {
        const up = await uploadFileBody(att.data, { name: att.name });
        uploadedIds.push(up.id);
        photoRefs.push({ id: up.id, w: Number(att.w) || 0, h: Number(att.h) || 0, bytes: up.bytes, mime: up.mime });
      }
      const attachRefs = [];
      for (const att of files) {
        const up = await uploadFileBody(att.data, { name: att.name });
        uploadedIds.push(up.id);
        attachRefs.push({ id: up.id, name: att.name, bytes: up.bytes, mime: att.mime || up.mime });
      }
      if (photoRefs.length) payload.photos = photoRefs;
      if (attachRefs.length) payload.attachments = attachRefs;
    } catch (err) {
      console.error(err);
      // 글은 안 들어갔으니 올라간 본문은 정리하고, 첨부는 되살려 다시 보낼 수 있게 한다
      uploadedIds.forEach(id => { fileCache.delete(id); store.remove(`files/${id}`).catch(() => {}); });
      state.pendingAttaches = list;
      renderAttachPreview();
      toast('사진·첨부 업로드에 실패했어요 — 잠시 후 다시 보내 주세요');
      return;
    }
  }
  try {
    await store.push(`channels/${state.channel}/messages`, payload);
    const patch = { lastSeen: Date.now() };
    if (!sender.chief && !sender.advisor) patch.lastResponseAt = Date.now();
    store.update(`members/${sender.id}`, patch).catch(() => {});
    markChannelSeen(state.channel);
  } catch (e) {
    console.error(e);
    toast('전송 실패 — 연결을 확인해 주세요');
  }
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

/* =========================================================
   작업실
   ========================================================= */
const TASK_CATS = {
  work:  { label: '💼 업무', cls: 'is-cat-work' },
  sns:   { label: '💰 부수입', cls: 'is-cat-sns' },
  patch: { label: '🛠️ 패치', cls: 'is-cat-patch' },
};

function inferTaskCat(t) {
  if (t && t.category && TASK_CATS[t.category]) return t.category;
  const txt = `${(t && t.title) || ''} ${(t && t.kind) || ''}`;
  if (/패치|보안|Auth|RTDB|UI|앱|웹앱|버전|v\d+/.test(txt)) return 'patch';
  if (/스레드|인스타|블로그|유튜브|릴스|쇼츠|틱톡|SNS|팔로우/.test(txt)) return 'sns';
  return 'work';
}

function fmtAmount(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '';
  return num.toLocaleString('ko-KR') + '원';
}

function renderTasks() {
  const allEntries = Object.entries(state.tasks || {}).filter(([, t]) => !!t);
  const counts = { all: 0, work: 0, sns: 0, patch: 0 };
  allEntries.forEach(([, t]) => {
    if (t.status === 'done') return;
    counts.all++;
    counts[inferTaskCat(t)]++;
  });

  const catTabs = $('#taskCatTabs');
  if (catTabs) {
    catTabs.querySelectorAll('[data-task-cat]').forEach(btn => {
      const c = btn.dataset.taskCat;
      btn.classList.toggle('is-on', c === state.taskCat);
      const baseLabel = c === 'all' ? '전체' : TASK_CATS[c].label;
      btn.textContent = `${baseLabel} (${counts[c] || 0})`;
    });
  }

  const groups = { doing: [], waiting: [], done: [] };
  allEntries.forEach(([id, t]) => {
    const cat = inferTaskCat(t);
    if (state.taskCat !== 'all' && cat !== state.taskCat) return;
    const s = groups[t.status] ? t.status : 'waiting';
    groups[s].push(Object.assign({ id, _cat: cat }, t));
  });
  Object.values(groups).forEach(g => g.sort((a, b) => (b.ts || 0) - (a.ts || 0)));

  const col = (key) => {
    const g = groups[key];
    const isDone = key === 'done';
    const collapsed = isDone && !state.doneOpen;
    /* 완료는 최근 15건만 그려 보드가 끝없이 길어지지 않게 한다(나머지는 아카이브 안내) */
    const DONE_LIMIT = 15;
    const gShown = isDone ? g.slice(0, DONE_LIMIT) : g;
    const archivedN = isDone ? g.length - gShown.length : 0;
    const body = collapsed
      ? `<button type="button" class="col-empty" data-toggle-done style="width:100%;cursor:pointer">완료된 항목 펼쳐보기 ▾</button>`
      : (g.length
        ? gShown.map(t => {
            const a = t.assignee === 'all' ? { emoji: '👥', label: '전체' } : memberById(t.assignee);
            const lastUpd = t.updatedAt || t.ts || 0;
            const isStale = key === 'doing' && lastUpd && (Date.now() - lastUpd > 24 * 60 * 60 * 1000);
            const catMeta = TASK_CATS[t._cat] || TASK_CATS.work;
            const amtTxt = fmtAmount(t.amount);
            const syncBadge = t.notionPageId
              ? (t.syncStatus === 'pending'
                ? `<span class="t-badge is-sync-pending">🔄 노션 반영 대기</span>`
                : `<span class="t-badge is-sync-ok">📓 노션 연동</span>`)
              : '';
            const notionStatusBadge = t.notionStatus
              ? (t.notionStatus === '전자결재 필요'
                ? `<span class="t-badge is-approval">✍️ 전자결재 필요</span>`
                : `<span class="t-badge">${esc(t.notionStatus)}</span>`)
              : '';
            const badges = [
              `<span class="t-badge ${catMeta.cls}">${catMeta.label}</span>`,
              notionStatusBadge,
              t.vendor ? `<span class="t-badge is-vendor">🏢 ${esc(t.vendor)}</span>` : '',
              amtTxt ? `<span class="t-badge is-amount">₩ ${esc(amtTxt)}</span>` : '',
              t.kind ? `<span class="t-badge">${esc(t.kind)}</span>` : '',
              t.due ? `<span class="t-badge is-due">📅 ${esc(t.due)}</span>` : '',
              syncBadge,
              isStale ? `<span class="t-badge is-stale">⏳ 정체 24h+</span>` : '',
            ].filter(Boolean).join('');
            const notionLink = t.notionUrl ? `<a class="t-notion-link" href="${esc(t.notionUrl)}" target="_blank" rel="noopener">노션↗</a>` : '';
            const isEditing = state.editingTaskId === t.id;
            const curNStatus = t.notionStatus || (t.status === 'doing' ? '진행 중' : t.status === 'done' ? '결재 및 진행 완료' : '시작 전');
            const editHtml = isEditing ? `<form class="task-edit-form" data-edit-form="${t.id}">
              <input type="text" name="vendor" value="${esc(t.vendor || '')}" placeholder="업체명">
              <input type="number" name="amount" value="${t.amount != null ? esc(String(t.amount)) : ''}" placeholder="금액(원)" min="0">
              <input type="text" name="due" value="${esc(t.due || '')}" placeholder="종료일 (예: 2026-12-05)">
              <select name="notionStatus">
                <option value="시작 전" ${curNStatus === '시작 전' ? 'selected' : ''}>시작 전</option>
                <option value="진행 중" ${curNStatus === '진행 중' ? 'selected' : ''}>진행 중</option>
                <option value="전자결재 필요" ${curNStatus === '전자결재 필요' ? 'selected' : ''}>✍️ 전자결재 필요</option>
                <option value="결재 및 진행 완료" ${curNStatus === '결재 및 진행 완료' ? 'selected' : ''}>결재 및 진행 완료</option>
              </select>
              <div class="task-edit-btns">
                <button type="button" class="tb" data-task="${t.id}" data-act="edit">취소</button>
                <button type="submit" class="tb is-save">저장</button>
              </div>
            </form>` : '';
            return `<div class="task ${isDone ? 'is-done' : ''} ${isStale ? 'is-stale' : ''}">
              <div class="task-txt">${badges ? `<div class="task-badges">${badges}</div>` : ''}<span class="task-title-txt">${esc(t.title)}</span>${notionLink}</div>
              <div class="task-meta">
                <span class="task-who">${a.emoji} ${esc(a.label)} · ${timeAgo(t.ts)}</span>
                <span class="task-btns">
                  <button class="tb" data-task="${t.id}" data-act="edit" title="수정" aria-label="수정">✏️</button>
                  <button class="tb" data-task="${t.id}" data-act="left" title="이전 단계" aria-label="이전 단계">◀</button>
                  <button class="tb" data-task="${t.id}" data-act="right" title="다음 단계" aria-label="다음 단계">▶</button>
                  <button class="tb del" data-task="${t.id}" data-act="del" title="삭제" aria-label="삭제">✕</button>
                </span>
              </div>
              ${editHtml}
            </div>`;
          }).join('')
          + (archivedN > 0 ? `<div class="col-empty done-archive-note">최근 15건만 표시 (이전 완료 ${archivedN}건 아카이브)</div>` : '')
        : `<div class="col-empty">비어 있어요</div>`);
    const headRight = isDone
      ? `<button type="button" data-toggle-done style="font-size:12px;color:var(--muted);cursor:pointer">${state.doneOpen ? '접기 ▴' : '펼치기 ▾'}</button>`
      : `<span>${g.length}건</span>`;
    return `<section class="col ${key}">
      <div class="col-head"><b><i></i>${TASK_STATUS[key]}</b>${headRight}</div>
      <div class="col-body">${body}</div>
    </section>`;
  };

  const openSum = groups.doing.concat(groups.waiting).reduce((acc, t) => {
    const n = Number(t.amount);
    if (Number.isFinite(n) && n > 0) { acc.sum += n; acc.priced++; }
    else { acc.unpriced++; }
    return acc;
  }, { sum: 0, priced: 0, unpriced: 0 });
  const totalBar = (openSum.priced > 0 || state.taskCat === 'work')
    ? `<div class="task-total-bar"><span>💰 미완료 총 예정 금액 (금액 입력 ${openSum.priced}건${openSum.unpriced ? ` · 미정 ${openSum.unpriced}건` : ''})</span><b>${openSum.sum.toLocaleString('ko-KR')}원</b></div>`
    : '';
  $('#kanban').innerHTML = col('doing') + col('waiting') + col('done') + totalBar;
  $('#kanban').querySelectorAll('[data-toggle-done]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.doneOpen = !state.doneOpen;
      renderTasks();
    });
  });
  $('#kanban').querySelectorAll('[data-edit-form]').forEach(form => {
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const id = form.dataset.editForm;
      const t = (state.tasks || {})[id];
      if (!t) return;
      const fd = new FormData(form);
      const vendor = String(fd.get('vendor') || '').trim();
      const rawAmt = String(fd.get('amount') || '').trim();
      const amount = rawAmt && Number.isFinite(Number(rawAmt)) ? Number(rawAmt) : null;
      const due = String(fd.get('due') || '').trim();
      const notionStatus = String(fd.get('notionStatus') || '시작 전');
      const status = notionStatus === '결재 및 진행 완료' ? 'done'
        : (notionStatus === '진행 중' || notionStatus === '전자결재 필요') ? 'doing' : 'waiting';
      const patch = { vendor: vendor || null, amount, due, notionStatus, status, updatedAt: Date.now() };
      if (t.notionPageId || inferTaskCat(t) === 'work') patch.syncStatus = 'pending';
      state.editingTaskId = null;
      await store.update(`tasks/${id}`, patch);
      toast(patch.syncStatus === 'pending' ? '수정 완료 · 노션 반영 대기' : '작업을 수정했어요');
    });
  });
}

function fillAssigneeOptions() {
  const sel = $('#taskAssignee');
  const opts = [`<option value="all">👥 전체</option>`]
    .concat(ASSISTANTS.map(a => `<option value="${a.id}">${a.emoji} ${esc(a.label)}</option>`));
  sel.innerHTML = opts.join('');
}

async function addTask(ev) {
  ev.preventDefault();
  const title = $('#taskTitle').value.trim();
  if (!title) { $('#taskTitle').focus(); return; }
  const category = ($('#taskCategory') && $('#taskCategory').value) || 'work';
  const assignee = $('#taskAssignee').value;
  const status = $('#taskStatus').value;
  const vendor = ($('#taskVendor') && $('#taskVendor').value.trim()) || '';
  const rawAmount = ($('#taskAmount') && $('#taskAmount').value.trim()) || '';
  const amount = rawAmount && Number.isFinite(Number(rawAmount)) ? Number(rawAmount) : null;
  const kind = ($('#taskKind') && $('#taskKind').value) || '신규';
  const due = ($('#taskDue') && $('#taskDue').value.trim()) || '';
  const now = Date.now();
  const payload = { title, category, assignee, status, kind, due, ts: now, updatedAt: now };
  if (vendor) payload.vendor = vendor;
  if (amount !== null) payload.amount = amount;
  if (category === 'work') {
    payload.notionStatus = status === 'doing' ? '진행 중' : status === 'done' ? '결재 및 진행 완료' : '시작 전';
    payload.syncStatus = 'pending';
  }
  await store.push('tasks', payload);
  $('#taskTitle').value = '';
  if ($('#taskVendor')) $('#taskVendor').value = '';
  if ($('#taskAmount')) $('#taskAmount').value = '';
  if ($('#taskDue')) $('#taskDue').value = '';
  $('#taskForm').hidden = true;
  toast('작업을 등록했어요');
}

const ORDER = ['doing', 'waiting', 'done'];
async function taskAction(id, act) {
  const t = (state.tasks || {})[id];
  if (!t) return;
  if (act === 'edit') {
    state.editingTaskId = (state.editingTaskId === id ? null : id);
    renderTasks();
    return;
  }
  if (act === 'del') {
    await store.remove(`tasks/${id}`);
    toast('작업을 삭제했어요');
    return;
  }
  const i = ORDER.indexOf(t.status || 'waiting');
  const ni = act === 'left' ? Math.max(0, i - 1) : Math.min(ORDER.length - 1, i + 1);
  if (ni === i) return;
  const nextStatus = ORDER[ni];
  const patch = { status: nextStatus, updatedAt: Date.now() };
  if (t.notionPageId || inferTaskCat(t) === 'work') {
    patch.notionStatus = nextStatus === 'done' ? '결재 및 진행 완료' : nextStatus === 'doing' ? '진행 중' : '시작 전';
    patch.syncStatus = 'pending';
  }
  await store.update(`tasks/${id}`, patch);
}

function renderBriefing() {
  const el = $('#briefCard');
  if (!el) return;
  const all = Object.values(state.tasks || {}).filter(Boolean);
  const doingN = all.filter(t => t.status === 'doing').length;
  const waitN = all.filter(t => t.status === 'waiting').length;
  const doneN = all.filter(t => t.status === 'done').length;
  const b = state.briefing || {};
  const open = state.briefOpen !== false;
  const doneTxt = b.doneSummary || `완료 ${doneN}건`;
  const todoTxt = b.todoSummary || (doingN || waitN ? `진행 ${doingN}건 · 대기 ${waitN}건` : '대기 작업 없음');
  const warnTxt = b.warnSummary || '특이사항 없음';
  el.innerHTML = `
    <div class="brief-head">
      <b>📊 30초 일일 브리핑</b>
      <div class="brief-right">
        <span class="brief-counts">진행 ${doingN} · 대기 ${waitN} · 완료 ${doneN}</span>
        <button type="button" class="brief-toggle" id="briefToggle">${open ? '접기 ▴' : '펼치기 ▾'}</button>
      </div>
    </div>
    ${open ? `<div class="brief-body">
      <div><b>✅ 완료</b><span>${esc(doneTxt)}</span></div>
      <div><b>📌 오늘</b><span>${esc(todoTxt)}</span></div>
      <div><b>⚠️ 주의</b><span>${esc(warnTxt)}</span></div>
    </div>` : ''}`;
  const btn = $('#briefToggle');
  if (btn) btn.addEventListener('click', () => { state.briefOpen = !open; renderBriefing(); });
  scheduleFit();
}

/* =========================================================
   비서현황 / 한도 / 메모
   ========================================================= */
function renderStatus() {
  const host = $('#statusGrid');
  /* v156 — 조직도는 대표 → 비서진 6인 → 고문·이사 3인 순서를 그룹 헤더로 못 박습니다 */
  const cardOf = m => {
    const st = memState(m.id);
    const opts = m.chief ? ['재실', ...STATUSES] : m.advisor ? ADVISOR_STATUSES : STATUSES;
    const statusBtns = opts.map(s =>
      `<button class="sbtn ${st.status === s && m.active ? 'is-on' : ''}" data-status="${s}" data-member="${m.id}" ${m.active ? '' : 'disabled style="opacity:.4"'}>${s}</button>`
    ).join('');
    const roomBtns = Object.entries(ROOMS).map(([k, r]) =>
      `<button class="rbtn ${st.room === k ? 'is-on' : ''}" data-room-set="${k}" data-member="${m.id}">${r.icon} ${r.name}</button>`
    ).join('');
    const seen = lastSeenOf(m.id);
    const seenTxt = seen ? timeAgo(seen) : (m.advisor ? '자문 대기' : '기록 없음');
    const pollTs = Number((state.members[m.id] || {}).lastPollAt) || 0;
    const respTs = Number((state.members[m.id] || {}).lastResponseAt) || seen;
    const isStaff = !m.chief && !m.advisor && m.active;
    const pollTxt = pollTs ? timeAgo(pollTs) : '미기록';
    const respTxt = respTs ? timeAgo(respTs) : '미기록';
    const pollWarn = isStaff && pollTs && st.status !== '한도 소진' && (Date.now() - pollTs > 11 * 60 * 1000);
    const activeTasks = !m.chief ? Object.values(state.tasks || {})
      .filter(t => t && t.assignee === m.id && (t.status === 'doing' || t.status === 'waiting'))
      .sort((a, b) => (a.status === 'doing' ? -1 : 1) - (b.status === 'doing' ? -1 : 1)) : [];
    const schedRaw = state.schedules[m.id];
    const schedList = Array.isArray(schedRaw) ? schedRaw : (schedRaw && typeof schedRaw === 'object' ? Object.values(schedRaw) : []);
    const workBlock = (!m.chief && m.active) ? `
      <div class="mcard-work">
        <div class="mcard-work-sec">
          <span class="mcard-lbl">진행 업무</span>
          <div class="mcard-work-items">${activeTasks.length ? activeTasks.slice(0, 4).map(t =>
            `<div class="mcard-witem"><span class="wbadge ${t.status === 'doing' ? 'doing' : 'wait'}">${t.status === 'doing' ? '진행 중' : '대기'}</span><span>${esc(t.title)}</span></div>`
          ).join('') + (activeTasks.length > 4 ? `<div class="muted">외 ${activeTasks.length - 4}건</div>` : '') : '<span class="muted">현재 배정된 작업 없음</span>'}</div>
        </div>
        <div class="mcard-work-sec">
          <span class="mcard-lbl">정기 스케줄</span>
          <div class="mcard-work-items">${schedList.length ? schedList.map(s =>
            `<div class="mcard-witem"><span class="wbadge sched">루틴</span><span>${esc(s)}</span></div>`
          ).join('') : '<span class="muted">상시 호출 대기</span>'}</div>
        </div>
      </div>` : '';
    const pillText = m.chief ? '최종 결정' : (m.active ? st.status : '충원 예정');
    const pillCls = m.chief ? 'is-wait' : statusPillCls(st.status, m.active);
    const controlsBlock = m.chief ? '' : `
      <div class="mcard-row">
        <span class="mcard-lbl">상태</span>
        <div class="status-btns">${statusBtns}</div>
      </div>
      <div class="mcard-row" style="margin-top:9px">
        <span class="mcard-lbl">있는 방</span>
        <div class="room-btns">${roomBtns}</div>
      </div>`;
    return `<article class="mcard ${m.active ? '' : 'is-empty'}">
      <div class="mcard-top">
        <span class="mcard-av" data-accent="${m.accent || ''}"${avRingStyle(m)}>${avHtml(m)}</span>
        <span class="mcard-name"><b>${esc(m.label)}</b><span>${esc(m.role)}${m.chief ? ' · 총괄' : ''}</span></span>
        <span class="pill ${pillCls}">${esc(pillText)}</span>
      </div>
      <div class="mcard-area">${esc(m.area)}</div>
      ${workBlock}
      <div class="mcard-meta">
        ${m.advisor ? `<span class="badge-delegate">${esc(m.badge || '자문 고문')}</span>` : ''}
        ${isStaff
          ? `<span class="mcard-seen" title="${pollTs ? esc(fmtAbsolute(pollTs)) : ''}">최근 폴링 <b class="${pollWarn ? 'is-warn' : ''}">${esc(pollTxt)}</b> · 최근 응답 <b>${esc(respTxt)}</b></span>`
          : `<span class="mcard-seen" title="${seen ? esc(fmtAbsolute(seen)) : ''}">마지막 활동 <b>${esc(seenTxt)}</b></span>`}
      </div>
      ${controlsBlock}
    </article>`;
  };
  const pipelineHtml = `
    <article class="mcard" style="grid-column:1/-1">
      <div class="mcard-top">
        <span class="mcard-av" data-accent="gold">🔁</span>
        <span class="mcard-name"><b>핵심 협업 파이프라인</b><span>2026-12-08 현행화</span></span>
      </div>
      <div class="mcard-work">
        <div class="mcard-witem"><span class="wbadge">주간 편성</span><span>매주 목요일 알인턴(차주 3종 — 블로그·클레이·롱폼 1주일치 주제 조사·고문 자문 → 노션 3대 페이지 갱신) → 맹대리 검증·보고</span></div>
        <div class="mcard-witem"><span class="wbadge">일일 발행</span><span>알인턴(오전 클레이 풍자 믹스·스레드 6컷·「신입 캐디」 릴스/완결 롱폼 제작·틱톡) · 밍사원(인스타·스레드 업로드·쿠파스 링크·웹앱 대시보드) · 댕주임(블로그·유튜브 3종·19:00 완결 화 롱폼 업로드, 쿠파스 고정댓글) · 맹대리(블로그 소통 4회 백업)</span></div>
        <div class="mcard-witem"><span class="wbadge">비서실·마감</span><span>알인턴(11:00/22:00 노션 업무 연동 → 작업보드 정리 · 22:00 노션 비서실 일지 마감 · 21:00 임원·업데이트 회의 정리·보고) · 맹대리+임원단(21:00 회의 검수) · 밍사원(웹앱·대시보드·성장 루틴)</span></div>
      </div>
    </article>`;
  const orgGroup = (cls, label, note) =>
    `<div class="org-group ${cls}"><b>${label}</b><span>${note}</span></div>`;
  const chiefMembers = MEMBERS.filter(m => m.chief);
  const staffMembers = MEMBERS.filter(m => !m.chief && !m.advisor);
  const advisorMembers = MEMBERS.filter(m => m.advisor);
  host.innerHTML = [
    orgGroup('is-chief', '👑 대표', '최종 의사결정 · 지휘'),
    chiefMembers.map(cardOf).join(''),
    orgGroup('is-staff', `💼 비서진 ${staffMembers.length}인`, '맹대리 · 댕주임 · 밍사원 · 알인턴 · 쪼사원 · 든주임 — 먼저 응대하고 실행'),
    staffMembers.map(cardOf).join(''),
    orgGroup('is-adv', `🏛️ 고문 · 이사 ${advisorMembers.length}인`, '잼이사 · 지고문 · 클고문 — 자문·검증은 비서진 뒤에서'),
    advisorMembers.map(cardOf).join(''),
    pipelineHtml,
  ].join('');
  $('#statusUpdated').textContent = state.loaded ? '실시간 반영 중' : '불러오는 중…';
}

/* =========================================================
   자동화 일정 — 하루 루틴 타임라인 · 작업 진행상황
   ========================================================= */
const STAFF_IDS = ['maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7'];
const AUTO_DOW = ['일', '월', '화', '수', '목', '금', '토'];

/* 2026-12-08 현행화 — 4인 업무분장(쿠파스·노션 연동·완결 화 롱폼) 반영 (v159.2 쪼사원·든주임은 분장 미정이라 루틴 없음) */
const AUTO_ROUTINE = [
  { time: '07:30', min: 450,  dur: 30, title: '아침 브리핑', owners: ['maeng'], note: '오늘 일정·뉴스·할 일 요약 보고' },
  { time: '09:00', min: 540,  dur: 30, title: '더시에나·골프존 인수 뉴스 ①', owners: ['staff5'], note: '1차 수집·요약 보고' },
  { time: '09:00', min: 540,  dur: 30, title: 'SNS 대시보드·웹앱 수치 갱신', owners: ['staff4'], note: '인스타·스레드 실측 반영 · 웹앱 상태 점검' },
  { time: '10:00', min: 600,  dur: 60, title: '네이버 블로그 정보글 발행 (목: 차주 3종 편성)', owners: ['daeng', 'staff5'], note: '블로그 발행 댕주임 / 매주 목(12/10~) 알인턴 블로그·클레이·롱폼 차주 1주일치 편성' },
  { time: '10:30', min: 630,  dur: 30, title: '블로그 이웃·댓글 소통 ①', owners: ['maeng'], note: '로그인 유지 세션으로 맹대리 백업 처리' },
  { time: '11:00', min: 660,  dur: 30, title: '3D 클레이(풍자 믹스) 쇼츠·릴스·틱톡', owners: ['staff5', 'daeng', 'staff4'], note: '제작 알인턴 · 유튜브 댕주임 · 인스타 밍사원 · 틱톡 알인턴 (매주 목 차주 1주일치 편성)' },
  { time: '11:00', min: 660,  dur: 30, title: '노션 업무 연동 → 작업보드 정리', owners: ['staff5'], note: '노션 업무 DB → office/tasks 단방향 · 새 건을 작업보드에 알아서 배치' },
  { time: '11:30', min: 690,  dur: 30, title: '스레드 6컷 만화', owners: ['staff5', 'staff4'], note: '제작 알인턴 · 업로드 밍사원' },
  { time: '13:30', min: 810,  dur: 30, title: '블로그 이웃·댓글 소통 ②', owners: ['maeng'], note: '오후 이웃·댓글 답방 (맹대리 백업)' },
  { time: '13:30', min: 810,  dur: 30, title: '스레드·인스타 성장 루틴', owners: ['staff4'], note: '스레드 스하리·팔로우 10~12건 (합계 상한 18건)' },
  { time: '14:00', min: 840,  dur: 30, title: '더시에나·골프존 인수 뉴스 ②', owners: ['staff5'], note: '주요 기사 확인·공유' },
  { time: '15:00', min: 900,  dur: 60, title: '유튜브 롱폼 발행 (장비·핫이슈)', owners: ['daeng', 'staff4'], note: '제작/업로드 댕주임 · 쿠파스 고정댓글 적용 · 쿠파스 링크 발급/인스타 프로필 밍사원 (매주 목 알인턴 편성)' },
  { time: '16:30', min: 990,  dur: 30, title: '블로그 이웃·댓글 소통 ③', owners: ['maeng'], note: '오후 2차 이웃·댓글 답방 (맹대리 백업)' },
  { time: '18:00', min: 1080, dur: 60, title: '신입 캐디 쇼츠·릴스·틱톡 동시 업로드', owners: ['staff5', 'daeng', 'staff4'], note: '제작 알인턴(세로 릴스) · 유튜브 댕주임 · 인스타 밍사원 · 틱톡 알인턴' },
  { time: '19:00', min: 1140, dur: 30, title: '신입 캐디 완결 화 단독 롱폼', owners: ['staff5', 'daeng'], note: '제작 알인턴 · 유튜브 업로드 댕주임 (시리즈 완결 후 단독 롱폼)' },
  { time: '19:00', min: 1140, dur: 30, title: '더시에나·골프존 인수 뉴스 ③', owners: ['staff5'], note: '저녁 뉴스 마감 확인' },
  { time: '20:30', min: 1230, dur: 30, title: '블로그 이웃·댓글 소통 ④', owners: ['maeng'], note: '저녁 이웃·댓글 답방 (맹대리 백업)' },
  { time: '21:00', min: 1260, dur: 60, title: '임원·업데이트 회의 정리·보고', owners: ['staff5', 'maeng', 'staff4'], note: '회의 정리·보고 알인턴(맹대리에서 이관) · 맹대리 최종 검수 · SNS 대시보드 검수 밍사원' },
  { time: '21:40', min: 1300, dur: 20, title: '스레드·인스타 성장 루틴 (저녁)', owners: ['staff4'], note: '저녁 스하리·팔로우 (합계 상한 18건)' },
  { time: '22:00', min: 1320, dur: 60, title: '노션 업무 연동 → 작업보드 정리', owners: ['staff5'], note: '노션 업무 DB → office/tasks · 미반영 건 재정리' },
  { time: '22:00', min: 1320, dur: 60, title: '노션 비서실 일지 마감', owners: ['staff5'], note: '비서실 일일 일지·작업 정리 (알인턴으로 이관)' },
];

/* 한국시간(KST) 기준 시각 — 기기 시간대와 무관하게 계산 */
function kstNow(d = new Date()) {
  const k = new Date(d.getTime() + 9 * 3600 * 1000);
  const y = k.getUTCFullYear(), mo = k.getUTCMonth(), day = k.getUTCDate();
  return {
    mo: mo + 1, d: day, dow: k.getUTCDay(),
    h: k.getUTCHours(), mi: k.getUTCMinutes(), min: k.getUTCHours() * 60 + k.getUTCMinutes(),
    start: Date.UTC(y, mo, day) - 9 * 3600 * 1000,
  };
}
const kstStamp = kn => `${kn.mo}월 ${kn.d}일 (${AUTO_DOW[kn.dow]}) ${pad(kn.h)}:${pad(kn.mi)} KST`;
const minLabel = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

function routineState(item, nowMin) {
  if (nowMin >= item.min + item.dur) return 'done';
  if (nowMin >= item.min) return 'now';
  return 'next';
}

/* 비서진에게 배정된 작업만 (대장님 업무·노션 연동 건은 작업보드에) */
function scheduleTasks() {
  return Object.entries(state.tasks || {})
    .filter(([, t]) => t && (t.assignee === 'all' || STAFF_IDS.includes(t.assignee)))
    .map(([id, t]) => Object.assign({ id }, t));
}

function schedTaskRow(t, kind) {
  const m = t.assignee === 'all' ? { emoji: '👥', label: '전체' } : memberById(t.assignee);
  const cat = TASK_CATS[inferTaskCat(t)] || TASK_CATS.work;
  const when = Number(t.ts) || Number(t.updatedAt) || 0;
  const whenTxt = when ? (kind === 'done' ? fmtDay(when) + ' ' + fmtTime(when) : timeAgo(when)) : '';
  return `<div class="srow">
    <span class="srow-cat">${cat.label}</span>
    <span class="srow-txt">
      <b title="${esc(t.title || '')}">${esc(t.title || '(제목 없음)')}</b>
      <em>${m.emoji} ${esc(m.label)}${whenTxt ? ' · ' + esc(whenTxt) : ''}</em>
    </span>
  </div>`;
}

function renderSchedule() {
  const host = $('#view-schedule');
  if (!host) return;
  const scroll = host.scrollTop;
  const kn = kstNow();
  const filter = state.schedFilter || 'all';

  const clock = $('#schedClock');
  if (clock) clock.textContent = kstStamp(kn);

  $$('#schedFilter .sfchip').forEach(b => {
    const on = (b.dataset.sf || 'all') === filter;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });

  /* ---------- ① 오늘 하루 루틴 ---------- */
  const rows = AUTO_ROUTINE.filter(it => filter === 'all' || it.owners.includes(filter));
  const doneN = AUTO_ROUTINE.filter(it => routineState(it, kn.min) === 'done').length;
  const nowItem = AUTO_ROUTINE.find(it => routineState(it, kn.min) === 'now');
  const nextItem = AUTO_ROUTINE.find(it => routineState(it, kn.min) === 'next');
  const meta = $('#schedRoutineMeta');
  if (meta) meta.textContent = nowItem
    ? `지금 ${nowItem.time} ${nowItem.title}`
    : nextItem ? `다음 ${nextItem.time} ${nextItem.title}` : '오늘 루틴 종료';

  const tl = $('#schedTimeline');
  if (tl) {
    tl.innerHTML = rows.length ? rows.map(it => {
      const st = routineState(it, kn.min);
      const stTxt = st === 'done' ? '완료' : st === 'now' ? '진행' : '예정';
      const owners = it.owners.map(id => {
        const m = memberById(id);
        return `<span class="rtl-own" data-own="${esc(id)}">${m.emoji} ${esc(m.label)}</span>`;
      }).join('');
      const end = minLabel(it.min + it.dur);
      return `<div class="rtl-row is-${st}">
        <div class="rtl-t"><b>${esc(it.time)}</b><span>~${end}</span></div>
        <div class="rtl-rail"><i></i></div>
        <div class="rtl-body">
          <div class="rtl-top">
            <span class="rtl-title">${esc(it.title)}</span>
            <span class="rtl-badge is-${st}">${stTxt}</span>
          </div>
          <div class="rtl-sub">${owners}<span class="rtl-note">${esc(it.note)}</span></div>
        </div>
      </div>`;
    }).join('') : `<div class="rtl-empty">이 담당자에게 배정된 루틴이 없습니다.</div>`;
  }

  /* ---------- ② 작업 진행상황 ---------- */
  const all = scheduleTasks();
  const mine = filter === 'all' ? all : all.filter(t => t.assignee === filter);
  const doing = mine.filter(t => t.status === 'doing').sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
  const waiting = mine.filter(t => t.status === 'waiting').sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
  const doneAll = mine.filter(t => t.status === 'done')
    .sort((a, b) => (Number(b.ts) || Number(b.updatedAt) || 0) - (Number(a.ts) || Number(a.updatedAt) || 0));
  const doneToday = doneAll.filter(t => (Number(t.ts) || Number(t.updatedAt) || 0) >= kn.start);
  const doneShow = (doneToday.length ? doneToday : doneAll).slice(0, 6);

  const ownerOpen = Object.values(state.tasks || {}).filter(t => t && t.assignee === 'daejangnim' && t.status !== 'done').length;
  const progMeta = $('#schedProgMeta');
  if (progMeta) progMeta.textContent = ownerOpen ? `대장님 업무 ${ownerOpen}건은 작업보드` : '비서진 작업 기준';

  const kpis = $('#schedKpis');
  if (kpis) {
    kpis.innerHTML = `
      <div class="skpi is-routine"><b>${rows.filter(it => routineState(it, kn.min) === 'done').length}<span>/${rows.length}</span></b><em>루틴 완료</em></div>
      <div class="skpi is-doing"><b>${doing.length}</b><em>진행 중</em></div>
      <div class="skpi is-wait"><b>${waiting.length}</b><em>대기</em></div>
      <div class="skpi is-done"><b>${doneToday.length}</b><em>오늘 완료</em></div>`;
  }

  const memHost = $('#schedMembers');
  if (memHost) {
    memHost.innerHTML = STAFF_IDS.map(id => {
      const m = memberById(id);
      const st = memState(id);
      const on = filter === id;
      const doingTop = all.filter(t => t && t.assignee === id && t.status === 'doing')[0];
      const taskTxt = st.currentTask || (doingTop ? doingTop.title : '');
      const stateTxt = m.active ? st.status : '합류 대기';
      const pillCls = m.active ? statusPillCls(st.status, true) : 'empty';
      const resp = st.lastResponseAt || 0;
      const room = (ROOMS[st.room] && ROOMS[st.room].name) || '';
      return `<button class="smem${on ? ' is-on' : ''}" type="button" data-sf="${id}" aria-pressed="${on}">
        <span class="smem-top">
          <span class="smem-av"${avRingStyle(m)}>${avHtml(m)}</span>
          <b>${esc(m.label)}</b>
          <span class="pill ${pillCls}">${esc(stateTxt)}</span>
        </span>
        <span class="smem-task">${taskTxt ? esc(taskTxt) : (m.active ? '배정된 작업 없음' : '유심 도착 후 합류 (오늘 저녁 예정)')}</span>
        <span class="smem-meta">${!m.active ? '합류 예정 · 오늘 저녁' : (esc(room) + ' · ' + (resp ? timeAgo(resp) + ' 응답' : '응답 기록 없음'))}</span>
      </button>`;
    }).join('');
  }

  const listHost = $('#schedLists');
  if (listHost) {
    const block = (key, label, arr, total, kind) => `<div class="slist is-${key}">
      <div class="slist-head"><b>${label}</b><span>${total}건</span></div>
      <div class="slist-body">${arr.length ? arr.map(t => schedTaskRow(t, kind)).join('') : `<div class="srow-empty">${kind === 'done' ? '오늘 완료된 작업이 없습니다.' : '해당 작업이 없습니다.'}</div>`}${total > arr.length ? `<div class="srow-empty">외 ${total - arr.length}건</div>` : ''}</div>
    </div>`;
    listHost.innerHTML =
      block('doing', '진행 중', doing.slice(0, 6), doing.length, 'doing') +
      block('wait', '대기', waiting.slice(0, 6), waiting.length, 'waiting') +
      block('done', doneToday.length ? '오늘 완료' : '최근 완료', doneShow, (doneToday.length || doneAll.length), 'done');
  }

  host.scrollTop = scroll;
}

/* 30초마다 상태 배지·시계 갱신 (일정 화면을 보고 있을 때만) */
setInterval(() => { if (state.view === 'schedule') renderSchedule(); }, 30000);

function renderLibrary() {
  const arr = Object.entries(state.library || {})
    .map(([id, v]) => Object.assign({ id }, v || {}))
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  $('#libCount').textContent = arr.length ? `총 ${arr.length}건` : '';
  $('#libList').innerHTML = arr.length ? arr.map(item => `
    <div class="lib-item">
      <div class="lib-body">
        <div class="lib-title">${esc(item.title || '제목 없음')}</div>
        <div class="lib-meta">${item.tag ? `<span class="lib-tag">${esc(item.tag)}</span>` : ''}${item.by ? esc(memberById(item.by).label) : ''} · ${timeAgo(item.ts)}</div>
      </div>
      <div class="lib-acts">
        ${item.url ? `<a class="lib-open" href="${esc(item.url)}" target="_blank" rel="noopener">열기 ↗</a>` : ''}
        <button class="memo-del" type="button" data-lib-del="${item.id}" aria-label="삭제">✕</button>
      </div>
    </div>`).join('') : `<div class="col-empty">아직 등록된 자료가 없어요. 비서실이 만든 문서가 여기 자동으로 쌓입니다.</div>`;
}

/* =========================================================
   연결 상태 / 라우팅
   ========================================================= */
function updateConnPill() {
  const pill = $('#connPill'), txt = $('#connText');
  pill.classList.remove('is-local', 'is-off');
  if (state.storeMode === 'local') {
    pill.classList.add('is-local');
    txt.textContent = '기기 저장';
    $('#footMode').textContent = '기기 저장 모드 · 이 기기에만 저장돼요';
  } else if (state.connected) {
    txt.textContent = '실시간 연결';
    $('#footMode').textContent = 'Firebase 실시간 연결';
  } else {
    pill.classList.add('is-off');
    txt.textContent = '다시 연결 중';
    $('#footMode').textContent = '연결 대기 중… (보낸 내용은 연결되면 전송돼요)';
  }
}

function renderSns() {
  const host = $('#view-sns');
  if (!host) return;
  const sender = memberById(state.sender);
  renderSnsDashboard({
    host,
    stats: state.snsStats,
    senderName: sender.label || state.sender,
    onSave: async next => {
      state.snsStats = next;
      await store.set('snsStats', next);
      renderSns();
    },
    toast,
  });
}

function renderSales() {
  if (!state.isOwner) return;
  const host = $('#view-sales');
  if (!host) return;
  try {
    renderSalesDashboard({ host, data: state.privateSales, error: state.privateSalesError });
  } catch (e) {
    console.error('[sales] render error', e);
    host.innerHTML = `<div class="card notice"><b>회사 매출 렌더링 오류</b><br>${esc(e && e.message ? e.message : String(e))}</div>`;
  }
}

function applyRoute() {
  const hashRaw = location.hash.replace(/^#/, '');
  const raw = hashRaw || 'map';
  const [v, ch] = raw.split('/');
  const allowed = state.isOwner
    ? ['map', 'chat', 'tasks', 'status', 'schedule', 'library', 'sns', 'sales']
    : ['map', 'chat', 'tasks', 'status', 'schedule', 'library', 'sns'];
  let view = allowed.includes(v) ? v : 'map';

  // 11인치 아이패드 가로: 왼쪽 회의실 + 오른쪽 패널(주소가 지정한 화면) 2단
  if (isIpadLandscape()) {
    applyIpadRoute(view, ch, hashRaw);
    return;
  }

  // PC(1280px+)에서는 작업보드 탭을 감추고, 주소에 화면 지정이 없으면 회의실을 기본 화면으로 쓴다.
  // v156: '사무실(오피스 맵)'은 PC에서도 상단 탭·#map으로 열면 가운데 영역에 가로 평면도로 보여 줍니다.
  if (isPcWide() && view === 'tasks') view = 'chat';
  if (isPcWide() && !hashRaw) view = 'chat';
  if (view === 'chat') {
    state.channel = (ch && CHANNELS[ch]) ? ch : (CHANNELS[state.channel] ? state.channel : 'command');
  }
  state.view = view;
  const MORE_LABELS = { status: '조직도', schedule: '자동화 일정', library: '자료함', sns: 'SNS 수익화', sales: '회사 매출' };
  $$('.tab[data-view]').forEach(b => {
    const on = b.dataset.view === view;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });
  const moreBtn = $('#tabMoreBtn');
  const moreLabel = $('#tabMoreLabel');
  if (moreBtn) moreBtn.classList.toggle('is-on', Boolean(MORE_LABELS[view]));
  if (moreLabel) moreLabel.textContent = MORE_LABELS[view] || '더보기';
  $$('.tab-more-item').forEach(b => b.classList.toggle('is-on', b.dataset.view === view));
  $$('.view').forEach(s => s.classList.toggle('is-on', s.id === 'view-' + view));
  document.body.classList.toggle('pc-subview', Boolean(MORE_LABELS[view]));
  document.body.classList.toggle('pc-mapview', Boolean(isPcWide() && view === 'map'));

  if (view === 'chat') { markChannelSeen(state.channel); renderChat(true); }
  if (view === 'map') renderMap();
  if (view === 'tasks') renderTasks();
  if (view === 'status') renderStatus();
  if (view === 'schedule') renderSchedule();
  if (view === 'library') renderLibrary();
  if (view === 'sns') renderSns();
  if (view === 'sales') renderSales();
}

function go(view, channel) {
  const h = view === 'chat' && channel ? `#chat/${channel}` : `#${view}`;
  if (location.hash === h) applyRoute();
  else location.hash = h;
}

/* 아이패드 가로 라우팅 — 왼쪽은 항상 회의실, 오른쪽은 별도 패널 상태 */
function applyIpadRoute(view, ch, hashRaw) {
  if (!ipadMode) syncIpadMode();
  // 주소에 화면이 명시된 경우에만 오른쪽 패널을 그 화면으로 (기본은 작업보드 유지)
  if (hashRaw && IPAD_PANEL_VIEWS.includes(view)) {
    if (view === 'sales' && !state.isOwner) state.ipadPanel = 'tasks';
    else state.ipadPanel = view;
    try { localStorage.setItem('office.ipadPanel', state.ipadPanel); } catch {}
  }
  if (ch && CHANNELS[ch]) state.channel = ch;
  else if (!CHANNELS[state.channel]) state.channel = 'command';
  state.view = 'chat';

  const panel = state.ipadPanel;
  $$('.tab[data-view]').forEach(b => {
    const on = b.dataset.view === 'chat';
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-selected', String(on));
  });
  const moreBtn = $('#tabMoreBtn');
  const moreLabel = $('#tabMoreLabel');
  if (moreBtn) moreBtn.classList.remove('is-on');
  if (moreLabel) moreLabel.textContent = '더보기';
  $$('.tab-more-item').forEach(b => b.classList.remove('is-on'));
  document.body.classList.toggle('pc-subview', false);
  document.body.classList.toggle('pc-mapview', false);
  $$('.view').forEach(s => s.classList.toggle('is-on', s.id === 'view-chat' || s.id === 'view-' + panel));

  applyIpadPanelUI();
  markChannelSeen(state.channel);
  renderChat(true);
  renderIpadPanel();
}

/* =========================================================
   이벤트
   ========================================================= */
function wire() {
  // 탭 & 더보기 메뉴
  const moreBtn = $('#tabMoreBtn');
  const moreMenu = $('#tabMoreMenu');
  const closeMoreMenu = () => {
    if (!moreMenu || !moreBtn) return;
    moreMenu.hidden = true;
    moreBtn.setAttribute('aria-expanded', 'false');
  };
  $('#tabs').addEventListener('click', e => {
    const item = e.target.closest('.tab-more-item');
    if (item) {
      closeMoreMenu();
      go(item.dataset.view);
      return;
    }
    if (e.target.closest('#tabMoreBtn')) {
      const nextOpen = moreMenu.hidden;
      moreMenu.hidden = !nextOpen;
      moreBtn.setAttribute('aria-expanded', String(nextOpen));
      return;
    }
    const t = e.target.closest('.tab[data-view]');
    if (t) {
      closeMoreMenu();
      go(t.dataset.view);
    }
  });
  document.addEventListener('click', e => {
    if (moreMenu && !moreMenu.hidden && !e.target.closest('.tab-more-wrap')) closeMoreMenu();
  });

  // 아이패드 가로: 오른쪽 패널 ⋯ 메뉴
  const ipadMoreBtn = $('#ipadSideMoreBtn');
  const ipadMenu = $('#ipadSideMenu');
  const ipadHead = $('#ipadSideHead');
  const closeIpadMenu = () => {
    if (!ipadMenu || !ipadMoreBtn) return;
    ipadMenu.classList.remove('is-open');
    ipadMoreBtn.setAttribute('aria-expanded', 'false');
  };
  if (ipadMoreBtn && ipadMenu) {
    ipadMoreBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = !ipadMenu.classList.contains('is-open');
      ipadMenu.classList.toggle('is-open', open);
      ipadMoreBtn.setAttribute('aria-expanded', String(open));
    });
    ipadMenu.addEventListener('click', e => {
      const item = e.target.closest('[data-ipad-panel]');
      if (!item) return;
      closeIpadMenu();
      switchIpadPanel(item.dataset.ipadPanel);
    });
    document.addEventListener('click', e => {
      if (ipadMenu.classList.contains('is-open') && !e.target.closest('#ipadSideHead')) closeIpadMenu();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeIpadMenu(); });
  }
  window.addEventListener('hashchange', applyRoute);
  const sqBtn = $('#snsQuickBtn');
  if (sqBtn) sqBtn.addEventListener('click', () => go('sns'));

  // 움직임 토글
  $('#motionToggle').addEventListener('click', () => {
    state.motion = state.motion === 'on' ? 'off' : 'on';
    localStorage.setItem('office.motion', state.motion);
    applyMotion();
  });

  // 맵 오버레이 / 멤버 리스트
  $('#overlay').addEventListener('click', e => {
    const tag = e.target.closest('.tag');
    if (!tag) return;
    if (tag.dataset.member) {
      openRoom(tag.dataset.room);
      toast(`${memberById(tag.dataset.member).label} · ${memState(tag.dataset.member).status}`);
      return;
    }
    openRoom(tag.dataset.room);
  });
  $('#memberMiniList').addEventListener('click', e => {
    const row = e.target.closest('.mini-row');
    if (row) go('status');
  });
  $('#roomSheet').addEventListener('click', e => {
    const b = e.target.closest('[data-sheet]');
    if (!b) return;
    const act = b.dataset.sheet;
    if (act === 'close') { state.activeRoom = null; $('#roomSheet').hidden = true; renderOverlay(); return; }
    if (act === 'chat') { go('chat', b.dataset.channel); return; }
    if (act === 'tasks') { go('tasks'); return; }
    if (act === 'status') { go('status'); }
  });

  // 상단 강제 새로고침
  $('#refreshBtn').addEventListener('click', async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.update()));
      }
    } catch {}
    location.replace(location.pathname + '?r=' + Date.now() + (location.hash || ''));
  });

  // 상단 알림 토글 (Web Push / iOS PWA 포함)
  const VAPID_PUBLIC_KEY = 'BMtNQU3hh_2EJkE9NYcdz74u8CrwjwPkShdfS4mp7KvDGU3mv7fdJLu-or18wkSyL9jAe4IGMkKYWiZ1Uaz5mVA';
  const urlB64ToUint8 = (b64) => {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };
  const subIdFromEndpoint = (ep) => {
    let h = 2166136261;
    for (let i = 0; i < ep.length; i++) {
      h ^= ep.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'sub_' + (h >>> 0).toString(36);
  };
  const isIosBrowser = () => /iP(hone|ad|od)/.test(navigator.userAgent);
  const isStandalone = () => Boolean(window.navigator.standalone || window.matchMedia('(display-mode: standalone)').matches);

  async function ensureWebPushSubscribed(silent) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      if (!silent && isIosBrowser() && !isStandalone()) {
        toast('아이폰은 사파리 공유(□↑) → "홈 화면에 추가"로 연 뒤 알림을 켜주세요');
      }
      return false;
    }
    if ('Notification' in window) {
      let perm = Notification.permission;
      if (perm === 'default' && !silent) {
        try { perm = await Notification.requestPermission(); } catch {}
      }
      if (perm !== 'granted') {
        if (!silent) toast('알림 권한이 허용되지 않았습니다. 기기 설정에서 허용해 주세요');
        return false;
      }
    }
    try {
      const reg = await navigator.serviceWorker.register('./sw.js?v159.2');
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8(VAPID_PUBLIC_KEY),
        });
      }
      const json = sub.toJSON();
      if (json && json.endpoint && json.keys && store) {
        const key = subIdFromEndpoint(json.endpoint);
        await store.set(`pushSubs/${key}`, {
          endpoint: json.endpoint,
          keys: json.keys,
          sender: state.sender || 'daejangnim',
          uid: state.uid || '',
          ua: navigator.userAgent.slice(0, 120),
          updatedAt: Date.now(),
        });
      }
      return true;
    } catch (err) {
      if (!silent) toast('푸시 등록 실패: ' + (err && err.message ? err.message : '오류'));
      return false;
    }
  }

  async function unsubscribeWebPush() {
    try {
      if (!('serviceWorker' in navigator)) return;
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && (await reg.pushManager.getSubscription());
      if (sub) {
        const key = subIdFromEndpoint(sub.endpoint);
        await sub.unsubscribe();
        if (store) await store.remove(`pushSubs/${key}`);
      }
    } catch {}
  }

  renderNotifyBtn();
  if (state.notify && 'Notification' in window && Notification.permission === 'granted') {
    ensureWebPushSubscribed(true);
  }
  $('#notifyBtn').addEventListener('click', async () => {
    const next = !state.notify;
    if (next) {
      const ok = await ensureWebPushSubscribed(false);
      state.notify = true;
      localStorage.setItem('office.notify', 'on');
      renderNotifyBtn();
      playChime();
      if (ok) {
        toast('🔔 아이폰/웹 푸시 알림을 켰습니다');
      } else if (!(isIosBrowser() && !isStandalone())) {
        toast('🔔 앱 내 알림을 켰습니다');
      }
    } else {
      await unsubscribeWebPush();
      state.notify = false;
      localStorage.setItem('office.notify', 'off');
      renderNotifyBtn();
      toast('🔕 알림을 껐습니다');
    }
  });

  // 상단 상황판 점프 & 말풍선 원클릭 작업등록
  $('#chanTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-chan]');
    if (btn && CHANNELS[btn.dataset.chan]) go('chat', btn.dataset.chan);
  });

  const hudEl = $('#chatHud');
  if (hudEl) hudEl.addEventListener('click', e => {
    const b = e.target.closest('[data-hud]');
    if (b) go(b.dataset.hud);
  });
  $('#chatList').addEventListener('click', async e => {
    const b = e.target.closest('[data-to-task]');
    if (!b || !store) return;
    const msg = (state.messages[state.channel] || []).find(m => m.id === b.dataset.toTask);
    if (!msg) return;
    const raw = msg.text.replace(/^(@[가-힣A-Za-z0-9_]+\s*)+/, '').trim() || msg.text.trim();
    const title = raw.length > 56 ? raw.slice(0, 56) + '…' : raw;
    const mentioned = ASSISTANTS.find(a => msg.text.includes('@' + a.label));
    const assignee = mentioned ? mentioned.id : (msg.senderId !== 'daejangnim' ? msg.senderId : 'staff4');
    try {
      await store.push('tasks', { title, assignee, status: 'waiting', ts: Date.now() });
      renderChatHud();
      toast(`📋 작업실에 등록했습니다 (${memberById(assignee).label})`);
    } catch {
      toast('작업 등록 실패');
    }
  });

  // 멘션
  $('#mentionRow').addEventListener('click', e => {
    const b = e.target.closest('.mention');
    if (!b) return;
    const input = $('#msgInput');
    const cur = getMsgText(input);
    input.textContent = cur + (cur && !cur.endsWith(' ') ? ' ' : '') + b.dataset.mention + ' ';
    input.focus();
    const sel = window.getSelection();
    if (sel) { sel.selectAllChildren(input); sel.collapseToEnd(); }
    autoGrow(input);
  });

  // 입력/전송
  const input = $('#msgInput');
  // iOS 구버전 Safari가 plaintext-only를 해석하지 못하면 편집 불가가 되므로 true로 대체합니다(붙여넣기는 평문으로 정리)
  if (input.getAttribute('contenteditable') === 'plaintext-only' && !input.isContentEditable) {
    input.setAttribute('contenteditable', 'true');
  }
  const mentionPop = $('#mentionPop');
  const mentionState = { open: false, items: [], activeIdx: 0, query: '' };
  function getTextBeforeCaret(el) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return getMsgText(el);
    const range = sel.getRangeAt(0).cloneRange();
    range.selectNodeContents(el);
    range.setEnd(sel.anchorNode, sel.anchorOffset);
    return (range.toString() || '').replace(/\u00a0/g, ' ');
  }
  function closeMentionPop() {
    mentionState.open = false;
    mentionState.items = [];
    mentionState.activeIdx = 0;
    mentionState.query = '';
    if (mentionPop) {
      mentionPop.hidden = true;
      mentionPop.innerHTML = '';
    }
  }
  function renderMentionPop() {
    if (!mentionPop) return;
    if (!mentionState.open || !mentionState.items.length) {
      closeMentionPop();
      return;
    }
    mentionPop.innerHTML = mentionState.items.map((m, i) => `
      <button type="button" class="mention-item ${i === mentionState.activeIdx ? 'is-active' : ''}" role="option" aria-selected="${i === mentionState.activeIdx}" data-mention-idx="${i}">
        <span class="mention-emoji">${esc(m.emoji)}</span>
        <span class="mention-meta">
          <span class="mention-name">@${esc(m.label)}</span>
          <span class="mention-role">${esc(m.role)}</span>
        </span>
      </button>
    `).join('');
    mentionPop.hidden = false;
    const activeEl = mentionPop.querySelector('.mention-item.is-active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  }
  function updateMentionPop() {
    const before = getTextBeforeCaret(input);
    const m = before.match(/(?:^|[\s\n])@([^\s@]*)$/);
    if (!m) { closeMentionPop(); return; }
    const q = (m[1] || '').trim().toLowerCase();
    const MENTION_PRIORITY = { maeng: 0, daeng: 1, staff4: 2, staff5: 3, staff6: 4, staff7: 5, jigo: 6, keugo: 7, gu: 8 };
    const list = MEMBERS
      .filter(mem => mem.active !== false && mem.id !== 'daejangnim')
      .filter(mem => {
        if (!q) return true;
        return (mem.label || '').toLowerCase().includes(q)
          || (mem.name || '').toLowerCase().includes(q)
          || (mem.role || '').toLowerCase().includes(q);
      })
      .sort((a, b) => (MENTION_PRIORITY[a.id] ?? 99) - (MENTION_PRIORITY[b.id] ?? 99));
    if (!list.length) { closeMentionPop(); return; }
    mentionState.open = true;
    mentionState.items = list;
    mentionState.query = m[1] || '';
    if (mentionState.activeIdx >= list.length) mentionState.activeIdx = 0;
    renderMentionPop();
  }
  function selectMention(mem) {
    if (!mem) return;
    const insertTxt = `@${mem.label} `;
    const sel = window.getSelection();
    let replaced = false;
    if (sel && sel.rangeCount && input.contains(sel.anchorNode)) {
      const node = sel.anchorNode;
      const offset = sel.anchorOffset;
      if (node.nodeType === Node.TEXT_NODE) {
        const sub = node.textContent.slice(0, offset);
        const atPos = sub.lastIndexOf('@');
        if (atPos !== -1) {
          const r = document.createRange();
          r.setStart(node, atPos);
          r.setEnd(node, offset);
          sel.removeAllRanges();
          sel.addRange(r);
          if (document.execCommand && document.execCommand('insertText', false, insertTxt)) {
            replaced = true;
          }
        }
      }
    }
    if (!replaced) {
      const raw = getMsgText(input);
      input.textContent = raw.replace(/(^|[\s\n])@[^\s@]*$/, `$1${insertTxt}`);
      placeCaretAtEnd(input);
    }
    closeMentionPop();
    autoGrow(input);
    input.focus();
  }
  if (mentionPop) {
    mentionPop.addEventListener('mousedown', e => {
      const btn = e.target.closest('[data-mention-idx]');
      if (!btn) return;
      e.preventDefault();
      const idx = Number(btn.dataset.mentionIdx);
      selectMention(mentionState.items[idx]);
    });
  }
  input.addEventListener('input', () => {
    if (!getMsgText(input).replace(/\n/g, '').trim() && !input.querySelector('img')) input.innerHTML = '';
    autoGrow(input);
    updateMentionPop();
  });
  async function handleAttachFile(f) {
    if (!f) return;
    if (!Array.isArray(state.pendingAttaches)) state.pendingAttaches = [];
    if (f.size > MAX_FILE_BYTES) { toast('10MB가 넘는 파일은 첨부할 수 없어요 (큰 파일은 피클 채팅 이용)'); return; }
    try {
      if (f.type && f.type.startsWith('image/')) {
        const imgCount = state.pendingAttaches.filter(a => a.kind === 'image').length;
        if (imgCount >= 10) { toast('사진은 한 번에 최대 10장까지 첨부돼요'); return; }
        state.pendingAttaches.push(await compressImageFile(f));
      } else {
        if (f.size > 1.5 * 1024 * 1024) { toast('파일은 1.5MB 이하만 첨부돼요 (큰 파일은 피클 채팅 이용)'); return; }
        state.pendingAttaches.push(await readSmallFile(f));
      }
      renderAttachPreview();
      input.focus();
    } catch {
      toast('파일을 읽지 못했어요');
    }
  }
  async function extractInlineInputImages() {
    const imgs = Array.from(input.querySelectorAll('img'));
    if (!imgs.length) return false;
    for (const imgEl of imgs) {
      const src = imgEl.getAttribute('src') || '';
      imgEl.remove();
      if (!src) continue;
      try {
        const res = await fetch(src);
        const blob = await res.blob();
        const ext = (blob.type && blob.type.split('/')[1]) || 'png';
        const f = new File([blob], `pasted-${Date.now()}.${ext}`, { type: blob.type || 'image/png' });
        await handleAttachFile(f);
      } catch {
        toast('복사한 이미지를 불러오지 못했어요');
      }
    }
    if (!getMsgText(input).replace(/\n/g, '').trim()) input.innerHTML = '';
    autoGrow(input);
    return true;
  }
  input.addEventListener('paste', async e => {
    const dt = e.clipboardData || window.clipboardData;
    if (!dt) {
      setTimeout(() => { extractInlineInputImages(); }, 30);
      return;
    }
    const items = dt.items ? Array.from(dt.items) : [];
    const fileItems = items.filter(it => it.kind === 'file');
    const filesFromPaste = fileItems.length
      ? fileItems.map(it => it.getAsFile()).filter(Boolean)
      : (dt.files && dt.files.length ? Array.from(dt.files) : []);
    if (filesFromPaste.length) {
      e.preventDefault();
      for (const f of filesFromPaste) await handleAttachFile(f);
      return;
    }
    const html = dt.getData ? dt.getData('text/html') : '';
    const mImg = html && html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (mImg && mImg[1]) {
      e.preventDefault();
      try {
        const res = await fetch(mImg[1]);
        const blob = await res.blob();
        const ext = (blob.type && blob.type.split('/')[1]) || 'png';
        const f = new File([blob], `pasted-${Date.now()}.${ext}`, { type: blob.type || 'image/png' });
        await handleAttachFile(f);
        return;
      } catch {
        /* fallback to inline DOM extraction */
      }
    }
    const txt = dt.getData ? dt.getData('text/plain') : '';
    if (!txt) {
      setTimeout(() => { extractInlineInputImages(); }, 40);
      return;
    }
    e.preventDefault();
    insertPlainTextAtCaret(txt);
    if (!getMsgText(input).replace(/\n/g, '').trim()) input.innerHTML = '';
    autoGrow(input);
  });
  input.addEventListener('input', () => {
    if (input.querySelector('img')) extractInlineInputImages();
  });
  input.addEventListener('focus', () => {
    fitViewport();
    setTimeout(fitViewport, 60);
    setTimeout(fitViewport, 180);
    setTimeout(fitViewport, 350);
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== input) {
        closeMentionPop();
        document.body.classList.remove('kb-open');
        fitViewport();
      }
    }, 150);
  });
  input.addEventListener('keydown', e => {
    if (mentionState.open && mentionState.items.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        mentionState.activeIdx = (mentionState.activeIdx + 1) % mentionState.items.length;
        renderMentionPop();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        mentionState.activeIdx = (mentionState.activeIdx - 1 + mentionState.items.length) % mentionState.items.length;
        renderMentionPop();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        e.stopPropagation();
        selectMention(mentionState.items[mentionState.activeIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMentionPop();
        return;
      }
    }
    const isIpad = /iPad/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isDesktopOrIpad = window.matchMedia('(pointer: fine)').matches || window.matchMedia('(any-pointer: fine)').matches || isIpad;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && isDesktopOrIpad) {
      e.preventDefault();
      sendMessage();
    }
  });
  $('#sendBtn').addEventListener('click', sendMessage);
  if ($('#attachBtn') && $('#fileInput')) {
    $('#attachBtn').addEventListener('click', () => $('#fileInput').click());
    $('#fileInput').addEventListener('change', async e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      for (const f of files) await handleAttachFile(f);
    });
  }
  const chatDropZone = $('#view-chat');
  const chatScroll = $('#chatScroll');
  const chatScrollBtn = $('#chatScrollBottom');
  if (chatScroll && chatScrollBtn) {
    chatScroll.addEventListener('scroll', updateScrollBottomBtn, { passive: true });
    chatScrollBtn.addEventListener('click', () => {
      chatScroll.scrollTo({ top: chatScroll.scrollHeight, behavior: 'smooth' });
    });
  }
  if (chatDropZone) {
    let dragDepth = 0;
    const hasFiles = e => e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files');
    chatDropZone.addEventListener('dragenter', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth += 1;
      chatDropZone.classList.add('is-dragover');
    });
    chatDropZone.addEventListener('dragover', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      chatDropZone.classList.add('is-dragover');
    });
    chatDropZone.addEventListener('dragleave', e => {
      if (!hasFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) chatDropZone.classList.remove('is-dragover');
    });
    chatDropZone.addEventListener('drop', async e => {
      e.preventDefault();
      dragDepth = 0;
      chatDropZone.classList.remove('is-dragover');
      const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      for (const f of files) await handleAttachFile(f);
    });
  }
  const chatListEl = $('#chatList');
  let lpTimer = null;
  let lpStart = null;
  chatListEl.addEventListener('touchstart', e => {
    const bubble = e.target.closest('.m-bubble');
    const msgEl = bubble && bubble.closest('[data-msg-id]');
    if (!msgEl || !msgEl.dataset.msgId || e.target.closest('a,button,.m-quote,textarea,input')) return;
    if (bubble && bubble.classList.contains('is-select-mode')) return; // 문장 선택 모드에서는 기본 선택을 방해하지 않는다
    const t = e.touches && e.touches[0];
    lpStart = t ? { x: t.clientX, y: t.clientY } : null;
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => {
      lpTimer = null;
      if (navigator.vibrate) try { navigator.vibrate(18); } catch {}
      openMsgActionMenu(msgEl.dataset.msgId);
    }, 420);
  }, { passive: true });
  chatListEl.addEventListener('touchmove', e => {
    if (!lpTimer || !lpStart) return;
    const t = e.touches && e.touches[0];
    if (t && (Math.abs(t.clientX - lpStart.x) > 12 || Math.abs(t.clientY - lpStart.y) > 12)) {
      clearTimeout(lpTimer); lpTimer = null;
    }
  }, { passive: true });
  chatListEl.addEventListener('touchend', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
  chatListEl.addEventListener('touchcancel', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
  chatListEl.addEventListener('contextmenu', e => {
    const bubble = e.target.closest('.m-bubble');
    const msgEl = bubble && bubble.closest('[data-msg-id]');
    if (!msgEl || !msgEl.dataset.msgId || e.target.closest('a')) return;
    if (bubble && bubble.classList.contains('is-select-mode')) return; // 문장 선택 모드: 브라우저 기본 선택·복사 허용
    e.preventDefault();
    clearTextSelection();
    openMsgActionMenu(msgEl.dataset.msgId);
  });
  chatListEl.addEventListener('click', e => {
    const linkEl = e.target.closest('a.m-link');
    if (linkEl) {
      e.preventDefault();
      const url = linkEl.getAttribute('href');
      if (!url) return;
      if (!window.confirm(`이동하시겠습니까?\n\n${url}`)) return;
      if (window.AndroidBridge && typeof window.AndroidBridge.openExternal === 'function') {
        window.AndroidBridge.openExternal(url);
      } else if (window.AndroidBridge) {
        window.location.href = url;
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    const editBtn = e.target.closest('[data-edit-id]');
    if (editBtn) {
      const msgId = editBtn.dataset.editId;
      const msgObj = (state.messages[state.channel] || []).find(x => x && x.id === msgId);
      const msgEl = chatListEl.querySelector(`[data-msg-id="${CSS.escape(msgId)}"]`);
      const bubble = msgEl && msgEl.querySelector('.m-bubble');
      if (msgObj && bubble && !bubble.querySelector('.m-edit-box')) {
        bubble.classList.add('is-editing');
        const box = document.createElement('div');
        box.className = 'm-edit-box';
        const ta = document.createElement('textarea');
        ta.className = 'm-edit-input';
        ta.rows = Math.min(10, Math.max(3, String(msgObj.text || '').split('\n').length));
        ta.value = msgObj.text || '';
        const autoResize = () => {
          ta.style.height = 'auto';
          ta.style.height = Math.min(280, Math.max(72, ta.scrollHeight)) + 'px';
        };
        const acts = document.createElement('div');
        acts.className = 'm-edit-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn sm ghost';
        cancelBtn.textContent = '취소';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn sm primary';
        saveBtn.textContent = '저장';
        const closeEdit = () => {
          box.remove();
          bubble.classList.remove('is-editing');
        };
        cancelBtn.addEventListener('click', closeEdit);
        const doSave = async () => {
          const next = ta.value.trim();
          if (!next) { toast('내용을 입력해 주세요'); return; }
          saveBtn.disabled = true;
          try {
            await store.update(`channels/${state.channel}/messages/${msgId}`, { text: next, editedAt: Date.now() });
            closeEdit();
            toast('글을 수정했어요');
          } catch (err) {
            toast('수정 실패: ' + (err && err.message ? err.message : '오류'));
            saveBtn.disabled = false;
          }
        };
        saveBtn.addEventListener('click', doSave);
        ta.addEventListener('input', autoResize);
        ta.addEventListener('keydown', (ev) => {
          if (ev.key === 'Escape') { ev.preventDefault(); closeEdit(); }
          if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); doSave(); }
        });
        acts.append(cancelBtn, saveBtn);
        box.append(ta, acts);
        bubble.appendChild(box);
        autoResize();
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
      return;
    }
    const replyBtn = e.target.closest('[data-reply-id]');
    if (replyBtn) {
      setReplyTarget(replyBtn.dataset.replyId);
      return;
    }
    const jump = e.target.closest('[data-jump-id]');
    if (jump) {
      const target = chatListEl.querySelector(`[data-msg-id="${CSS.escape(jump.dataset.jumpId)}"]`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.remove('is-highlight');
        void target.offsetWidth;
        target.classList.add('is-highlight');
        setTimeout(() => target.classList.remove('is-highlight'), 1400);
      }
      return;
    }
    const attEl = e.target.closest('[data-attach-id]');
    if (attEl) {
      e.preventDefault();
      const id = attEl.dataset.attachId;
      const name = attEl.dataset.attachName || '첨부 파일';
      const cached = fileCache.get(id);
      if (cached && cached.data) { downloadFileBody(cached.data, name); return; }
      toast('첨부 파일을 불러오는 중…');
      loadFileBody(id).then(rec => {
        if (rec && rec.data) downloadFileBody(rec.data, name);
        else toast('첨부 파일을 불러오지 못했어요');
      });
      return;
    }
    const img = e.target.closest('.m-img');
    if (img && $('#imgModal') && $('#imgModalSrc')) {
      const openModal = () => {
        if (!img.src) return;
        $('#imgModalSrc').src = img.src;
        $('#imgModal').hidden = false;
      };
      if (img.dataset.photoId && !img.dataset.loaded) {
        loadFileBody(img.dataset.photoId).then(rec => {
          if (rec && rec.data) {
            img.src = rec.data;
            img.dataset.loaded = '1';
            img.classList.remove('is-lazy');
            openModal();
          } else {
            toast('사진을 불러오지 못했어요');
          }
        });
        return;
      }
      openModal();
    }
  });
  if ($('#imgModal')) {
    $('#imgModal').addEventListener('click', e => {
      if (e.target.id === 'imgModal' || e.target.closest('#imgModalClose')) {
        $('#imgModal').hidden = true;
      }
    });
  }

  // 작업실
  const taskCatTabs = $('#taskCatTabs');
  if (taskCatTabs) {
    taskCatTabs.addEventListener('click', e => {
      const b = e.target.closest('[data-task-cat]');
      if (!b) return;
      state.taskCat = b.dataset.taskCat || 'all';
      renderTasks();
    });
  }
  $('#taskFormToggle').addEventListener('click', () => {
    $('#taskForm').hidden = !$('#taskForm').hidden;
    if (!$('#taskForm').hidden) {
      if ($('#taskCategory') && state.taskCat !== 'all') $('#taskCategory').value = state.taskCat;
      $('#taskTitle').focus();
    }
  });
  $('#taskCancel').addEventListener('click', () => { $('#taskForm').hidden = true; });
  $('#taskForm').addEventListener('submit', addTask);
  $('#kanban').addEventListener('click', e => {
    const b = e.target.closest('[data-task]');
    if (b) taskAction(b.dataset.task, b.dataset.act);
  });

  // 비서현황 (조직도 상태/방 연동 변경 — v158.1: 한도 소진 시 당직실 자동 이동 및 복귀 연동)
  $('#statusGrid').addEventListener('click', async e => {
    const s = e.target.closest('.sbtn');
    if (s && !s.disabled) {
      const mbId = s.dataset.member;
      const nextSt = s.dataset.status;
      const mb = memberById(mbId) || {};
      const curRoom = (state.members[mbId] || {}).room;
      const patch = { status: nextSt, lastSeen: Date.now() };
      const limPatch = {};

      if (nextSt === '한도 소진') {
        patch.room = 'lounge';
        limPatch.state = '퇴근';
        limPatch.updatedAt = Date.now();
      } else if (curRoom === 'lounge' && (nextSt === '대기 중' || nextSt === '작업 중' || nextSt === '자문 대기' || nextSt === '재실')) {
        patch.room = mb.defaultRoom || (mb.advisor ? 'meeting' : mb.chief ? 'command' : 'work');
        limPatch.state = '출근';
        limPatch.updatedAt = Date.now();
      }

      await store.update(`members/${mbId}`, patch);
      if (Object.keys(limPatch).length) {
        store.update(`limits/${mbId}`, limPatch).catch(() => {});
      }
      toast(`${mb.label || mbId} → ${nextSt}`);
      return;
    }
    const r = e.target.closest('.rbtn');
    if (r) {
      const mbId = r.dataset.member;
      const targetRoom = r.dataset.roomSet;
      const mb = memberById(mbId) || {};
      const curSt = (state.members[mbId] || {}).status;
      const patch = { room: targetRoom, lastSeen: Date.now() };
      const limPatch = {};

      if (targetRoom === 'lounge' && curSt !== '한도 소진') {
        patch.status = '한도 소진';
        limPatch.state = '퇴근';
        limPatch.updatedAt = Date.now();
      } else if (targetRoom !== 'lounge' && curSt === '한도 소진') {
        patch.status = mb.defaultStatus || (mb.advisor ? '자문 대기' : mb.chief ? '재실' : '대기 중');
        limPatch.state = '출근';
        limPatch.updatedAt = Date.now();
      }

      await store.update(`members/${mbId}`, patch);
      if (Object.keys(limPatch).length) {
        store.update(`limits/${mbId}`, limPatch).catch(() => {});
      }
      toast(`${mb.label || mbId} → ${ROOMS[targetRoom].name}`);
    }
  });

  // 자동화 일정 — 담당자 필터 (타임라인 · 작업 진행상황 함께 필터링)
  const schedView = $('#view-schedule');
  if (schedView) {
    schedView.addEventListener('click', e => {
      const chip = e.target.closest('[data-sf]');
      if (!chip) return;
      const next = chip.dataset.sf || 'all';
      state.schedFilter = state.schedFilter === next && next !== 'all' ? 'all' : next;
      renderSchedule();
    });
  }

  // 자료함
  $('#libForm').addEventListener('submit', async e => {
    e.preventDefault();
    const title = $('#libTitle').value.trim();
    const url = $('#libUrl').value.trim();
    if (!title && !url) return;
    await store.push('library', { title: title || url, url, tag: '직접 추가', by: 'daejangnim', ts: Date.now() });
    $('#libTitle').value = '';
    $('#libUrl').value = '';
    toast('📚 자료함에 추가했습니다');
  });
  $('#libList').addEventListener('click', async e => {
    const b = e.target.closest('[data-lib-del]');
    if (!b) return;
    await store.remove(`library/${b.dataset.libDel}`);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && state.activeRoom) { state.activeRoom = null; $('#roomSheet').hidden = true; renderOverlay(); }
  });
}

function openRoom(room) {
  state.activeRoom = room;
  renderRoomSheet(room);
  renderOverlay();
  const sheet = $('#roomSheet');
  if (sheet.scrollIntoView) sheet.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* =========================================================
   시작
   ========================================================= */
function subscribe() {
  store.watch('members', v => {
    state.members = v || {};
    state.loaded = true;
    renderMap(); renderStatus(); renderChat();
    if (state.view === 'schedule') renderSchedule();
  });
  store.watch('tasks', v => { state.tasks = v || {}; renderTasks(); renderBriefing(); renderLastSeen(); refreshStatusSeen(); renderPcSched({ tasks: state.tasks, schedules: state.schedules }); if (state.view === 'schedule') renderSchedule(); });
  store.watch('library', v => { state.library = v || {}; renderLibrary(); renderLastSeen(); refreshStatusSeen(); });
  store.watch('snsStats', v => { state.snsStats = v || {}; renderSns(); });
  store.watch('schedules', v => { state.schedules = v || {}; refreshStatusSeen(); renderPcSched({ tasks: state.tasks, schedules: state.schedules }); });
  store.watch('heartbeat', v => { state.heartbeat = v || null; renderHeartbeat(); });
  store.watch('briefing', v => { state.briefing = v || null; renderBriefing(); });
  if (state.isOwner) {
    const loadSalesRest = async reason => {
      try {
        const u = authCtrl && authCtrl.getCurrentUser && authCtrl.getCurrentUser();
        if (u && u.getIdToken && FIREBASE_CONFIG.databaseURL) {
          const tok = await u.getIdToken();
          const r = await fetch(`${FIREBASE_CONFIG.databaseURL.replace(/\/$/, '')}/privateSales/golfzon.json?auth=${encodeURIComponent(tok)}`);
          if (r.ok) {
            const d = await r.json();
            if (d) { state.privateSales = d; state.privateSalesError = null; renderSales(); return; }
            state.privateSalesError = `REST empty (${reason})`;
          } else {
            state.privateSalesError = `HTTP ${r.status} (${reason})`;
          }
        } else {
          state.privateSalesError = `no auth (${reason})`;
        }
      } catch (fe) {
        state.privateSalesError = `${fe?.message || String(fe)} (${reason})`;
      }
      renderSales();
    };
    loadSalesRest('init');
    if (store.watchRoot) {
      store.watchRoot(
        'privateSales/golfzon',
        v => {
          if (v) { state.privateSales = v; state.privateSalesError = null; renderSales(); }
          else if (!state.privateSales) { loadSalesRest('watch-null'); }
        },
        err => {
          loadSalesRest(err ? (err.code || err.message || 'watch-err') : 'watch-err');
        }
      );
    }
  }
  setInterval(renderHeartbeat, 30000);
  // 좌측 조직도의 '3분 전 응답' 같은 경과 시간을 1분마다 새로 고칩니다
  setInterval(() => { if (isPcWide()) renderPcRosterNow(); }, 60000);
  Object.keys(CHANNELS).forEach(ch => {
    store.watch(`channels/${ch}/messages`, v => onMessages(ch, v), null, { limit: MSG_LIMIT });
  });
  if (store.watchConnection) {
    store.watchConnection(ok => { state.connected = ok; updateConnPill(); });
  }
}

/* 모바일 키보드가 올라와도 입력창이 가려지지 않게 화면 높이를 맞춥니다 */
function fitViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  const top = vv ? vv.offsetTop : 0;
  document.documentElement.style.setProperty('--app-h', Math.round(h) + 'px');
  document.documentElement.style.setProperty('--app-top', Math.round(top) + 'px');
  const isTouchDevice = !window.matchMedia('(pointer: fine)').matches;
  const kb = isTouchDevice && vv && window.innerHeight && vv.height < window.innerHeight - 110;
  const wasKb = document.body.classList.contains('kb-open');
  document.body.classList.toggle('kb-open', !!kb);
  if (kb) {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    if (!wasKb) {
      const sc = $('#chatScroll');
      if (sc) requestAnimationFrame(() => { sc.scrollTop = sc.scrollHeight; });
    }
  }
}

let authCtrl = null;

function authErrMsg(err) {
  const code = (err && err.code) || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return '이메일 또는 비밀번호가 맞지 않아요';
  }
  if (code === 'auth/invalid-email') return '이메일 형식을 확인해 주세요';
  if (code === 'auth/too-many-requests') return '시도가 너무 많아요. 잠시 후 다시 시도해 주세요';
  if (code === 'auth/network-request-failed') return '네트워크 연결을 확인해 주세요';
  return '로그인에 실패했어요. 다시 확인해 주세요';
}

async function ensureUnlocked() {
  const appRoot = $('#appRoot');
  const gate = $('#lockGate');
  const logoutBtn = $('#logoutBtn');
  try {
    authCtrl = await initAuth(FIREBASE_CONFIG);
  } catch (e) {
    console.warn('[auth] init failed', e);
  }
  if (!authCtrl || !gate) {
    if (appRoot) appRoot.hidden = false;
    return;
  }

  const existing = await authCtrl.waitForUser();
  if (existing) {
    gate.hidden = true;
    if (appRoot) appRoot.hidden = false;
    if (logoutBtn) logoutBtn.hidden = false;
    return;
  }

  gate.hidden = false;
  if (appRoot) appRoot.hidden = true;
  const emailInput = $('#authEmail');
  const pwInput = $('#authPassword');
  const submitBtn = $('#lockSubmitBtn');
  const err = $('#lockErr');
  const form = $('#lockForm');
  const card = form.closest('.lock-card');
  setTimeout(() => pwInput && pwInput.focus(), 60);

  return new Promise(resolve => {
    let busy = false;
    async function trySignIn() {
      if (busy) return;
      const email = (emailInput && emailInput.value || '').trim();
      const pw = (pwInput && pwInput.value) || '';
      if (!email || !pw) {
        err.textContent = '이메일과 비밀번호를 모두 입력해 주세요';
        return;
      }
      busy = true;
      err.textContent = '';
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '로그인 중...'; }
      try {
        await authCtrl.signIn(email, pw);
        gate.hidden = true;
        if (appRoot) appRoot.hidden = false;
        if (logoutBtn) logoutBtn.hidden = false;
        resolve();
      } catch (e) {
        err.textContent = authErrMsg(e);
        if (pwInput) { pwInput.value = ''; pwInput.focus(); }
        if (card) {
          card.classList.remove('is-shake');
          void card.offsetWidth;
          card.classList.add('is-shake');
        }
      } finally {
        busy = false;
        if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '로그인'; }
      }
    }
    if (pwInput) pwInput.addEventListener('input', () => { err.textContent = ''; });
    if (emailInput) emailInput.addEventListener('input', () => { err.textContent = ''; });
    form.addEventListener('submit', e => {
      e.preventDefault();
      trySignIn();
    });
  });
}

async function boot() {
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
    fitViewport();
  }
  await ensureUnlocked();
  try {
    const u = authCtrl && await authCtrl.waitForUser();
    state.isOwner = Boolean(u && u.uid === OWNER_UID);
    document.querySelectorAll('[data-view="sales"], #view-sales').forEach(el => {
      el.hidden = !state.isOwner;
    });
    if (window.AndroidBridge && typeof window.AndroidBridge.onAuth === 'function' && u && u.refreshToken) {
      window.AndroidBridge.onAuth(u.refreshToken, FIREBASE_CONFIG.apiKey || '', FIREBASE_CONFIG.databaseURL || '');
    }
  } catch (e) { console.warn('[bridge] onAuth', e); }
  const savedMotion = localStorage.getItem('office.motion');
  if (savedMotion === 'off' || savedMotion === 'on') state.motion = savedMotion;
  applyMotion();

  renderSenderChips();
  fillAssigneeOptions();
  renderMap();
  renderChat();
  wire();
  const connPill = $('#connPill');
  const onViewportChange = () => {
    renderOverlay();
    scheduleFit();
    if (syncIpadMode()) applyRoute();
  };
  window.addEventListener('resize', onViewportChange);
  window.addEventListener('orientationchange', onViewportChange);
  if (window.matchMedia) {
    const orientMq = window.matchMedia('(orientation: landscape)');
    if (orientMq.addEventListener) orientMq.addEventListener('change', onViewportChange);
  }
  syncIpadMode();
  if (connPill && authCtrl) {
    connPill.addEventListener('click', async () => {
      if (!confirm('비서실에서 로그아웃하시겠어요?')) return;
      try { await authCtrl.signOut(); } catch (e) { console.warn('[auth] signOut', e); }
      try { if (window.AndroidBridge && typeof window.AndroidBridge.onSignOut === 'function') window.AndroidBridge.onSignOut(); } catch {}
      location.reload();
    });
  }
  updateConnPill();

  try {
    store = await createStore(FIREBASE_CONFIG);
    state.storeMode = store.mode;
    updateConnPill();
    subscribe();
    applyRoute();
  } catch (e) {
    console.error('[boot] store failed', e);
    state.storeMode = 'local';
    updateConnPill();
    toast('데이터 연결에 문제가 있어요');
  }
}

boot();
