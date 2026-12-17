/* Sorod live dashboard: fetch /api/data and render every block. */
const $ = s => document.querySelector(s);
const C = { meta: "#338ced", snap: "#d28e05", google: "#8e7cf0", x: "#e0533d", salla: "#00a888", muted: "#9aa1ad" };
const PL = { meta: "Meta", snap: "Snapchat", google: "Google Ads", x: "X" };
const state = { from: null, to: null, preset: "14", trend: "sales", camp: "all", sort: { key: "spend", dir: -1 }, data: null };

/* ── formatting ── */
const nf = (v, d = 0) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const sar = (v, short) => {
  if (v == null || isNaN(v)) return "–";
  if (short) return Math.abs(v) >= 1e6 ? nf(v / 1e6, 1) + "M" : Math.abs(v) >= 1e3 ? nf(v / 1e3, v >= 1e4 ? 0 : 1) + "K" : nf(v);
  return nf(v);
};
const pct = (v, d = 1) => v == null || isNaN(v) ? "–" : nf(v * 100, d) + "%";
const x2 = v => v == null || isNaN(v) ? "–" : nf(v, 2) + "x";
const iso = d => d.toISOString().slice(0, 10);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const bidi = s => `<bdi>${esc(s)}</bdi>`;

function deltaHTML(cur, prev, invert = false, isRate = false) {
  if (cur == null || prev == null || prev === 0) return `<span class="delta flat">جديد</span>`;
  const ch = isRate ? cur - prev : (cur - prev) / Math.abs(prev);
  if (Math.abs(ch) < 0.005) return `<span class="delta flat">0%</span>`;
  const good = invert ? ch < 0 : ch > 0;
  const txt = isRate ? (ch > 0 ? "+" : "") + nf(ch * 100, 1) + " pt" : (ch > 0 ? "▲ " : "▼ ") + nf(Math.abs(ch) * 100, 1) + "%";
  return `<span class="delta ${good ? "up" : "down"}">${txt}</span>`;
}
function roasCls(v, be) { return v == null ? "" : v < 1 ? "bad" : v < be ? "mid" : "good"; }
const ICON = {
  up: '<svg viewBox="0 0 24 24"><path d="M7 17 17 7M9 7h8v8"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 9v8H9"/></svg>',
  dot: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg>',
  critical: '<svg viewBox="0 0 24 24"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/></svg>',
  warning: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
};
function roasBadge(v, be) {
  const c = roasCls(v, be);
  return `<span class="roas ${c}">${c === "good" ? ICON.up : c ? ICON.down : ""}${x2(v)}</span>`;
}

/* ── date presets ── */
function setPreset(p) {
  const t = new Date(); t.setHours(12);
  let a = new Date(t), b = new Date(t);
  if (p === "today") {}
  else if (p === "yesterday") { a.setDate(a.getDate() - 1); b = new Date(a); }
  else if (p === "mtd") a.setDate(1);
  else if (p === "lm") { a = new Date(t.getFullYear(), t.getMonth() - 1, 1, 12); b = new Date(t.getFullYear(), t.getMonth(), 0, 12); }
  else a.setDate(a.getDate() - (parseInt(p) - 1));
  state.preset = p; state.from = iso(a); state.to = iso(b);
  $("#dFrom").value = state.from; $("#dTo").value = state.to;
  document.querySelectorAll("#presets button").forEach(x => x.classList.toggle("on", x.dataset.p === p));
  load();
}

async function load(silent) {
  try {
    const r = await fetch(`/api/data?start=${state.from}&end=${state.to}${location.pathname === "/client" ? "&view=client" : ""}`);
    state.data = await r.json();
    render();
  } catch (e) {
    if (!silent) $("#syncText").textContent = "تعذر الاتصال بالخادم";
    $("#live").className = "live err";
  }
}

function render() {
  const D = state.data;
  $("#demoBanner").hidden = D.mode !== "demo";
  $("#cmpText").innerHTML = `${D.range.days} يوم · مقارنة بالفترة السابقة <span class="num">${D.range.prev_from} → ${D.range.prev_to}</span>`;
  renderSync(D);
  renderKPIs(D);
  renderTrend(D);
  renderPacing(D);
  renderAlerts(D);
  renderPlatforms(D);
  renderSallaSrc(D);
  renderCampaigns(D);
  renderChannels(D);
  renderUTM(D);
  renderHeat(D);
  renderProducts(D);
  renderBars("#cities", D.cities, "orders", C.salla);
  renderBars("#payments", D.payments, "orders", C.salla);
  renderStatuses(D);
  $("#foot").innerHTML = `
    <span>العملة: <b>ر.س</b> · إنفاق سناب يحوّل من الدولار بسعر <b class="num">${D.usd_to_sar}</b></span>
    <span>نقطة التعادل للعائد: <b class="num">${x2(D.breakeven)}</b></span>
    <span>العائد في جداول المنصات بإعداد الإسناد الافتراضي لكل منصة</span>
    <span>MER = مبيعات سلة ÷ إجمالي الإنفاق</span>`;
}

function renderSync(D) {
  const live = $("#live");
  const last = Object.values(D.sync || {}).sort().pop();
  const running = D.sync_running;
  live.className = "live" + (running ? " busy" : D.errors?.length && D.errors[0].ts > (last || "") ? " err" : "");
  $("#syncBtn").classList.toggle("spin", !!running);
  $("#syncText").textContent = running ? "جارٍ المزامنة…" : last ? `آخر مزامنة ${last.slice(11, 16)} · ${D.mode === "demo" ? "تجريبي" : "مباشر"}` : "لم تتم مزامنة بعد";
}

/* ── KPI tiles ── */
function renderKPIs(D) {
  const k = D.kpi, p = D.prev, days = D.daily;
  const tiles = [
    { l: "مبيعات سلة", v: sar(k.sales), u: "ر.س", d: deltaHTML(k.sales, p.sales), s: days.map(x => x.sales), c: C.salla, hero: true, note: `${nf(k.orders)} طلب صافي` },
    { l: "إجمالي الإنفاق الإعلاني", v: sar(k.spend), u: "ر.س", d: deltaHTML(k.spend, p.spend, false), s: days.map(x => x.spend_meta + x.spend_snap), c: C.muted, note: `Meta ${sar(k.spend_meta, 1)} · Snap ${sar(k.spend_snap, 1)}` },
    { l: "كفاءة التسويق الكلية", ab: "MER", v: x2(k.mer), d: deltaHTML(k.mer, p.mer), s: days.map(x => (x.spend_meta + x.spend_snap) ? x.sales / (x.spend_meta + x.spend_snap) : null), c: C.salla, note: "مبيعات سلة ÷ الإنفاق" },
    { l: "متوسط قيمة الطلب", ab: "AOV", v: sar(k.aov), u: "ر.س", d: deltaHTML(k.aov, p.aov), s: days.map(x => x.orders ? x.sales / x.orders : null), c: C.salla, note: `${nf(k.orders)} طلب` },
    { l: "عائد Meta", ab: "ROAS", v: x2(k.roas_meta), d: deltaHTML(k.roas_meta, p.roas_meta), s: days.map(x => x.spend_meta ? x.rev_meta / x.spend_meta : null), c: C.meta, note: `${nf(k.purch_meta)} شراء · CPA ${sar(k.cpa_meta)}` },
    { l: "عائد Snapchat", ab: "ROAS", v: x2(k.roas_snap), d: deltaHTML(k.roas_snap, p.roas_snap), s: days.map(x => x.spend_snap ? x.rev_snap / x.spend_snap : null), c: C.snap, note: `${nf(k.purch_snap)} شراء · CPA ${sar(k.cpa_snap)}` },
    { l: "تكلفة اكتساب عميل جديد", ab: "nCAC", v: sar(k.ncac), u: "ر.س", d: deltaHTML(k.ncac, p.ncac, true), s: null, c: C.salla, note: `${nf(k.new_customers)} عميل جديد · تكلفة الطلب ${sar(k.cpo)}` },
    { l: "طلبات العملاء العائدين", v: pct(k.returning_share), d: deltaHTML(k.returning_share, p.returning_share, false, true), s: null, c: C.salla, note: `نسبة الإلغاء والاسترجاع ${pct(k.cancel_rate)}` },
  ];
  $("#kpis").innerHTML = tiles.map((t, i) => `
    <div class="kpi ${t.hero ? "hero" : ""}" style="animation-delay:${i * 40}ms">
      <div class="l">${t.l}${t.ab ? `<abbr>${t.ab}</abbr>` : ""}</div>
      <div class="v">${t.v}${t.u ? `<small>${t.u}</small>` : ""}</div>
      <div class="d">${t.d}<span>${t.note || ""}</span></div>
      ${t.s ? `<div class="spark" data-i="${i}"></div>` : ""}
    </div>`).join("");
  tiles.forEach((t, i) => { const h = document.querySelector(`.spark[data-i="${i}"]`); if (h) Charts.spark(h, t.s, t.c); });
}

/* ── trend chart ── */
function renderTrend(D) {
  const d = D.daily, L = d.map(x => x.date), t = state.trend;
  let opts, legend, sub;
  if (t === "sales") {
    sub = "مبيعات سلة الفعلية مقابل الإيراد الذي تنسبه كل منصة لنفسها";
    opts = { type: "line", labels: L, fmt: (v, ax) => sar(v, ax || false), series: [
      { label: "مبيعات سلة", color: C.salla, values: d.map(x => x.sales), area: true },
      { label: "إيراد Meta (حسب المنصة)", color: C.meta, values: d.map(x => x.rev_meta) },
      { label: "إيراد Snapchat (حسب المنصة)", color: C.snap, values: d.map(x => x.rev_snap) }] };
  } else if (t === "spend") {
    sub = "الإنفاق اليومي بالريال، مكدس حسب المنصة";
    opts = { type: "stack", labels: L, fmt: (v, ax) => sar(v, ax || false), series: [
      { label: "Meta", color: C.meta, values: d.map(x => x.spend_meta) },
      { label: "Snapchat", color: C.snap, values: d.map(x => x.spend_snap) }],
      extra: i => `<div class="r"><span>الإجمالي</span><b>${sar(d[i].spend_meta + d[i].spend_snap)}</b></div>` };
  } else if (t === "roas") {
    sub = "العائد اليومي لكل منصة و MER الفعلي من سلة، مع خط التعادل";
    opts = { type: "line", labels: L, fmt: (v, ax) => ax ? nf(v, 1) + "x" : x2(v), refs: [{ y: D.breakeven, label: "التعادل " + nf(D.breakeven, 2) }, { y: 1, label: "1.00" }],
      series: [
        { label: "MER (سلة)", color: C.salla, values: d.map(x => (x.spend_meta + x.spend_snap) ? x.sales / (x.spend_meta + x.spend_snap) : null) },
        { label: "ROAS Meta", color: C.meta, values: d.map(x => x.spend_meta ? x.rev_meta / x.spend_meta : null) },
        { label: "ROAS Snapchat", color: C.snap, values: d.map(x => x.spend_snap ? x.rev_snap / x.spend_snap : null) }] };
  } else {
    sub = "طلبات سلة اليومية مقابل المشتريات التي تسجلها كل منصة";
    opts = { type: "line", labels: L, fmt: v => nf(v), series: [
      { label: "طلبات سلة", color: C.salla, values: d.map(x => x.orders), area: true },
      { label: "مشتريات Meta", color: C.meta, values: d.map(x => x.purch_meta) },
      { label: "مشتريات Snapchat", color: C.snap, values: d.map(x => x.purch_snap) }] };
  }
  $("#trendSub").textContent = sub;
  legend = opts.series.map(s => `<span><i class="${opts.type === "stack" ? "box" : ""}" style="background:${s.color}"></i>${s.label}</span>`).join("")
    + (opts.refs ? `<span><i class="dash"></i>خط التعادل</span>` : "");
  $("#trendLegend").innerHTML = legend;
  Charts.timeChart($("#trendChart"), opts);
}

/* ── pacing ── */
function renderPacing(D) {
  const p = D.pacing;
  const share = p.target ? Math.min(p.mtd / p.target, 1) : 0;
  const proj = p.target ? Math.min(p.projection / p.target, 1) : 0;
  const timeShare = p.elapsed / p.days;
  const onTrack = p.projection >= p.target;
  $("#pacing").innerHTML = `
    <div class="pace">
      <header class="card-h"><div><h2>التقدم نحو هدف الشهر</h2><p>شهر <span class="num">${p.month}</span> · الهدف ${sar(p.target)} ر.س</p></div>
        <span class="count">${pct(share, 0)}</span></header>
      <div class="pace-top"><span class="big">${sar(p.mtd)} <small style="font-size:13px;color:var(--text-muted)">ر.س</small></span>
        <span class="roas ${onTrack ? "good" : "mid"}">${onTrack ? ICON.up + "على المسار" : ICON.down + "أقل من المسار"}</span></div>
      <div class="bar" title="المحقق، المتوقع، وموضع اليوم من الشهر">
        <u style="width:${proj * 100}%"></u><b style="width:${share * 100}%"></b><em style="inset-inline-start:${timeShare * 100}%"></em></div>
      <div class="legend"><span><i class="box" style="background:var(--salla)"></i>المحقق</span><span><i class="box" style="background:repeating-linear-gradient(135deg,rgba(0,168,136,.5) 0 3px,transparent 3px 6px)"></i>المتوقع بنهاية الشهر</span><span><i style="background:var(--text-primary);width:2px;height:12px"></i>اليوم</span></div>
      <div class="pace-grid">
        <div><small>المتوقع بنهاية الشهر</small><b>${sar(p.projection)}</b></div>
        <div><small>المطلوب يوميًا</small><b>${sar(p.required_daily)}</b></div>
        <div><small>الأيام المتبقية</small><b>${nf(Math.max(p.days - p.elapsed, 0), 1)}</b></div>
      </div>
    </div>`;
}

function renderAlerts(D) {
  const a = D.alerts || [];
  $("#alertCount").textContent = a.length;
  $("#alerts").innerHTML = a.length ? a.map(x => `
    <li class="${x.level}">${ICON[x.level]}<div><b>${esc(x.title)}</b>${x.subject ? `<p class="subj">${bidi(x.subject)}</p>` : ""}<p>${esc(x.body)}</p>
      ${x.platform ? `<span class="tag">${PL[x.platform] || ""}</span>` : ""}</div></li>`).join("")
    : `<li class="info" style="grid-template-columns:1fr"><div class="ok-state">لا توجد تنبيهات في هذه الفترة.</div></li>`;
}

/* ── platform cards ── */
function renderPlatforms(D) {
  $("#platforms").innerHTML = D.platforms.map(p => {
    const steps = [["الظهور", p.impressions], ["النقرات", p.clicks], ["إضافة للسلة", p.atc], ["بدء الدفع", p.checkouts], ["الشراء", p.purchases]];
    const top = Math.max(p.impressions, 1);
    const funnel = steps.map((s, i) => {
      const w = i === 0 ? 100 : Math.max(1.5, Math.pow(s[1] / top, 0.28) * 100);   // compressed scale so tiny steps stay visible
      const conv = i === 0 ? "" : `<small>${pct(steps[i - 1][1] ? s[1] / steps[i - 1][1] : null, i === 1 ? 2 : 1)}</small>`;
      return `<div class="f-row"><span class="lab">${s[0]}</span><span class="track"><b style="width:${w}%"></b></span><span class="val">${nf(s[1])}${conv}</span></div>`;
    }).join("");
    const tz = p.timezone ? `اليوم بتوقيت ${p.timezone === "America/Los_Angeles" ? "المحيط الهادئ (PST)" : p.timezone}` : "";
    return `
    <article class="card plat" style="--c:${C[p.key]}">
      <div class="plat-h"><h2><i></i>${p.label}</h2><div class="meta-info">${tz}${p.native_currency && p.native_currency !== "SAR" ? `<br>الإنفاق الأصلي <span class="num">${nf(p.spend_native, 0)} ${p.native_currency}</span>` : ""}</div></div>
      <div class="plat-kpis">
        <div><small>الإنفاق (ر.س)</small><b>${sar(p.spend)}</b><span class="d">${deltaHTML(p.spend, p.prev_spend)}</span></div>
        <div><small>الإيراد حسب المنصة</small><b>${sar(p.revenue)}</b></div>
        <div><small>ROAS</small><b>${x2(p.roas)}</b><span class="d">${deltaHTML(p.roas, p.prev_roas)}</span></div>
        <div><small>تكلفة الشراء CPA</small><b>${sar(p.cpa)}</b></div>
        <div><small>CPM</small><b>${sar(p.cpm)}</b></div>
        <div><small>CTR</small><b>${pct(p.ctr, 2)}</b></div>
        <div><small>CPC</small><b>${nf(p.cpc, 2)}</b></div>
        <div><small>تحويل النقرة</small><b>${pct(p.cvr, 2)}</b></div>
      </div>
      <div class="vs">
        <div class="side"><small>حسب المنصة</small><b>${nf(p.purchases)}</b> <span>شراء · ${x2(p.roas)}</span></div>
        <div class="mid">نسبة المطابقة<b>${p.claim_ratio ? "×" + nf(p.claim_ratio, 2) : "–"}</b></div>
        <div class="side" style="text-align:left"><small>حسب سلة (UTM)</small><b>${nf(p.utm_orders)}</b> <span>طلب · ${x2(p.utm_roas)}</span></div>
      </div>
      <div class="funnel">${funnel}</div>
    </article>`;
  }).join("");
}

function renderSallaSrc(D) {
  const S = D.salla_src || { sources: [], campaigns: [] };
  $("#sallaSrcCard").hidden = !S.sources.length;
  $("#sallaSrcNote").textContent = S.from ? `أرقام ${S.days} يوم من ${S.from} إلى ${S.to}، والإنفاق محسوب لنفس الأيام` : "";
  $("#sallaSrcTable").innerHTML = `<thead><tr><th>المصدر</th><th>الزيارات</th><th>الطلبات</th><th>المبيعات</th><th>تحويل الزيارة</th><th>الإنفاق</th><th>ROAS سلة</th></tr></thead><tbody>` +
    S.sources.map(r => `<tr><td>${r.label}</td><td class="num">${nf(r.visits)}</td><td class="num">${nf(r.orders)}</td><td class="num">${sar(r.sales)}</td><td class="num">${pct(r.cvr, 2)}</td><td class="num">${r.spend ? sar(r.spend) : "–"}</td><td class="num">${r.roas ? x2(r.roas) : "–"}</td></tr>`).join("") + `</tbody>`;
  $("#sallaCampTable").innerHTML = `<thead><tr><th>الحملة (utm_campaign)</th><th>المصدر</th><th>الزيارات</th><th>الطلبات</th><th>المبيعات</th><th>تحويل الزيارة</th></tr></thead><tbody>` +
    S.campaigns.map(r => `<tr><td>${r.campaign}</td><td>${r.source}</td><td class="num">${nf(r.visits)}</td><td class="num">${nf(r.orders)}</td><td class="num">${sar(r.sales)}</td><td class="num">${pct(r.cvr, 2)}</td></tr>`).join("") + `</tbody>`;
}

/* ── campaigns table ── */
const CAMP_COLS = [
  { k: "name", l: "الحملة" }, { k: "platform", l: "المنصة" },
  { k: "spend", l: "الإنفاق", n: 1, f: v => sar(v) }, { k: "series", l: "اتجاه الإنفاق", nosort: 1 },
  { k: "purchases", l: "مشتريات", n: 1, f: v => nf(v) }, { k: "revenue", l: "الإيراد", n: 1, f: v => sar(v) },
  { k: "roas", l: "ROAS", n: 1 }, { k: "roas3", l: "ROAS آخر 3 أيام", n: 1 },
  { k: "cpa", l: "CPA", n: 1, f: v => sar(v) }, { k: "ctr", l: "CTR", n: 1, f: v => pct(v, 2) }, { k: "cpm", l: "CPM", n: 1, f: v => sar(v, false) },
  { k: "utm_orders", l: "طلبات سلة", n: 1, f: v => nf(v) }, { k: "utm_roas", l: "ROAS سلة", n: 1, f: v => x2(v) },
];
function renderCampaigns(D) {
  const be = D.breakeven;
  let rows = D.campaigns.filter(c => state.camp === "all" || c.platform === state.camp);
  const { key, dir } = state.sort;
  rows = rows.slice().sort((a, b) => {
    const x = a[key], y = b[key];
    if (typeof x === "string") return dir * x.localeCompare(y);
    return dir * ((x ?? -1) - (y ?? -1));
  });
  const tot = rows.reduce((a, c) => { ["spend", "purchases", "revenue", "impressions", "clicks", "utm_orders", "utm_sales"].forEach(k => a[k] = (a[k] || 0) + c[k]); return a; }, {});
  const head = `<thead><tr>${CAMP_COLS.map(c => `<th data-k="${c.k}" class="${c.n ? "n" : ""} ${key === c.k ? "sorted" + (dir > 0 ? " asc" : "") : ""}">${c.l}</th>`).join("")}</tr></thead>`;
  const body = rows.map((c, i) => `<tr>
      <td class="name" title="${esc(c.name)}">${bidi(c.name)}</td>
      <td><span class="pill"><i style="background:${C[c.platform]}"></i>${PL[c.platform]}</span></td>
      <td class="n">${sar(c.spend)}</td>
      <td><span class="mini" data-c="${i}"></span></td>
      <td class="n">${nf(c.purchases)}</td><td class="n">${sar(c.revenue)}</td>
      <td class="n">${roasBadge(c.roas, be)}</td><td class="n">${c.spend3 ? roasBadge(c.roas3, be) : '<span class="muted">–</span>'}</td>
      <td class="n">${sar(c.cpa)}</td><td class="n">${pct(c.ctr, 2)}</td><td class="n">${nf(c.cpm, 1)}</td>
      <td class="n">${c.utm_orders ? nf(c.utm_orders) : '<span class="muted">0</span>'}</td><td class="n">${c.utm_orders ? x2(c.utm_roas) : '<span class="muted">–</span>'}</td>
    </tr>`).join("");
  const foot = `<tfoot><tr><td><b>الإجمالي</b></td><td></td><td class="n"><b>${sar(tot.spend)}</b></td><td></td><td class="n">${nf(tot.purchases)}</td><td class="n">${sar(tot.revenue)}</td>
    <td class="n">${roasBadge(tot.spend ? tot.revenue / tot.spend : null, be)}</td><td></td><td class="n">${sar(tot.purchases ? tot.spend / tot.purchases : null)}</td>
    <td class="n">${pct(tot.impressions ? tot.clicks / tot.impressions : null, 2)}</td><td class="n">${nf(tot.impressions ? tot.spend * 1000 / tot.impressions : null, 1)}</td>
    <td class="n">${nf(tot.utm_orders)}</td><td class="n">${x2(tot.spend ? tot.utm_sales / tot.spend : null)}</td></tr></tfoot>`;
  $("#campTable").innerHTML = head + `<tbody>${body}</tbody>` + foot;
  rows.forEach((c, i) => Charts.spark(document.querySelector(`.mini[data-c="${i}"]`), c.series, C[c.platform], { w: 90, h: 24 }));
  $("#campTable thead").onclick = e => {
    const th = e.target.closest("th"); if (!th) return;
    const col = CAMP_COLS.find(c => c.k === th.dataset.k); if (!col || col.nosort) return;
    state.sort = { key: col.k, dir: state.sort.key === col.k ? -state.sort.dir : (col.n ? -1 : 1) };
    renderCampaigns(state.data);
  };
}

/* ── UTM ── */
const CH_COLOR = { meta: C.meta, snap: C.snap, direct: "#6b7280", google: "#9887ef", x: "#e0533d", tiktok: "#e24d8b", whatsapp: "#0aac23", other: "#8a8f99" };
function renderChannels(D) {
  $("#utmCov").innerHTML = `نسبة الطلبات التي تحمل UTM: <b class="num">${pct(D.utm_coverage, 0)}</b>. الحصة من صافي مبيعات سلة.`;
  const max = Math.max(...D.channels.map(c => c.sales), 1);
  $("#channels").innerHTML = `<div class="blist">${D.channels.map(c => `
    <div class="b-row" style="--c:${CH_COLOR[c.key] || C.muted}">
      <span class="nm"><span class="pill"><i style="background:${CH_COLOR[c.key] || C.muted}"></i>${esc(c.label)}</span></span>
      <span class="t"><b style="width:${(c.sales / max) * 100}%"></b></span>
      <span class="v rtl"><bdi>${sar(c.sales)}</bdi> ر.س · <bdi>${nf(c.orders)}</bdi> طلب · <bdi>${pct(c.share, 0)}</bdi>${c.spend ? ` · عائد <bdi>${x2(c.sales / c.spend)}</bdi>` : ""}</span>
    </div>`).join("")}</div>`;
}
function renderUTM(D) {
  $("#utmTable").innerHTML = `<thead><tr><th>source</th><th>medium</th><th>campaign</th><th class="n">طلبات</th><th class="n">المبيعات</th><th class="n">AOV</th></tr></thead>
    <tbody>${D.utm.map(u => `<tr><td><span class="pill"><i style="background:${CH_COLOR[u.channel] || C.muted}"></i><bdi>${esc(u.source)}</bdi></span></td>
      <td class="muted"><bdi>${esc(u.medium)}</bdi></td><td class="name" title="${esc(u.campaign)}"><bdi>${esc(u.campaign)}</bdi></td>
      <td class="n">${nf(u.orders)}</td><td class="n">${sar(u.sales)}</td><td class="n">${sar(u.aov)}</td></tr>`).join("")}</tbody>`;
}

/* ── Salla blocks ── */
const DAYS = ["الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];
function renderHeat(D) {
  const max = Math.max(...D.heat.flat(), 1);
  let h = `<div class="heat"><span></span>${Array.from({ length: 24 }, (_, i) => `<span class="hx">${i % 3 === 0 ? i : ""}</span>`).join("")}`;
  [6, 0, 1, 2, 3, 4, 5].forEach(wd => {
    h += `<span class="hl">${DAYS[wd]}</span>`;
    D.heat[wd].forEach((v, hr) => {
      const a = v / max;
      h += `<span class="hc" data-v="${v}" data-d="${DAYS[wd]}" data-h="${hr}" style="background:${v ? `rgba(0,168,136,${0.12 + a * 0.88})` : "var(--surface-2)"}"></span>`;
    });
  });
  $("#heat").innerHTML = h + "</div>";
  $("#heat").onmousemove = e => {
    const c = e.target.closest(".hc");
    if (!c) return Charts.hideTip();
    Charts.showTip(e.clientX, e.clientY, `<h4>${c.dataset.d} · ${c.dataset.h}:00</h4><div class="r"><span>طلبات</span><b>${c.dataset.v}</b></div>`);
  };
  $("#heat").onmouseleave = Charts.hideTip;
}
function renderProducts(D) {
  $("#prodTable").innerHTML = `<thead><tr><th>المنتج</th><th class="n">الكمية</th><th class="n">طلبات</th><th class="n">المبيعات</th></tr></thead>
    <tbody>${D.products.map(p => `<tr><td class="name">${bidi(p.name)}</td><td class="n">${nf(p.qty)}</td><td class="n">${nf(p.orders)}</td><td class="n">${sar(p.sales)}</td></tr>`).join("")
    || `<tr><td colspan="4" class="muted">لا توجد بنود منتجات في استجابة سلة</td></tr>`}</tbody>`;
}
const PAY_AR = { mada: "مدى", apple_pay: "Apple Pay", credit_card: "بطاقة ائتمانية", tabby: "تابي", tamara: "تمارا", cod: "الدفع عند الاستلام", bank: "تحويل بنكي", stc_pay: "STC Pay" };
function renderBars(sel, list, key, color) {
  const max = Math.max(...list.map(x => x.sales), 1);
  $(sel).innerHTML = `<div class="blist">${list.map(x => `
    <div class="b-row" style="--c:${color}"><span class="nm">${bidi(PAY_AR[x.name] || x.name)}</span>
    <span class="t"><b style="width:${(x.sales / max) * 100}%"></b></span><span class="v">${sar(x.sales)} · ${nf(x.orders)}</span></div>`).join("")}</div>`;
}
function renderStatuses(D) {
  const tot = D.statuses.reduce((a, s) => a + s.count, 0) || 1;
  $("#statuses").innerHTML = `<div class="blist">${D.statuses.map(s => `
    <div class="b-row" style="--c:${/ملغي|مسترجع|cancel|refund/i.test(s.name) ? "var(--crit)" : C.salla}"><span class="nm">${bidi(s.name)}</span>
    <span class="t"><b style="width:${(s.count / tot) * 100}%"></b></span><span class="v">${nf(s.count)} · ${pct(s.count / tot, 0)}</span></div>`).join("")}</div>`;
}

/* ── settings dialog ── */
async function openSettings() {
  const s = await (await fetch("/api/settings")).json();
  const conn = (key, title, color, connected, desc, fields, extra = "") => `
    <section class="conn" style="--c:${color}">
      <h3>${title}<span class="state ${connected ? "on" : "off"}">${connected ? "متصل" : "غير متصل"}</span></h3>
      <p>${desc}</p><div class="fields">${fields}</div>${extra}</section>`;
  const f = (path, label, val, cls = "", type = "text") => `<label class="${cls}">${label}<input data-path="${path}" type="${type}" value="${esc(val ?? "")}"></label>`;
  $("#setBody").innerHTML = `
    <section class="conn" style="--c:var(--salla)">
      <h3>وضع البيانات<span class="state ${s.mode === "live" ? "on" : "off"}">${s.mode === "live" ? "مباشر" : "تجريبي"}</span></h3>
      <p>في الوضع المباشر تُسحب البيانات من الحسابات المربوطة كل <b class="num">${s.sync_minutes}</b> دقيقة، وتُعاد قراءة آخر <b class="num">${s.restate_days}</b> أيام في كل مرة لأن المنصات تعدّل أرقامها لاحقًا.</p>
      <div class="fields">
        <label>الوضع<select data-path="mode"><option value="demo" ${s.mode === "demo" ? "selected" : ""}>تجريبي</option><option value="live" ${s.mode === "live" ? "selected" : ""}>مباشر</option></select></label>
        ${f("sync_minutes", "دورة المزامنة (دقيقة)", s.sync_minutes, "", "number")}
        ${f("monthly_target", "هدف المبيعات الشهري (ر.س)", s.monthly_target, "", "number")}
        ${f("breakeven_roas", "عائد التعادل", s.breakeven_roas, "", "number")}
        ${f("usd_to_sar", "سعر الدولار بالريال", s.usd_to_sar, "", "number")}
        ${f("public_url", "الرابط العام (اختياري، لـ OAuth عبر نفق)", s.public_url)}
        ${f("owner_password", `كلمة مرورك (النسخة الكاملة) ${s.owner_password_set ? "· محفوظة" : ""}`, "", "", "password")}
        ${f("client_password", `كلمة مرور العميل (نسخة سناب فقط) ${s.client_password_set ? "· محفوظة" : ""}`, "", "", "password")}
      </div>
      <p style="margin-top:10px">العميل يفتح الرابط ويدخل كلمة مروره فيرى نسخة سناب شات فقط على <span class="code">/client</span>. على هذا الجهاز لا يُطلب منك تسجيل دخول.</p>
    </section>
    ${conn("meta", "Meta Marketing API", C.meta, !!s.meta.access_token, "رمز وصول دائم من System User في Business Manager بصلاحية ads_read على حساب sorod.Gifts.",
      f("meta.account_id", "Ad Account ID", s.meta.account_id) + f("meta.access_token", "System User Access Token", s.meta.access_token, "wide"))}
    ${conn("snap", "Snapchat Marketing API", C.snap, s.snap.connected, `أنشئ OAuth App من Business Manager › Business Details، وضع رابط الرجوع: <span class="code">${s.redirects.snap}</span>`,
      f("snap.client_id", "Client ID", s.snap.client_id) + f("snap.client_secret", "Client Secret", s.snap.client_secret) + f("snap.ad_account_id", "Ad Account ID", s.snap.ad_account_id, "wide")
      + `<label>نافذة السحب<select data-path="snap.swipe_window">${["1_DAY", "7_DAY", "28_DAY"].map(w => `<option ${s.snap.swipe_window === w ? "selected" : ""}>${w}</option>`).join("")}</select></label>`
      + `<label>نافذة المشاهدة<select data-path="snap.view_window">${["none", "1_HOUR", "3_HOUR", "6_HOUR", "1_DAY", "7_DAY"].map(w => `<option ${s.snap.view_window === w ? "selected" : ""}>${w}</option>`).join("")}</select></label>`,
      `<div class="row-btns"><button class="btn primary" type="button" data-connect="snap">١. حفظ وربط حساب سناب</button></div>
       <div class="fields" style="margin-top:10px"><label class="wide">٢. بعد الموافقة سيفتح المتصفح صفحة «الرابط غير موجود» على sorodgift.com. انسخ اللينك كاملًا من شريط العنوان والصقه هنا
         <input id="snapPaste" placeholder="https://sorodgift.com/snap-callback?code=..."></label></div>
       <div class="row-btns"><button class="btn" type="button" id="snapPasteBtn">٣. تأكيد الربط</button><span id="snapPasteMsg" class="muted"></span></div>`)}
    ${conn("salla", "Salla Merchant API", C.salla, s.salla.connected, `تطبيق خاص من بوابة شركاء سلة بصلاحية قراءة الطلبات، ورابط الرجوع: <span class="code">${s.redirects.salla}</span>. يحتاج التثبيت بحساب مالك المتجر.`,
      f("salla.client_id", "Client ID", s.salla.client_id) + f("salla.client_secret", "Client Secret", s.salla.client_secret)
      + f("salla.access_token", "أو Access Token مباشر", s.salla.access_token, "wide"),
      `<div class="row-btns"><button class="btn primary" type="button" data-connect="salla">حفظ وربط متجر سلة</button></div>`)}
    <div class="row-btns"><button class="btn primary" type="button" id="saveSet">حفظ</button><button class="btn" type="button" id="fullSync">مزامنة كاملة من البداية</button></div>`;
  async function saveSettings() {
    const body = {};
    document.querySelectorAll("#setBody [data-path]").forEach(i => {
      const [a, b] = i.dataset.path.split(".");
      let v = i.type === "number" ? parseFloat(i.value) : i.value.trim();
      if (b) { body[a] = body[a] || {}; body[a][b] = v; } else body[a] = v;
    });
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return r.ok;
  }
  $("#saveSet").onclick = async () => { await saveSettings(); $("#settings").close(); setTimeout(() => load(), 1500); };
  document.querySelectorAll("[data-connect]").forEach(b => b.onclick = async () => {
    const name = b.dataset.connect;
    const id = document.querySelector(`[data-path="${name}.client_id"]`).value.trim();
    const sec = document.querySelector(`[data-path="${name}.client_secret"]`).value.trim();
    if (!id || !sec) { alert("الصق Client ID و Client Secret في الخانات أولًا."); return; }
    if (!(await saveSettings())) { alert("تعذر الحفظ، حاول مرة أخرى."); return; }
    window.open(`/oauth/${name}/start`, "_blank");
  });
  $("#snapPasteBtn").onclick = async () => {
    const r = await fetch("/api/oauth/paste", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "snap", url: $("#snapPaste").value }) });
    const j = await r.json();
    $("#snapPasteMsg").textContent = r.ok ? "تم ربط سناب بنجاح، بدأت المزامنة." : (j.detail || "فشل الربط");
  };
  $("#fullSync").onclick = async () => { await fetch("/api/sync?full=true", { method: "POST" }); $("#settings").close(); setTimeout(load, 2000); };
  $("#settings").showModal();
}

/* ── wiring ── */
document.querySelectorAll("#presets button").forEach(b => b.onclick = () => setPreset(b.dataset.p));
["#dFrom", "#dTo"].forEach(s => $(s).onchange = () => {
  state.from = $("#dFrom").value; state.to = $("#dTo").value; state.preset = null;
  document.querySelectorAll("#presets button").forEach(x => x.classList.remove("on")); load();
});
document.querySelectorAll("#trendTabs button").forEach(b => b.onclick = () => {
  state.trend = b.dataset.t; document.querySelectorAll("#trendTabs button").forEach(x => x.classList.toggle("on", x === b)); renderTrend(state.data);
});
document.querySelectorAll("#campFilter button").forEach(b => b.onclick = () => {
  state.camp = b.dataset.f; document.querySelectorAll("#campFilter button").forEach(x => x.classList.toggle("on", x === b)); renderCampaigns(state.data);
});
$("#syncBtn").onclick = async () => { await fetch("/api/sync", { method: "POST" }); $("#syncBtn").classList.add("spin"); setTimeout(() => load(), 2500); };
$("#settingsBtn").onclick = openSettings;
let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => state.data && renderTrend(state.data), 150); });
setInterval(() => { if (state.preset) setPresetSilent(); }, 5 * 60 * 1000);
function setPresetSilent() { load(true); }
setPreset("14");
