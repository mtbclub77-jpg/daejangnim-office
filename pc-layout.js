/* =========================================================
   pc-layout.js — PC 3단 레이아웃(1280px+) 전용 좌표·아바타·패널 렌더러
   ========================================================= */

/* v156 배치 순서 — 대표실 → 사무실(비서진 6인) → 임원실(고문·이사 3인) → 당직실 */
export const PC_COORDS = {
  command: { label: [11.7, 12.6], anchor: [11.7, 52], slots: [[11.7, 52]], owners: ['daejangnim'] },
  work:    { label: [41.7, 12.6], anchor: [41.7, 60], slots: [[29.2, 45.3], [41.7, 45.3], [54.2, 45.3], [29.2, 74.1], [41.7, 74.1], [54.2, 74.1]], owners: ['maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7'] },
  meeting: { label: [73.2, 12.6], anchor: [71.75, 70], slots: [[65.8, 70], [71.75, 70], [77.7, 70]], owners: ['jigo', 'keugo', 'gu'] },
  lounge:  { label: [92, 12.6], anchor: [92, 60], slots: [[92, 60]] },
};

const AVA_PALETTE = {
  daejangnim: { bg: '#1e3a5f', ring: '#a855f7', hair: '#0f172a', shirt: '#1d4ed8', badge: '👑' },
  maeng:      { bg: '#172e4d', ring: '#60a5fa', hair: '#1e293b', shirt: '#2563eb', badge: '' },
  daeng:      { bg: '#2b2a3d', ring: '#f59e0b', hair: '#334155', shirt: '#d97706', badge: '' },
  staff4:     { bg: '#13313b', ring: '#34d399', hair: '#0f172a', shirt: '#0d9488', badge: '' },
  staff5:     { bg: '#1e1b24', ring: '#ef4444', hair: '#0f172a', shirt: '#b91c1c', badge: '' },
  staff6:     { bg: '#0f2e2b', ring: '#14b8a6', hair: '#0f172a', shirt: '#0f766e', badge: '' },
  staff7:     { bg: '#251f3d', ring: '#8b5cf6', hair: '#1e293b', shirt: '#6d28d9', badge: '' },
  jigo:       { bg: '#1a2842', ring: '#7dd3fc', hair: '#334155', shirt: '#0284c7', badge: '' },
  keugo:      { bg: '#21293d', ring: '#94a3b8', hair: '#475569', shirt: '#475569', badge: '' },
  gu:         { bg: '#192c3e', ring: '#38bdf8', hair: '#1e293b', shirt: '#0369a1', badge: '' },
};

const AVATAR_IDS = new Set(['daejangnim', 'maeng', 'daeng', 'staff4', 'staff5', 'staff6', 'staff7', 'gu', 'jigo', 'keugo']);

/* 아바타 사진이 없으면(신규 합류 등) 이모지로 바꿔 그립니다 */
function pcAvaFallback(img) {
  const emoji = img.getAttribute('data-ava-emoji') || '🙂';
  const span = document.createElement('span');
  span.className = 'ava-emo';
  span.textContent = emoji;
  const size = Number(img.getAttribute('width')) || 40;
  const style = img.getAttribute('style');
  const base = style ? style.replace(/object-fit:[^;]+;?/g, '').replace(/border-radius:[^;]+;?/g, '') : '';
  span.setAttribute('style', base + ';display:grid;place-items:center;border-radius:6px;font-size:' + Math.max(12, Math.round(size * 0.6)) + 'px;');
  if (img.parentNode) img.parentNode.replaceChild(span, img);
}
if (typeof window !== 'undefined') window.pcAvaFallback = pcAvaFallback;

/* 멤버 프로필 아바타 이미지(없으면 SVG 폴백) */
export function avatarSvg(member, size = 40) {
  const id = (member && member.id) || 'staff4';
  const p = AVA_PALETTE[id] || { bg: '#1e293b', ring: '#64748b', hair: '#0f172a', shirt: '#334155', badge: '' };
  const s = Number(size) || 40;
  if (AVATAR_IDS.has(id)) {
    const label = esc((member && member.label) || id);
    return `<img class="pc-ava-img" src="./assets/avatars/${id}.png?v159.2" alt="${label}" width="${s}" height="${s}" data-ava-emoji="${esc((member && member.emoji) || '🙂')}" style="width:${s}px;height:${s}px;border-radius:6px;object-fit:cover;border:2px solid ${p.ring};background:${p.bg};display:block;" onerror="pcAvaFallback(this)">`;
  }
  return `<svg width="${s}" height="${s}" viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="${p.bg}" stroke="${p.ring}" stroke-width="1.6"/>
    <path d="M9 34c1.5-6.2 6-9.5 11-9.5s9.5 3.3 11 9.5" fill="${p.shirt}"/>
    <circle cx="20" cy="17" r="6.4" fill="#f1d2b6"/>
    <path d="M13.5 16.5c0-4.2 3-7 6.5-7s6.5 2.8 6.5 7c-1.4-2-3.6-2.8-6.5-2.8s-5.1.8-6.5 2.8z" fill="${p.hair}"/>
    <circle cx="17.8" cy="17.4" r="0.9" fill="#0f172a"/>
    <circle cx="22.2" cy="17.4" r="0.9" fill="#0f172a"/>
    <path d="M18.2 20.2c1.1.9 2.5.9 3.6 0" fill="none" stroke="#9a6b52" stroke-width="1.1" stroke-linecap="round"/>
  </svg>`;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

function statusBadgeCls(st, active, chief) {
  if (chief) return 'is-on';
  if (!active) return 'is-off';
  if (st === '작업 중') return 'is-busy';
  if (st === '한도 소진') return 'is-off';
  if (st === '자문 대기') return 'is-adv';
  return 'is-on';
}

/* 경과 시간 표기 — '방금', '3분 전', '1시간 전', '2일 전' */
function agoText(ts, now) {
  const d = Math.max(0, now - ts);
  if (d < 60 * 1000) return '방금';
  if (d < 60 * 60 * 1000) return `${Math.floor(d / 60000)}분 전`;
  if (d < 24 * 60 * 60 * 1000) return `${Math.floor(d / 3600000)}시간 전`;
  return `${Math.floor(d / 86400000)}일 전`;
}

/* 비서 카드용 최근 응답 시간 — lastResponseAt 우선, 없으면 lastPollAt으로 '확인' 보조 표기 */
function respInfo(st, now) {
  const s = st || {};
  const resp = Number(s.lastResponseAt) || 0;
  const poll = Number(s.lastPollAt) || 0;
  const ts = resp || poll;
  if (!ts) return null;
  const stale = s.status !== '한도 소진' && (now - ts) > 11 * 60 * 1000;
  return {
    text: `${agoText(ts, now)} ${resp ? '응답' : '확인'}`,
    kind: resp ? 'resp' : 'poll',
    stale,
    ts,
  };
}

function absTime(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function renderPcRoster({ MEMBERS, memState, ROOMS, onSelectMember }) {
  const host = document.getElementById('pc-roster');
  if (!host) return;

  const activeMembers = MEMBERS.filter(m => m.active);
  const chief = activeMembers.filter(m => m.chief);
  const staff = activeMembers.filter(m => !m.chief && !m.advisor);
  const advisors = activeMembers.filter(m => m.advisor);
  const seats = MEMBERS.filter(m => !m.active);
  const workingCount = staff.filter(m => memState(m.id).status === '작업 중').length;

  const card = m => {
    const st = memState(m.id);
    const room = (ROOMS[st.room] && ROOMS[st.room].name) || '사무실';
    const label = m.chief ? '총괄' : st.status;
    const cls = statusBadgeCls(st.status, m.active, m.chief);
    const task = st.currentTask ? esc(st.currentTask) : `${esc(room)} · ${esc(m.role || '')}`;
    const isStaff = !m.chief && !m.advisor;
    const resp = isStaff ? respInfo(st, Date.now()) : null;
    const respCls = resp ? ['pc-member-resp', resp.kind === 'poll' ? 'is-poll' : '', resp.stale ? 'is-stale' : ''].filter(Boolean).join(' ') : '';
    return `<button class="pc-member-card" type="button" data-pc-member="${esc(m.id)}" title="${esc(m.label)} 멘션">
      <span class="pc-member-ava">${avatarSvg(m, 40)}</span>
      <span class="pc-member-info">
        <span class="pc-member-top">
          <span class="pc-member-name">${m.chief ? '👑 ' : ''}${esc(m.label)}</span>
          <span class="pc-badge ${cls}">${esc(label)}</span>
        </span>
        <span class="pc-member-role">${esc(room)} · ${esc(m.role || '')}</span>
        ${resp ? `<span class="${respCls}" title="${esc(absTime(resp.ts))} ${resp.kind === 'resp' ? '응답' : '폴링 확인'}">${resp.kind === 'resp' ? '💬' : '👀'} ${esc(resp.text)}</span>` : ''}
        ${st.currentTask ? `<span class="pc-member-task">${task}</span>` : ''}
      </span>
    </button>`;
  };

  host.innerHTML = `
    <div class="pc-panel-head">
      <span class="pc-panel-title">🏢 비서실 조직</span>
      <span class="pc-panel-sub">작업 중 ${workingCount}명</span>
    </div>
    <div class="pc-sec-label">대표</div>
    ${chief.map(card).join('')}
    <div class="pc-sec-label">비서진 (${staff.length}인)</div>
    ${staff.map(card).join('')}
    <div class="pc-sec-label">고문 · 이사</div>
    ${advisors.map(card).join('')}
    ${seats.length ? `<div class="pc-sec-label">빈자리 (${seats.length})</div>` + seats.map(card).join('') : ''}
  `;

  if (typeof onSelectMember === 'function') {
    host.querySelectorAll('[data-pc-member]').forEach(btn => {
      btn.addEventListener('click', () => onSelectMember(btn.getAttribute('data-pc-member')));
    });
  }
}

const OWNER_LABELS = {
  daejangnim: '대장님',
  maeng: '맹대리',
  daeng: '댕주임',
  staff4: '밍사원',
  staff5: '알인턴',
  staff6: '쪼사원',
  staff7: '든주임',
  jigo: '지고문',
  keugo: '클고문',
  gu: '잼이사',
};

export function renderPcSched({ tasks, schedules }) {
  const host = document.getElementById('pc-sched');
  if (!host) return;

  const items = [];
  const todayStr = new Date().toISOString().slice(0, 10);

  // 1) 노션 업무·부수입·패치 작업 중 미완료 건 (개인 일정 제외)
  Object.entries(tasks || {}).forEach(([, t]) => {
    if (!t || t.status === 'done') return;
    if (t.category === 'personal') return;
    const due = String(t.due || t.dueDate || '').trim();
    const isDoing = t.status === 'doing';
    const isApproval = Boolean(t.needsApproval);
    if (!due && !isDoing && !isApproval && t.priority !== 'high') return;
    const catLabel = t.category === 'work' ? '💼 업무' : (t.category === 'sns' ? '💰 부수입' : '🛠️ 패치');
    const isDate = /^\d{4}-\d{2}-\d{2}/.test(due);
    const soon = isDate ? due.slice(0, 10) <= todayStr : isDoing;
    const dateText = isDate ? due.slice(5, 10) : (due || (isApproval ? '결재필요' : '진행 중'));
    const assignee = t.assigneeName || OWNER_LABELS[t.assignee] || '';
    items.push({
      sortKey: (isDate ? '1-' + due.slice(0, 10) : (isApproval ? '2-' : '3-')) + (isDoing ? '0' : '1'),
      dateText,
      soon: Boolean(soon || isApproval),
      title: t.title || '(제목 없음)',
      meta: [catLabel, t.vendor || '', assignee].filter(Boolean),
    });
  });

  // 2) 비서실 정기 루틴 (schedules는 { id: string[] } 또는 객체 형태 모두 지원)
  Object.entries(schedules || {}).forEach(([id, val]) => {
    if (!val) return;
    const owner = OWNER_LABELS[id] || id;
    if (Array.isArray(val)) {
      val.forEach((raw, idx) => {
        const line = String(raw || '').trim();
        if (!line || line.includes('상시 임원실 대기') || line.includes('상시 자문 대기')) return;
        const m = line.match(/^((?:매일|매주\s*[월화수목금토일]|[월화수목금토일]|5분마다)\s*(?:\d{1,2}:\d{2}(?:\s*·\s*\d{1,2}:\d{2})*)?)\s*(.+)$/);
        const timeStr = m ? m[1].trim() : '정기';
        const titleStr = m ? m[2].trim() : line;
        items.push({
          sortKey: '8-' + id + '-' + idx,
          dateText: timeStr.replace(/^매일\s*/, '').slice(0, 12),
          soon: false,
          title: titleStr,
          meta: ['⏰ 루틴', owner],
        });
      });
      return;
    }
    if (typeof val === 'object' && !val.paused) {
      items.push({
        sortKey: '8-' + String(val.time || id),
        dateText: val.time || '정기',
        soon: false,
        title: val.title || owner,
        meta: ['⏰ 루틴', val.owner || owner].filter(Boolean),
      });
    }
  });

  items.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const shown = items.slice(0, 12);

  host.innerHTML = `
    <div class="pc-panel-head">
      <span class="pc-panel-title">📅 업무 · 일정 브리핑</span>
      <button class="pc-sns-pill" type="button" id="pcSnsBtn">📊 SNS 수익화</button>
    </div>
    <div class="pc-sched-list">
      ${shown.length ? shown.map(it => `
        <div class="pc-sched-item">
          <span class="pc-sched-date ${it.soon ? 'is-soon' : ''}">${esc(it.dateText)}</span>
          <div class="pc-sched-body">
            <div class="pc-sched-title" title="${esc(it.title)}">${esc(it.title)}</div>
            ${it.meta.length ? `<div class="pc-sched-meta">${it.meta.map(m => `<span>${esc(m)}</span>`).join('')}</div>` : ''}
          </div>
        </div>
      `).join('') : '<div class="pc-sched-empty">표시할 예정 일정이 없습니다.</div>'}
    </div>
  `;
  const snsBtn = host.querySelector('#pcSnsBtn');
  if (snsBtn) snsBtn.addEventListener('click', () => { location.hash = '#sns'; });
}
