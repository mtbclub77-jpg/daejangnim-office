/* =========================================================
   sns-dashboard.js — SNS 4채널 조회수 · 수익화 대시보드 (1단계)
   임원 3인 자문 반영:
   - 4채널 단순 % 평균/합산 금지 (채널별 독립 지표·진행률)
   - 유튜브 YPP 현행 + 2027-02-01 상향 기준(8,000h / 2,000만 뷰) 병기
   - 인스타(한국 직접 정산 불가)·스레드(직접 정산 없음)·블로그(애드포스트) 라벨 분리
   - 데이터 출처(공식 API / 반자동 입력) 및 갱신 경과 시간 배지 표시
   ========================================================= */

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const num = v => Math.max(0, Number(v) || 0);
const fmtNum = v => num(v).toLocaleString('ko-KR');
const fmtWon = v => `${num(v).toLocaleString('ko-KR')}원`;
const pct = (cur, target) => target > 0 ? Math.min(100, Math.round((num(cur) / target) * 1000) / 10) : 0;

export const DEFAULT_SNS_STATS = {
  youtube: {
    handle: '골프장 안에서',
    subs: 0,
    watchHours365: 0,
    shortsViews90d: 0,
    views30d: 0,
    videos: 0,
    source: 'manual',
    updatedAt: 0,
  },
  instagram: {
    handle: '@golfjun2026',
    followers: 4,
    views30d: 0,
    posts: 6,
    reelAvgViews: 0,
    source: 'manual',
    updatedAt: 0,
  },
  threads: {
    handle: '@golfjun2026',
    followers: 13,
    views30d: 0,
    posts: 9,
    source: 'manual',
    updatedAt: 0,
  },
  blog: {
    handle: '골프장 안에서 (golfjun2026)',
    neighbors: 0,
    dailyVisitors: 0,
    views30d: 0,
    posts: 0,
    adpostMonth: 0,
    sponsorMonth: 0,
    source: 'manual',
    updatedAt: 0,
  },
  /* v159.0 — 쿠팡 파트너스(쿠파스) 제휴 정산 수익 */
  coupas: {
    handle: 'AF9349093',
    clicks: 0,
    orders: 0,
    orderAmount: 0,
    revenue: 0,
    conversionPct: 0,
    source: 'manual',
    updatedAt: 0,
  },
  updatedAt: 0,
  updatedBy: '',
};

function mergeStats(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    youtube:   { ...DEFAULT_SNS_STATS.youtube,   ...(src.youtube || {}) },
    instagram: { ...DEFAULT_SNS_STATS.instagram, ...(src.instagram || {}) },
    threads:   { ...DEFAULT_SNS_STATS.threads,   ...(src.threads || {}) },
    blog:      { ...DEFAULT_SNS_STATS.blog,      ...(src.blog || {}) },
    coupas:    { ...DEFAULT_SNS_STATS.coupas,    ...(src.coupas || {}) },
    updatedAt: num(src.updatedAt),
    updatedBy: src.updatedBy || '',
  };
}

function freshnessBadge(ts, source = 'manual') {
  const srcLabel = source === 'api' ? '공식 API' : '반자동 입력';
  if (!ts) return `<span class="sns-fresh is-stale">${srcLabel} · 초기값(미입력)</span>`;
  const diffH = (Date.now() - ts) / 3600000;
  if (diffH < 1) return `<span class="sns-fresh is-ok">${srcLabel} · 방금 갱신</span>`;
  if (diffH < 24) return `<span class="sns-fresh is-ok">${srcLabel} · ${Math.floor(diffH)}시간 전</span>`;
  const days = Math.floor(diffH / 24);
  const cls = days >= 7 ? 'is-stale' : 'is-warn';
  return `<span class="sns-fresh ${cls}">${srcLabel} · ${days}일 전 갱신</span>`;
}

function barRow(label, cur, target, unit = '', tone = 'blue') {
  const p = pct(cur, target);
  return `
    <div class="sns-bar-item">
      <div class="sns-bar-top">
        <span>${esc(label)}</span>
        <b>${fmtNum(cur)}${unit} / ${fmtNum(target)}${unit} (${p}%)</b>
      </div>
      <div class="sns-track"><div class="sns-fill tone-${tone}" style="width:${p}%"></div></div>
    </div>`;
}

let editOpen = false;

export function renderSnsDashboard({ host, stats, senderName, onSave, toast }) {
  if (!host) return;
  const s = mergeStats(stats);
  const yt = s.youtube;
  const ig = s.instagram;
  const th = s.threads;
  const bl = s.blog;
  const cp = s.coupas;

  const totalAudience = num(yt.subs) + num(ig.followers) + num(th.followers) + num(bl.neighbors);
  const totalViews30d = num(yt.views30d) + num(ig.views30d) + num(th.views30d) + num(bl.views30d);
  const monthRevenue = num(bl.adpostMonth) + num(bl.sponsorMonth);
  const totalRevenue = monthRevenue + num(cp.revenue);
  const convShow = num(cp.conversionPct) || (num(cp.clicks) ? Math.round((num(cp.orders) / num(cp.clicks)) * 1000) / 10 : 0);

  const yppFanReady = num(yt.subs) >= 500 && (num(yt.watchHours365) >= 3000 || num(yt.shortsViews90d) >= 3000000);
  const yppAdNow = num(yt.subs) >= 1000 && (num(yt.watchHours365) >= 4000 || num(yt.shortsViews90d) >= 10000000);
  const yppAd2027 = num(yt.subs) >= 1000 && (num(yt.watchHours365) >= 8000 || num(yt.shortsViews90d) >= 20000000);

  host.innerHTML = `
    <div class="sec-head">
      <div>
        <h2>📊 SNS 4채널 + 쿠파스 수익화 대시보드</h2>
        <div class="sns-sub">채널별 수익화 구조가 달라 통합 % 합산 없이 독립 지표로 관리합니다 · 쿠파스는 제휴 정산 수익으로 별도 집계</div>
      </div>
      <button class="ghost-btn" id="snsEditToggle" type="button">${editOpen ? '✕ 입력 닫기' : '✏️ 수치 입력·갱신'}</button>
    </div>

    <div class="sns-summary">
      <div class="sns-sum-card">
        <span class="sns-sum-lbl">4채널 총 구독·팔로워·이웃</span>
        <strong class="sns-sum-val">${fmtNum(totalAudience)}명</strong>
        <span class="sns-sum-note">유튜브·인스타·스레드·블로그 모수 합</span>
      </div>
      <div class="sns-sum-card">
        <span class="sns-sum-lbl">최근 30일 총 조회·방문</span>
        <strong class="sns-sum-val">${fmtNum(totalViews30d)}회</strong>
        <span class="sns-sum-note">입력된 30일 조회수 기준</span>
      </div>
      <div class="sns-sum-card">
        <span class="sns-sum-lbl">이번 달 확정 부수입</span>
        <strong class="sns-sum-val is-gold">${fmtWon(totalRevenue)}</strong>
        <span class="sns-sum-note">애드포스트 ${fmtWon(bl.adpostMonth)} · 협찬 ${fmtWon(bl.sponsorMonth)} · 쿠파스 ${fmtWon(cp.revenue)}</span>
      </div>
    </div>

    ${editOpen ? `
    <form class="card form sns-form" id="snsStatsForm" autocomplete="off">
      <div class="sns-form-title">📥 반자동 수치 입력 (저장 즉시 비서실 전체 실시간 반영)</div>
      <div class="sns-form-grid">
        <div class="sns-form-group">
          <div class="sns-form-head">📺 유튜브 (${esc(yt.handle)})</div>
          <label class="field"><span>구독자 (명)</span><input name="yt_subs" type="number" min="0" value="${num(yt.subs)}"></label>
          <label class="field"><span>최근 365일 시청시간 (시간)</span><input name="yt_watch" type="number" min="0" value="${num(yt.watchHours365)}"></label>
          <label class="field"><span>최근 90일 쇼츠 조회수</span><input name="yt_shorts" type="number" min="0" value="${num(yt.shortsViews90d)}"></label>
          <label class="field"><span>최근 30일 총 조회수</span><input name="yt_views30" type="number" min="0" value="${num(yt.views30d)}"></label>
          <label class="field"><span>총 영상 수</span><input name="yt_videos" type="number" min="0" value="${num(yt.videos)}"></label>
        </div>

        <div class="sns-form-group">
          <div class="sns-form-head">📸 인스타그램 (${esc(ig.handle)})</div>
          <label class="field"><span>팔로워 (명)</span><input name="ig_followers" type="number" min="0" value="${num(ig.followers)}"></label>
          <label class="field"><span>최근 30일 조회수</span><input name="ig_views30" type="number" min="0" value="${num(ig.views30d)}"></label>
          <label class="field"><span>릴스 평균 조회수</span><input name="ig_reel" type="number" min="0" value="${num(ig.reelAvgViews)}"></label>
          <label class="field"><span>총 게시물 수</span><input name="ig_posts" type="number" min="0" value="${num(ig.posts)}"></label>
        </div>

        <div class="sns-form-group">
          <div class="sns-form-head">🧵 스레드 (${esc(th.handle)})</div>
          <label class="field"><span>팔로워 (명)</span><input name="th_followers" type="number" min="0" value="${num(th.followers)}"></label>
          <label class="field"><span>최근 30일 조회수</span><input name="th_views30" type="number" min="0" value="${num(th.views30d)}"></label>
          <label class="field"><span>총 게시물 수</span><input name="th_posts" type="number" min="0" value="${num(th.posts)}"></label>
        </div>

        <div class="sns-form-group">
          <div class="sns-form-head">📝 네이버 블로그</div>
          <label class="field"><span>이웃 수 (명)</span><input name="bl_neighbors" type="number" min="0" value="${num(bl.neighbors)}"></label>
          <label class="field"><span>일평균 방문자 (명)</span><input name="bl_daily" type="number" min="0" value="${num(bl.dailyVisitors)}"></label>
          <label class="field"><span>최근 30일 조회수</span><input name="bl_views30" type="number" min="0" value="${num(bl.views30d)}"></label>
          <label class="field"><span>총 게시물 수</span><input name="bl_posts" type="number" min="0" value="${num(bl.posts)}"></label>
          <label class="field"><span>애드포스트 월 수익 (원)</span><input name="bl_adpost" type="number" min="0" step="100" value="${num(bl.adpostMonth)}"></label>
          <label class="field"><span>협찬·체험단 월 수익 (원)</span><input name="bl_sponsor" type="number" min="0" step="1000" value="${num(bl.sponsorMonth)}"></label>
        </div>

        <div class="sns-form-group">
          <div class="sns-form-head">🛒 쿠팡 파트너스 (AF9349093)</div>
          <label class="field"><span>클릭 수</span><input name="cp_clicks" type="number" min="0" value="${num(cp.clicks)}"></label>
          <label class="field"><span>구매 건수</span><input name="cp_orders" type="number" min="0" value="${num(cp.orders)}"></label>
          <label class="field"><span>구매 금액 (원)</span><input name="cp_amount" type="number" min="0" step="100" value="${num(cp.orderAmount)}"></label>
          <label class="field"><span>수익 (원)</span><input name="cp_revenue" type="number" min="0" step="10" value="${num(cp.revenue)}"></label>
          <label class="field"><span>전환율 (%)</span><input name="cp_conv" type="number" min="0" step="0.1" value="${num(cp.conversionPct)}"></label>
        </div>
      </div>
      <div class="form-actions">
        <button class="ghost-btn" type="button" id="snsFormCancel">취소</button>
        <button class="primary-btn" type="submit">저장하기</button>
      </div>
    </form>` : ''}

    <div class="sns-grid">
      <!-- 1. 유튜브 -->
      <article class="card sns-card">
        <div class="sns-card-head">
          <div>
            <div class="sns-ch-title">📺 유튜브 <span class="sns-handle">${esc(yt.handle)}</span></div>
            <div class="sns-badges">
              <span class="sns-tag ${yppAdNow ? 'is-mint' : 'is-blue'}">${yppAdNow ? 'YPP 광고 달성' : 'YPP 광고 도전 중'}</span>
              ${freshnessBadge(yt.updatedAt, yt.source)}
            </div>
          </div>
          <div class="sns-kpi-big">${fmtNum(yt.subs)}<small>구독자</small></div>
        </div>

        <div class="sns-metrics">
          <div><span>365일 시청</span><b>${fmtNum(yt.watchHours365)}시간</b></div>
          <div><span>90일 쇼츠</span><b>${fmtNum(yt.shortsViews90d)}뷰</b></div>
          <div><span>30일 조회</span><b>${fmtNum(yt.views30d)}회</b></div>
          <div><span>영상 수</span><b>${fmtNum(yt.videos)}편</b></div>
        </div>

        <div class="sns-bars">
          <div class="sns-track-title">① 팬 펀딩 트랙 ${yppFanReady ? '<em class="sns-ok">달성</em>' : ''}</div>
          ${barRow('구독자 (500명)', yt.subs, 500, '명', 'mint')}
          ${barRow('시청시간 (3,000시간) 또는 쇼츠 300만 뷰', yt.watchHours365, 3000, '시간', 'mint')}

          <div class="sns-track-title">② 광고 수익화 YPP (현행 vs 2027-02-01 상향)</div>
          ${barRow('구독자 (1,000명)', yt.subs, 1000, '명', 'blue')}
          ${barRow('현행 시청시간 (4,000시간)', yt.watchHours365, 4000, '시간', 'blue')}
          ${barRow('2027.02 상향 시청시간 (8,000시간)', yt.watchHours365, 8000, '시간', 'amber')}
          ${barRow('2027.02 상향 쇼츠 (2,000만 뷰)', yt.shortsViews90d, 20000000, '뷰', 'amber')}
        </div>
        <div class="sns-foot-note">
          2027-02-01부터 신규 광고 수익화 기준이 8,000시간 / 쇼츠 2,000만 뷰로 상향 예정입니다. ${yppAd2027 ? '상향 기준도 충족 상태입니다.' : ''}
        </div>
      </article>

      <!-- 2. 인스타그램 -->
      <article class="card sns-card">
        <div class="sns-card-head">
          <div>
            <div class="sns-ch-title">📸 인스타그램 <span class="sns-handle">${esc(ig.handle)}</span></div>
            <div class="sns-badges">
              <span class="sns-tag is-amber">한국 직접 정산 불가</span>
              <span class="sns-tag is-charcoal">협찬 · 제휴 전환용</span>
              ${freshnessBadge(ig.updatedAt, ig.source)}
            </div>
          </div>
          <div class="sns-kpi-big">${fmtNum(ig.followers)}<small>팔로워</small></div>
        </div>

        <div class="sns-metrics">
          <div><span>30일 조회</span><b>${fmtNum(ig.views30d)}회</b></div>
          <div><span>릴스 평균</span><b>${fmtNum(ig.reelAvgViews)}회</b></div>
          <div><span>게시물</span><b>${fmtNum(ig.posts)}개</b></div>
          <div><span>직접 정산</span><b>없음</b></div>
        </div>

        <div class="sns-bars">
          <div class="sns-track-title">초기 성장 마일스톤 (1,000명 1차 목표)</div>
          ${barRow('팔로워 1차 목표 (1,000명)', ig.followers, 1000, '명', 'blue')}
        </div>
        <div class="sns-foot-note">
          인스타그램 릴스 보너스 등 직접 정산은 국내 미지원입니다. 골프용품 협찬·제휴 링크·유튜브/블로그 유입 지표로 관리합니다.
        </div>
      </article>

      <!-- 3. 스레드 -->
      <article class="card sns-card">
        <div class="sns-card-head">
          <div>
            <div class="sns-ch-title">🧵 스레드 <span class="sns-handle">${esc(th.handle)}</span></div>
            <div class="sns-badges">
              <span class="sns-tag is-charcoal">직접 정산 프로그램 없음</span>
              <span class="sns-tag is-blue">유입 깔때기</span>
              ${freshnessBadge(th.updatedAt, th.source)}
            </div>
          </div>
          <div class="sns-kpi-big">${fmtNum(th.followers)}<small>팔로워</small></div>
        </div>

        <div class="sns-metrics">
          <div><span>30일 조회</span><b>${fmtNum(th.views30d)}회</b></div>
          <div><span>게시물</span><b>${fmtNum(th.posts)}개</b></div>
          <div><span>직접 정산</span><b>종료(2024)</b></div>
          <div><span>역할</span><b>블로그·유튜브 유입</b></div>
        </div>

        <div class="sns-bars">
          <div class="sns-track-title">초기 성장 마일스톤 (500명 1차 목표)</div>
          ${barRow('팔로워 1차 목표 (500명)', th.followers, 500, '명', 'mint')}
        </div>
        <div class="sns-foot-note">
          스레드 자체 광고·보너스 정산은 없습니다. 매일 11:00 요약 카드와 스하리·반하리 루틴으로 네이버 블로그·유튜브 유입을 키우는 채널입니다.
        </div>
      </article>

      <!-- 4. 네이버 블로그 -->
      <article class="card sns-card">
        <div class="sns-card-head">
          <div>
            <div class="sns-ch-title">📝 네이버 블로그 <span class="sns-handle">golfjun2026</span></div>
            <div class="sns-badges">
              <span class="sns-tag is-mint">애드포스트 운영 가능</span>
              <span class="sns-tag is-gold">체험단 · 협찬</span>
              ${freshnessBadge(bl.updatedAt, bl.source)}
            </div>
          </div>
          <div class="sns-kpi-big">${fmtNum(bl.neighbors)}<small>이웃</small></div>
        </div>

        <div class="sns-metrics">
          <div><span>일평균 방문</span><b>${fmtNum(bl.dailyVisitors)}명</b></div>
          <div><span>30일 조회</span><b>${fmtNum(bl.views30d)}회</b></div>
          <div><span>애드포스트</span><b>${fmtWon(bl.adpostMonth)}</b></div>
          <div><span>협찬·원고</span><b>${fmtWon(bl.sponsorMonth)}</b></div>
        </div>

        <div class="sns-bars">
          <div class="sns-track-title">월 부수입 1차 목표 (30만 원 기준)</div>
          ${barRow('이번 달 블로그 수익', monthRevenue, 300000, '원', 'gold')}
        </div>
        <div class="sns-foot-note">
          네이버 애드포스트 정산 수익과 골프장·용품 체험단/협찬 수익을 함께 집계합니다. (누적 글 ${fmtNum(bl.posts)}편)
        </div>
      </article>

      <!-- 5. 쿠팡 파트너스 (쿠파스) -->
      <article class="card sns-card" style="grid-column:1/-1">
        <div class="sns-card-head">
          <div>
            <div class="sns-ch-title">🛒 쿠팡 파트너스 (쿠파스) <span class="sns-handle">${esc(cp.handle)}</span></div>
            <div class="sns-badges">
              <span class="sns-tag is-gold">제휴 정산 수익</span>
              <span class="sns-tag is-charcoal">링크 발급 · 인스타 프로필</span>
              ${freshnessBadge(cp.updatedAt, cp.source)}
            </div>
          </div>
          <div class="sns-kpi-big">${fmtNum(cp.revenue)}<small>원 수익</small></div>
        </div>

        <div class="sns-metrics">
          <div><span>클릭</span><b>${fmtNum(cp.clicks)}회</b></div>
          <div><span>구매</span><b>${fmtNum(cp.orders)}건</b></div>
          <div><span>구매 금액</span><b>${fmtWon(cp.orderAmount)}</b></div>
          <div><span>전환율</span><b>${convShow}%</b></div>
        </div>

        <div class="sns-bars">
          <div class="sns-track-title">정산 최소 기준 (10,000원)</div>
          ${barRow('정산 가능 기준', cp.revenue, 10000, '원', 'blue')}
          <div class="sns-track-title">월 1차 목표 (300,000원)</div>
          ${barRow('쿠파스 월 수익', cp.revenue, 300000, '원', 'gold')}
        </div>
        <div class="sns-foot-note">
          활동 ID ${esc(cp.handle)} · 쿠팡 파트너스는 구매 확정 후 정산되고 최소 10,000원부터 출금할 수 있습니다. 링크는 인스타 프로필·블로그·유튜브 고정댓글에 배치합니다.
        </div>
      </article>
    </div>
  `;

  const toggleBtn = host.querySelector('#snsEditToggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      editOpen = !editOpen;
      renderSnsDashboard({ host, stats, senderName, onSave, toast });
    });
  }

  const cancelBtn = host.querySelector('#snsFormCancel');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      editOpen = false;
      renderSnsDashboard({ host, stats, senderName, onSave, toast });
    });
  }

  const form = host.querySelector('#snsStatsForm');
  if (form) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(form);
      const val = k => Math.max(0, Number(fd.get(k)) || 0);
      const now = Date.now();
      const next = {
        youtube: {
          ...s.youtube,
          subs: val('yt_subs'),
          watchHours365: val('yt_watch'),
          shortsViews90d: val('yt_shorts'),
          views30d: val('yt_views30'),
          videos: val('yt_videos'),
          source: 'manual',
          updatedAt: now,
        },
        instagram: {
          ...s.instagram,
          followers: val('ig_followers'),
          views30d: val('ig_views30'),
          reelAvgViews: val('ig_reel'),
          posts: val('ig_posts'),
          source: 'manual',
          updatedAt: now,
        },
        threads: {
          ...s.threads,
          followers: val('th_followers'),
          views30d: val('th_views30'),
          posts: val('th_posts'),
          source: 'manual',
          updatedAt: now,
        },
        blog: {
          ...s.blog,
          neighbors: val('bl_neighbors'),
          dailyVisitors: val('bl_daily'),
          views30d: val('bl_views30'),
          posts: val('bl_posts'),
          adpostMonth: val('bl_adpost'),
          sponsorMonth: val('bl_sponsor'),
          source: 'manual',
          updatedAt: now,
        },
        coupas: {
          ...s.coupas,
          clicks: val('cp_clicks'),
          orders: val('cp_orders'),
          orderAmount: val('cp_amount'),
          revenue: val('cp_revenue'),
          conversionPct: Math.round(Number(fd.get('cp_conv')) * 10) / 10 || 0,
          source: 'manual',
          updatedAt: now,
        },
        updatedAt: now,
        updatedBy: senderName || '대장님',
      };
      try {
        editOpen = false;
        await onSave(next);
        if (toast) toast('SNS 4채널·쿠파스 수치를 저장했습니다');
      } catch (err) {
        if (toast) toast('저장 중 오류가 발생했습니다');
      }
    });
  }
}
