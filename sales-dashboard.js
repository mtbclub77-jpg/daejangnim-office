/* =========================================================
   sales-dashboard.js — 대장님 전용 회사 매출 KPI 뷰 (/privateSales/golfzon)
   - OWNER_UID(Dn2QuQ2arhceC2vmUWqYPNgAJRt1) 로그인 시에만 노출·구독
   - 소스 내 실제 수치 하드코딩 금지
   ========================================================= */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function fmtMoney(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  if (Math.abs(n) >= 100000000) {
    return (n / 100000000).toFixed(2).replace(/\.00$/, '') + '억';
  }
  if (Math.abs(n) >= 10000) {
    return Math.round(n / 10000).toLocaleString('ko-KR') + '만';
  }
  return n.toLocaleString('ko-KR') + '원';
}

function fmtNum(v, unit = '') {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('ko-KR') + unit;
}

function fmtRate(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toFixed(1).replace(/\.0$/, '') + '%';
}

function agoText(ts) {
  const t = Number(ts) || 0;
  if (!t) return '갱신 기록 없음';
  const diff = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (diff < 1) return '방금 갱신';
  if (diff < 60) return `${diff}분 전 갱신`;
  const h = Math.floor(diff / 60);
  if (h < 24) return `${h}시간 전 갱신`;
  return `${Math.floor(h / 24)}일 전 갱신`;
}

export function renderSalesDashboard({ host, data }) {
  if (!host) return;
  if (!data || typeof data !== 'object') {
    host.innerHTML = `
      <div class="sec-head">
        <h2>⛳ 회사 매출 <span class="sales-lock-badge">🔒 대장님 전용</span></h2>
      </div>
      <div class="card notice">
        <b>/privateSales/golfzon</b> 보안 경로가 연결되었습니다.<br>
        맹대리님 측에서 RTDB Rules 잠금 및 실 데이터 입력을 마치면 이 화면에 5초 KPI 요약과 최근 7일 추이가 바로 표시됩니다.
      </div>`;
    return;
  }

  const kpi = data.kpi || {};
  const monthLabel = data.monthLabel || '당월';
  const baseDate = data.baseDate || '-';
  const monthRate = Number(kpi.monthRate) || 0;
  const yearRate = Number(kpi.yearRate) || 0;
  const monthGap = (Number(kpi.monthTarget) || 0) - (Number(kpi.monthForecast) || 0);
  const avail = Number(kpi.remainingAvailTeams) || 0;
  const reserved = Number(kpi.remainingReservedTeams) || 0;
  const openTeams = Math.max(0, avail - reserved);
  const recent7 = Array.isArray(data.recent7) ? data.recent7 : [];
  const maxRev = Math.max(1, ...recent7.map(r => Math.max(Number(r.actualRev) || 0, Number(r.forecastRev) || 0)));

  host.innerHTML = `
    <div class="sec-head">
      <h2>⛳ 회사 매출 <span class="sales-lock-badge">🔒 대장님 전용</span></h2>
      <span class="muted">기준 ${esc(baseDate)} · ${esc(agoText(data.updatedAt))}</span>
    </div>

    <div class="sales-kpi-grid">
      <div class="sales-kpi-card">
        <span class="sk-lbl">${esc(monthLabel)} 실 누적</span>
        <strong class="sk-val">${esc(fmtMoney(kpi.monthActual))}</strong>
        <span class="sk-sub">목표 ${esc(fmtMoney(kpi.monthTarget))}</span>
      </div>
      <div class="sales-kpi-card is-accent">
        <span class="sk-lbl">${esc(monthLabel)} 말 예상</span>
        <strong class="sk-val">${esc(fmtMoney(kpi.monthForecast))}</strong>
        <span class="sk-sub">달성률 ${esc(fmtRate(monthRate))}</span>
      </div>
      <div class="sales-kpi-card">
        <span class="sk-lbl">연간 실 누적</span>
        <strong class="sk-val">${esc(fmtMoney(kpi.yearActual))}</strong>
        <span class="sk-sub">연 목표 ${esc(fmtMoney(kpi.yearTarget))}</span>
      </div>
      <div class="sales-kpi-card is-accent">
        <span class="sk-lbl">연말 예상</span>
        <strong class="sk-val">${esc(fmtMoney(kpi.yearForecast))}</strong>
        <span class="sk-sub">달성률 ${esc(fmtRate(yearRate))}</span>
      </div>
    </div>

    <div class="card sales-gauge-card">
      <div class="sg-head">
        <b>${esc(monthLabel)} 목표 대비 예상 달성률</b>
        <span>${esc(fmtRate(monthRate))} · ${monthGap > 0 ? `부족 ${esc(fmtMoney(monthGap))}` : `초과 ${esc(fmtMoney(Math.abs(monthGap)))}`}</span>
      </div>
      <div class="sg-bar"><div class="sg-fill" style="width:${Math.max(0, Math.min(100, monthRate))}%"></div></div>
      ${data.note ? `<p class="sg-note">${esc(data.note)}</p>` : ''}
    </div>

    <div class="sales-rem-bar">
      <div><span>월 풀케파</span><b>${esc(fmtNum(kpi.monthFullCapa, '팀'))}</b></div>
      <div><span>총 예약팀수</span><b>${esc(fmtNum(kpi.monthReservedTeams, '팀'))}</b></div>
      <div><span>실 내장팀수</span><b>${esc(fmtNum(kpi.monthActualTeams, '팀'))}</b></div>
      <div><span>잔여 영업일</span><b>${esc(fmtNum(kpi.remainingDays, '일'))}</b></div>
      <div><span>잔여 가용팀</span><b>${esc(fmtNum(avail, '팀'))}</b></div>
      <div><span>잔여타임</span><b>${esc(fmtNum(openTeams, '팀'))}</b></div>
      <div><span>팀당 평균</span><b>${esc(fmtMoney(kpi.avgPerTeam))}</b></div>
      <div><span>골프객단가</span><b>${esc(fmtMoney(kpi.golfAvgPerPerson))}</b></div>
      <div><span>월 가동률</span><b>${esc(fmtRate(kpi.monthOccRate))}</b></div>
    </div>

    <div class="card sales-trend-card">
      <div class="sg-head">
        <b>최근 7일 추이</b>
        <span class="muted">실적 / 예상</span>
      </div>
      ${recent7.length ? `
        <div class="sales-bars">
          ${recent7.map(r => {
            const act = Number(r.actualRev) || 0;
            const fct = Number(r.forecastRev) || 0;
            const hAct = Math.round((act / maxRev) * 100);
            const hFct = Math.round((fct / maxRev) * 100);
            return `<div class="sb-col" title="${esc(r.date || '')}">
              <div class="sb-track">
                <div class="sb-bar is-fct" style="height:${hFct}%"></div>
                <div class="sb-bar is-act" style="height:${hAct}%"></div>
              </div>
              <span class="sb-lbl">${esc(r.label || r.date || '')}</span>
            </div>`;
          }).join('')}
        </div>
        <table class="sales-tbl">
          <thead><tr><th>일자</th><th>구분</th><th>실적</th><th>예상</th></tr></thead>
          <tbody>
            ${recent7.map(r => `<tr>
              <td>${esc(r.label || r.date || '-')}</td>
              <td>${esc(r.dayType || '-')}</td>
              <td>${esc(fmtNum(r.actualTeams, '팀'))} · ${esc(fmtMoney(r.actualRev))}</td>
              <td>${esc(fmtNum(r.forecastTeams, '팀'))} · ${esc(fmtMoney(r.forecastRev))}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      ` : '<div class="col-empty">최근 7일 데이터가 아직 없습니다.</div>'}
    </div>`;
}
