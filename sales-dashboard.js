/* =========================================================
   sales-dashboard.js — 대장님 전용 회사 매출 KPI 뷰 (/privateSales/golfzon)
   - OWNER_UID(Dn2QuQ2arhceC2vmUWqYPNgAJRt1) 로그인 시에만 노출·구독
   - 소스 내 실제 수치 하드코딩 금지
   ========================================================= */

let selectedYm = null;
let selectedDay = null;
let chartMode = 'monthly'; // 'monthly' (연도 선택 시 월별) | 'yearly' (연도 선택 해제/전체 시 연도별)

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function fmtMoney(v) {
  if (v === null || v === undefined || v === '') return '-';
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

function fmtWonInt(v) {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return Math.round(n).toLocaleString('ko-KR') + '원';
}

function fmtNum(v, unit = '') {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('ko-KR') + unit;
}

function fmtRate(v) {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toFixed(1).replace(/\.0$/, '') + '%';
}

function agoText(ts) {
  let t = Number(ts) || 0;
  if (!t && typeof ts === 'string' && ts.trim()) {
    const parsed = Date.parse(ts);
    if (Number.isFinite(parsed)) t = parsed;
  }
  if (!t) return '갱신 기록 없음';
  const diff = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (diff < 1) return '방금 갱신';
  if (diff < 60) return `${diff}분 전 갱신`;
  const h = Math.floor(diff / 60);
  if (h < 24) return `${h}시간 전 갱신`;
  return `${Math.floor(h / 24)}일 전 갱신`;
}

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getWeekdayLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  const names = ['일', '월', '화', '수', '목', '금', '토'];
  return names[new Date(y, m - 1, d).getDay()] || '';
}

function renderDailyCalendar(selectedYm, dailyMap) {
  const [y, m] = selectedYm.split('-').map(Number);
  if (!y || !m) return '';
  const firstDow = new Date(y, m - 1, 1).getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const todayStr = getTodayStr();
  const daily = (dailyMap && typeof dailyMap === 'object') ? dailyMap : {};
  const dataDates = Object.keys(daily).filter(k => k.startsWith(selectedYm + '-')).sort();

  if (!selectedDay || !selectedDay.startsWith(selectedYm + '-')) {
    if (dataDates.length) {
      selectedDay = dataDates[dataDates.length - 1];
    } else if (todayStr.startsWith(selectedYm + '-')) {
      selectedDay = todayStr;
    } else {
      selectedDay = `${selectedYm}-01`;
    }
  }

  const cells = [];
  for (let i = 0; i < firstDow; i++) {
    cells.push('<div class="sales-cal-cell is-empty"></div>');
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${selectedYm}-${String(day).padStart(2, '0')}`;
    const dow = (firstDow + day - 1) % 7;
    const dObj = daily[dateStr];
    const hasData = Boolean(dObj && typeof dObj === 'object');
    const isSelected = dateStr === selectedDay;
    const isToday = dateStr === todayStr;

    const revText = hasData && dObj.totalSales !== undefined && dObj.totalSales !== null ? fmtMoney(dObj.totalSales) : '';
    let teamText = '';
    if (hasData) {
      const act = dObj.totalActual !== undefined && dObj.totalActual !== null ? dObj.totalActual : null;
      const res = dObj.totalReserved !== undefined && dObj.totalReserved !== null ? dObj.totalReserved : null;
      if (res !== null && act !== null) teamText = `${res}/${act}팀`;
      else if (act !== null) teamText = `${act}팀`;
      else if (res !== null) teamText = `예${res}팀`;
    }

    const dowCls = dow === 0 ? 'is-sun' : (dow === 6 ? 'is-sat' : '');
    cells.push(`
      <button type="button" class="sales-cal-cell ${hasData ? 'has-data' : ''} ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''} ${dowCls}" data-sales-day="${esc(dateStr)}">
        <span class="sc-day">${day}</span>
        ${hasData ? `<span class="sc-rev">${esc(revText || '-')}</span><span class="sc-team">${esc(teamText || '-')}</span>` : '<span class="sc-none">·</span>'}
      </button>`);
  }

  const selObj = daily[selectedDay] || null;
  const p1 = (selObj && selObj.p1) || {};
  const p2 = (selObj && selObj.p2) || {};
  const selDow = getWeekdayLabel(selectedDay);

  return `
    <div class="card sales-cal-card">
      <div class="sg-head">
        <b>일별 매출 달력 (1부 · 2부)</b>
        <span class="muted">예약/내장팀 · 날짜 클릭 시 상세</span>
      </div>
      <div class="sales-cal-dow">
        <span class="is-sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="is-sat">토</span>
      </div>
      <div class="sales-cal-grid">
        ${cells.join('')}
      </div>
      <div class="sales-cal-detail">
        <div class="scd-head">
          <b>${esc(selectedDay)}${selDow ? ` (${esc(selDow)})` : ''}</b>
          <span class="muted">${selObj ? '1부 · 2부 · 합계' : '입력된 일별 데이터 없음'}</span>
        </div>
        ${selObj ? `
          <table class="sales-tbl sales-cal-tbl">
            <thead>
              <tr><th>구분</th><th>풀케파</th><th>예약팀수</th><th>내장팀수</th><th>매출</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>1부</td>
                <td>${esc(fmtNum(p1.capa, '팀'))}</td>
                <td>${esc(fmtNum(p1.reserved, '팀'))}</td>
                <td>${esc(fmtNum(p1.actual, '팀'))}</td>
                <td>${esc(fmtMoney(p1.sales))}</td>
              </tr>
              <tr>
                <td>2부</td>
                <td>${esc(fmtNum(p2.capa, '팀'))}</td>
                <td>${esc(fmtNum(p2.reserved, '팀'))}</td>
                <td>${esc(fmtNum(p2.actual, '팀'))}</td>
                <td>${esc(fmtMoney(p2.sales))}</td>
              </tr>
              <tr class="is-total">
                <td><b>합계</b></td>
                <td><b>${esc(fmtNum(selObj.totalCapa, '팀'))}</b></td>
                <td><b>${esc(fmtNum(selObj.totalReserved, '팀'))}</b></td>
                <td><b>${esc(fmtNum(selObj.totalActual, '팀'))}</b></td>
                <td><b>${esc(fmtMoney(selObj.totalSales))}</b></td>
              </tr>
            </tbody>
          </table>
        ` : '<div class="col-empty">해당 날짜의 1부·2부 데이터가 아직 없습니다.</div>'}
      </div>
    </div>`;
}

function renderTrendChart({ months, years, selYear, selectedYm, chartMode }) {
  const isMonthly = chartMode === 'monthly' && Boolean(selYear);
  let rows = [];

  if (isMonthly) {
    rows = Array.from({ length: 12 }, (_, idx) => {
      const mm = String(idx + 1).padStart(2, '0');
      const ym = `${selYear}-${mm}`;
      const m = months[ym] || {};
      const k = m.kpi || {};
      const act = Number(k.monthActual) || 0;
      const fct = Number(k.monthForecast) || 0;
      const tgt = Number(k.monthTarget) || 0;
      let rev = 0;
      let isForecast = false;
      if (m.isClosed && act > 0) {
        rev = act;
      } else if (fct > 0) {
        rev = fct;
        isForecast = true;
      } else if (act > 0) {
        rev = act;
      }
      const rate = (tgt > 0 && rev > 0) ? Math.round((rev / tgt) * 1000) / 10 : null;
      return {
        key: ym,
        shortLabel: `${idx + 1}`,
        fullLabel: `${idx + 1}월`,
        rev,
        target: tgt > 0 ? tgt : null,
        rate,
        isForecast
      };
    }).filter(r => r.rev > 0 || (r.target && r.target > 0));
  } else {
    rows = (years || []).map(y => {
      const mKeys = Object.keys(months).filter(k => k.startsWith(y + '-')).sort();
      let rev = 0;
      let target = 0;
      let hasTarget = false;
      let hasForecast = false;
      mKeys.forEach(ym => {
        const m = months[ym] || {};
        const k = m.kpi || {};
        const act = Number(k.monthActual) || 0;
        const fct = Number(k.monthForecast) || 0;
        const tgt = Number(k.monthTarget) || 0;
        if (tgt > 0) { target += tgt; hasTarget = true; }
        if (m.isClosed && act > 0) {
          rev += act;
        } else if (fct > 0) {
          rev += fct;
          hasForecast = true;
        } else if (act > 0) {
          rev += act;
        } else if (tgt > 0) {
          rev += tgt;
          hasForecast = true;
        }
      });
      const m12 = months[`${y}-12`];
      const isForecast = hasForecast || !m12 || !m12.isClosed;
      const rate = (hasTarget && target > 0) ? Math.round((rev / target) * 1000) / 10 : null;
      return {
        key: y,
        shortLabel: `${String(y).slice(2)}년`,
        fullLabel: `${y}년`,
        rev,
        target: hasTarget ? target : null,
        rate,
        isForecast
      };
    }).filter(r => r.rev > 0);
  }

  if (!rows.length) return '';

  const allVals = rows.flatMap(r => {
    const arr = [];
    if (r.rev > 0) arr.push(r.rev);
    if (r.target && r.target > 0) arr.push(r.target);
    return arr;
  });
  const maxVal = Math.max(1, ...allVals);
  const minVal = Math.min(...allVals);
  const baseMin = minVal * 0.78;
  const span = Math.max(1, maxVal - baseMin);

  const W = 440, H = 132, padX = 24, padTop = 20, padBot = 22;
  const usableW = W - padX * 2;
  const usableH = H - padTop - padBot;
  const toY = v => Math.max(padTop, Math.min(padTop + usableH, padTop + usableH - ((v - baseMin) / span) * usableH));

  const pts = rows.map((r, i) => {
    const x = rows.length === 1 ? W / 2 : padX + (usableW * i) / (rows.length - 1);
    return {
      ...r,
      x,
      py: r.rev > 0 ? toY(r.rev) : null,
      ty: (r.target && r.target > 0) ? toY(r.target) : null
    };
  });

  const actPts = pts.filter(p => p.py !== null);
  const linePoints = actPts.map(p => `${p.x.toFixed(1)},${p.py.toFixed(1)}`).join(' ');
  const areaPoints = actPts.length >= 2
    ? `${actPts[0].x.toFixed(1)},${padTop + usableH} ${linePoints} ${actPts[actPts.length - 1].x.toFixed(1)},${padTop + usableH}`
    : '';
  const targetPts = pts.filter(p => p.ty !== null);
  const targetLine = targetPts.map(p => `${p.x.toFixed(1)},${p.ty.toFixed(1)}`).join(' ');

  const title = isMonthly ? `${selYear}년 월별 매출 추이` : '연도별 매출 추이';
  const subTitle = isMonthly ? '목표 · 실적/예상' : '전체 연도 · 부가세 제외';

  return `
    <div class="card sales-yearly-card">
      <div class="sg-head">
        <div>
          <b>${esc(title)}</b>
          <span class="muted" style="margin-left:6px;font-size:11px">${esc(subTitle)}</span>
        </div>
        <div class="sy-legend">
          <span class="sy-leg-item"><i class="sy-line-tgt"></i>목표</span>
          <span class="sy-leg-item"><i class="sy-line-act"></i>실적·예상</span>
        </div>
      </div>
      <div class="sy-chart-wrap">
        <svg class="sy-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
          <defs>
            <linearGradient id="syAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#46d3ae" stop-opacity="0.22"/>
              <stop offset="100%" stop-color="#2563eb" stop-opacity="0.01"/>
            </linearGradient>
          </defs>
          ${areaPoints ? `<polygon points="${areaPoints}" fill="url(#syAreaGrad)"/>` : ''}
          ${targetPts.length >= 2 ? `<polyline points="${targetLine}" fill="none" stroke="#fbbf24" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
          ${actPts.length >= 2 ? `<polyline points="${linePoints}" fill="none" stroke="#46d3ae" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
          ${pts.map(p => {
            const active = isMonthly ? (p.key === selectedYm) : false;
            const eok = p.rev > 0 ? (p.rev / 1e8).toFixed(1) : '';
            const yTop = p.py !== null ? p.py : p.ty;
            const attr = isMonthly ? `data-sales-ym="${esc(p.key)}"` : `data-sales-year="${esc(p.key)}"`;
            return `
              <g class="sy-pt ${active ? 'is-active' : ''}" ${attr} style="cursor:pointer">
                ${yTop !== null ? `<line x1="${p.x.toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${padTop + usableH}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="2 2"/>` : ''}
                ${p.ty !== null ? `<circle cx="${p.x.toFixed(1)}" cy="${p.ty.toFixed(1)}" r="2.8" fill="#fbbf24" stroke="#0b1220" stroke-width="1.2"/>` : ''}
                ${p.py !== null ? `<circle cx="${p.x.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${active ? 4.4 : 3.3}" fill="${p.isForecast ? '#38bdf8' : '#46d3ae'}" stroke="#0b1220" stroke-width="1.4"/>` : ''}
                ${p.py !== null ? `<text x="${p.x.toFixed(1)}" y="${(p.py - 7).toFixed(1)}" text-anchor="middle" fill="${active ? '#fbbf24' : '#e2e8f0'}" font-size="8.5" font-weight="700">${esc(eok)}억</text>` : ''}
                <text x="${p.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${active ? '#fbbf24' : '#94a3b8'}" font-size="9.5" font-weight="${active ? '700' : '600'}">${esc(p.shortLabel)}${!isMonthly && p.isForecast ? '(예)' : ''}</text>
              </g>`;
          }).join('')}
        </svg>
      </div>
      <table class="sales-tbl sy-tbl">
        <thead><tr><th>${isMonthly ? '월' : '연도'}</th><th>목표</th><th>실적(예상)</th><th>달성률</th></tr></thead>
        <tbody>
          ${rows.map(r => {
            const active = isMonthly ? (r.key === selectedYm) : false;
            const attr = isMonthly ? `data-sales-ym="${esc(r.key)}"` : `data-sales-year="${esc(r.key)}"`;
            return `<tr class="${active ? 'is-active-row' : ''}" ${attr} style="cursor:pointer">
              <td><b>${esc(r.fullLabel)}</b>${r.isForecast ? ' <span class="muted">(예상)</span>' : ''}</td>
              <td>${r.target ? esc(fmtMoney(r.target)) : '-'}</td>
              <td>${r.rev > 0 ? esc(fmtMoney(r.rev)) : '-'}</td>
              <td>${r.rate !== null ? esc(fmtRate(r.rate)) : '-'}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

export function renderSalesDashboard({ host, data, error }) {
  if (!host) return;
  if (!data || typeof data !== 'object') {
    host.innerHTML = `
      <div class="sec-head">
        <h2>⛳ 회사 매출 <span class="sales-lock-badge">🔒 대장님 전용</span></h2>
      </div>
      <div class="card notice">
        <b>/privateSales/golfzon</b> 보안 경로가 연결되었습니다.<br>
        ${error ? `<span style="color:#f87171">오류: ${esc(error)}</span><br>` : ''}
        맹대리님 측에서 RTDB Rules 잠금 및 실 데이터 입력을 마치면 이 화면에 5초 KPI 요약과 일별 달력이 바로 표시됩니다.
      </div>`;
    return;
  }

  const months = (data.months && typeof data.months === 'object') ? data.months : {};
  const now = new Date();
  const thisYear = String(now.getFullYear());
  const thisMonth = String(now.getMonth() + 1).padStart(2, '0');
  const currentYm = `${thisYear}-${thisMonth}`;
  // defaultYm = RTDB 루트 요약 객체가 가리키는 월(마지막 입력 월). 기본 선택은 currentYm을 쓴다.
  const defaultYm = (data.defaultMonth && data.defaultMonth.startsWith(thisYear + '-'))
    ? data.defaultMonth
    : currentYm;
  const hasMonth = ym => Boolean(months[ym] || (ym === defaultYm && data.kpi));
  const fallbackYm = Object.keys(months).filter(k => k.startsWith(thisYear + '-')).sort().pop()
    || Object.keys(months).sort().pop()
    || defaultYm;

  // [v145] 대장님 지시(2026-12-01 "이제 12월인데 12월이 기본으로 가야지"):
  // 시트 데이터 입력 여부와 관계없이 항상 현재 연-월이 기본 선택된다.
  if (!selectedYm) {
    selectedYm = currentYm;
    chartMode = 'monthly';
  }

  const selYear = selectedYm.slice(0, 4);
  const selMonthNum = Number(selectedYm.slice(5, 7)) || 1;
  const maxYear = Math.max(2026, now.getFullYear());
  const baseYears = [];
  for (let y = 2020; y <= maxYear; y++) baseYears.push(String(y));
  const years = [...new Set([...baseYears, ...Object.keys(months).map(k => k.slice(0, 4))])].filter(Boolean).sort();

  const monthExists = hasMonth(selectedYm);
  const latestYm = (fallbackYm !== selectedYm && hasMonth(fallbackYm)) ? fallbackYm : null;
  const latestLabel = latestYm ? `${latestYm.slice(0, 4)}년 ${Number(latestYm.slice(5, 7))}월` : '';
  const mObj = months[selectedYm] || (selectedYm === defaultYm ? data : {});
  const kpi = mObj.kpi || (selectedYm === defaultYm ? data.kpi : {}) || {};
  const monthLabel = mObj.monthLabel || (selectedYm === defaultYm ? data.monthLabel : `${selYear}년 ${selMonthNum}월`) || `${selMonthNum}월`;
  const baseDate = mObj.baseDate || (selectedYm === defaultYm ? data.baseDate : '-') || '-';
  const isClosed = Boolean(mObj.isClosed);
  const note = mObj.note ?? (selectedYm === defaultYm ? data.note : '');
  const recent7 = Array.isArray(mObj.recent7) ? mObj.recent7 : (selectedYm === defaultYm && Array.isArray(data.recent7) ? data.recent7 : []);
  const dailyMap = mObj.daily || (selectedYm === defaultYm ? data.daily : null);

  const monthRate = Number(kpi.monthRate) || 0;
  const yearRate = Number(kpi.yearRate) || 0;
  const monthGap = (Number(kpi.monthTarget) || 0) - (Number(kpi.monthForecast) || 0);
  const hasYearVals = kpi.yearActual !== undefined && kpi.yearActual !== null && kpi.yearTarget !== undefined && kpi.yearTarget !== null;
  const yearDiff = hasYearVals ? (Number(kpi.yearActual) - Number(kpi.yearTarget)) : null;
  const yearDiffText = yearDiff === null ? '-' : `${yearDiff >= 0 ? '+' : '-'}${fmtMoney(Math.abs(yearDiff))}`;
  const avail = Number(kpi.remainingAvailTeams) || 0;
  const reserved = Number(kpi.remainingReservedTeams) || 0;
  const openTeams = Math.max(0, avail - reserved);
  const maxRev = Math.max(1, ...recent7.map(r => Math.max(Number(r.actualRev) || 0, Number(r.forecastRev) || 0)));

  host.innerHTML = `
    <div class="sec-head">
      <h2>⛳ 회사 매출 <span class="sales-lock-badge">🔒 대장님 전용</span></h2>
      <span class="muted">${monthExists
        ? `기준 ${esc(baseDate)} · ${esc(agoText(mObj.updatedAt || data.updatedAt))}`
        : '데이터 입력 대기 중'}</span>
    </div>

    <div class="sales-period-card">
      <div class="sales-year-tabs" role="tablist" aria-label="연도 선택">
        <button type="button" class="sales-year-btn ${chartMode === 'yearly' ? 'is-active' : ''}" data-sales-all-years="1">전체(연도별)</button>
        ${years.map(y => `<button type="button" class="sales-year-btn ${chartMode === 'monthly' && y === selYear ? 'is-active' : ''}" data-sales-year="${esc(y)}">${esc(y)}년</button>`).join('')}
      </div>
      ${chartMode === 'monthly' ? `
      <div class="sales-month-chips" role="tablist" aria-label="월 선택">
        ${Array.from({ length: 12 }, (_, idx) => {
          const mm = String(idx + 1).padStart(2, '0');
          const ym = `${selYear}-${mm}`;
          const exists = hasMonth(ym);
          const active = ym === selectedYm;
          return `<button type="button" class="sales-month-btn ${active ? 'is-active' : ''} ${exists ? 'has-data' : ''}" data-sales-ym="${esc(ym)}">${idx + 1}월</button>`;
        }).join('')}
      </div>` : ''}
    </div>

    ${!monthExists ? `
      <div class="card notice">
        <b>${esc(selYear)}년 ${selMonthNum}월</b><br>
        아직 시트 데이터가 입력되지 않았습니다 (업데이트 대기)
        ${latestYm ? `<div style="margin-top:10px"><button type="button" class="sales-month-btn" data-sales-ym="${esc(latestYm)}">${esc(latestLabel)} 데이터 보기</button></div>` : ''}
      </div>
      ${renderDailyCalendar(selectedYm, null)}
      ${renderTrendChart({ months, years, selYear, selectedYm, chartMode })}
    ` : `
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
          <span class="sk-lbl">1~${selMonthNum}월 누적 실적</span>
          <strong class="sk-val">${esc(fmtMoney(kpi.yearActual))}</strong>
          <span class="sk-sub">1~${selMonthNum}월 목표 ${esc(fmtMoney(kpi.yearTarget))}</span>
        </div>
        <div class="sales-kpi-card is-accent">
          <span class="sk-lbl">연간 누적 (1~${selMonthNum}월)</span>
          <strong class="sk-val">${esc(fmtRate(yearRate))}</strong>
          <span class="sk-sub">목표 대비 ${esc(yearDiffText)}</span>
        </div>
      </div>

      <div class="card sales-gauge-card">
        <div class="sg-head">
          <b>${esc(monthLabel)} 목표 대비 예상 달성률</b>
          <span>${esc(fmtRate(monthRate))} · ${monthGap > 0 ? `부족 ${esc(fmtMoney(monthGap))}` : `초과 ${esc(fmtMoney(Math.abs(monthGap)))}`}</span>
        </div>
        <div class="sg-bar"><div class="sg-fill" style="width:${Math.max(0, Math.min(100, monthRate))}%"></div></div>
        ${note ? `<p class="sg-note">${esc(note)}</p>` : ''}
      </div>

      <div class="sales-rem-bar">
        <div><span>월 풀케파</span><b>${esc(fmtNum(kpi.monthFullCapa, '팀'))}</b></div>
        <div><span>총 예약팀수</span><b>${esc(fmtNum(kpi.monthReservedTeams, '팀'))}</b></div>
        <div><span>실 내장팀수</span><b>${esc(fmtNum(kpi.monthActualTeams, '팀'))}</b></div>
        <div><span>잔여 영업일</span><b>${esc(fmtNum(kpi.remainingDays, '일'))}</b></div>
        <div><span>잔여 가용팀</span><b>${esc(fmtNum(avail, '팀'))}</b></div>
        <div><span>잔여타임</span><b>${esc(fmtNum(openTeams, '팀'))}</b></div>
        <div><span>팀당 평균</span><b>${esc(fmtWonInt(kpi.avgPerTeam))}</b></div>
        <div><span>골프객단가</span><b>${esc(fmtWonInt(kpi.golfAvgPerPerson))}</b></div>
        <div><span>월 가동률</span><b>${esc(fmtRate(kpi.monthOccRate))}</b></div>
      </div>

      ${renderDailyCalendar(selectedYm, dailyMap)}

      ${isClosed && !recent7.length ? `
        <div class="card notice">마감 월(${esc(monthLabel)}) 요약입니다. 일별 최근 7일 추이는 당월 뷰에서 표시됩니다.</div>
      ` : `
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
        </div>
      `}

      ${renderTrendChart({ months, years, selYear, selectedYm, chartMode })}
    `}`;

  host.querySelectorAll('[data-sales-all-years]').forEach(btn => {
    btn.addEventListener('click', () => {
      chartMode = 'yearly';
      renderSalesDashboard({ host, data });
    });
  });

  host.querySelectorAll('[data-sales-year]').forEach(btn => {
    btn.addEventListener('click', () => {
      const y = btn.dataset.salesYear;
      if (!y) return;
      if (chartMode === 'monthly' && y === selYear) {
        chartMode = 'yearly';
        renderSalesDashboard({ host, data });
        return;
      }
      chartMode = 'monthly';
      const sameMonth = `${y}-${selectedYm.slice(5, 7)}`;
      const candidates = Array.from({ length: 12 }, (_, i) => `${y}-${String(12 - i).padStart(2, '0')}`).filter(hasMonth);
      selectedYm = hasMonth(sameMonth) ? sameMonth : (candidates[0] || sameMonth);
      selectedDay = null;
      renderSalesDashboard({ host, data });
    });
  });

  host.querySelectorAll('[data-sales-ym]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ym = btn.dataset.salesYm;
      if (!ym) return;
      chartMode = 'monthly';
      selectedYm = ym;
      selectedDay = null;
      renderSalesDashboard({ host, data });
    });
  });

  host.querySelectorAll('[data-sales-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      const day = btn.dataset.salesDay;
      if (!day) return;
      selectedDay = day;
      renderSalesDashboard({ host, data });
    });
  });
}
