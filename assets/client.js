/* Client view (/client and GitHub Pages): Snapchat and Meta (Meta shown as "connection in progress"
   until its data arrives), plus Salla store totals (sales, orders, AOV) when the payload carries them (D.salla).
   No UTM, alerts, break-even or tracking-gap content. */
(function () {
  if (!window.CLIENT_MODE && location.pathname !== "/client") return;
  document.body.classList.add("client");
  document.title = "سرود · أداء الحملات الإعلانية";
  document.querySelector("h1").innerHTML = "سرود <span>أداء الحملات الإعلانية</span>";
  document.querySelector(".sub").textContent = "سلة · Snapchat · Meta · Google Ads · X";
  const tabs = document.querySelectorAll("#trendTabs button");
  ["الإيراد", "الإنفاق", "العائد", "المشتريات"].forEach((t, i) => { tabs[i].textContent = t; });
  document.querySelector(".top-actions").insertAdjacentHTML("beforeend", '<a class="logout" href="/logout">خروج</a>');
  const campHeadP = document.querySelector("#campTable").closest("section").querySelector(".card-h p");

  // monthly target (Salla gross sales) and the ROAS goal: all-platform spend against total website sales
  const TARGET = { sales: 300000, roas: 4 };
  const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  document.querySelector(".filters").insertAdjacentHTML("beforebegin", '<section class="card goal" id="goal" hidden></section>');
  document.querySelector("#platforms").insertAdjacentHTML("beforebegin", '<section class="card" id="compare" hidden></section>');

  // light / dark switch, remembered on this device (index.html applies the saved choice before first paint)
  const SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
  const root = document.documentElement;
  document.querySelector(".top-actions").insertAdjacentHTML("afterbegin", '<button class="btn ghost" id="themeBtn"></button>');
  const themeBtn = document.getElementById("themeBtn");
  const paintThemeBtn = () => {
    const light = root.dataset.theme === "light";
    themeBtn.innerHTML = (light ? MOON : SUN) + (light ? "الوضع الليلي" : "الوضع النهاري");
  };
  paintThemeBtn();
  themeBtn.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
    try { localStorage.setItem("sorod_theme", root.dataset.theme); } catch (e) {}
    paintThemeBtn();
    if (state.data) render();
  });

  const neutral = v => `<span class="roas">${x2(v)}</span>`;
  const platOf = (D, key) => D.platforms.find(p => p.key === key);
  const hasMeta = D => !!platOf(D, "meta");
  const multi = D => D.platforms.length > 1;   // more than one ad platform: show per-platform splits
  const keys = D => D.platforms.map(p => p.key);

  window.render = function () {
    const D = state.data;
    const both = multi(D);
    campHeadP.textContent = both
      ? "أرقام حملات كل منصة كما تظهر في مدير الإعلانات، قابلة للفرز بالضغط على عنوان العمود"
      : "أرقام حملات سناب شات كما تظهر في مدير الإعلانات، قابلة للفرز بالضغط على عنوان العمود";
    $("#cmpText").innerHTML = `${D.range.days} يوم · مقارنة بالفترة السابقة <span class="num">${D.range.prev_from} → ${D.range.prev_to}</span>`;
    renderSync(D);
    if (typeof renderSallaSrc === "function") renderSallaSrc(D);
    $("#syncText").textContent = $("#syncText").textContent.replace(" · مباشر", "").replace(" · تجريبي", "");
    renderGoal(D);
    renderKPIs(D);
    renderTrend(D);
    renderCompare(D);
    renderPlatforms(D);
    renderCampaigns(D);
    const m = platOf(D, "meta"), g = platOf(D, "google"), xp = platOf(D, "x");
    $("#foot").innerHTML = `
      <span>المبالغ بالريال السعودي، وإنفاق سناب شات محوّل من الدولار بسعر <b class="num">${D.usd_to_sar}</b></span>
      <span>يوم سناب شات محسوب بتوقيت الحساب الإعلاني (المحيط الهادئ)${m ? `، ويوم ميتا بتوقيت حسابه (${esc(m.timezone || "")})` : ""}${g ? "، ويوم Google Ads بتوقيت الرياض" : ""}${xp ? "، ويوم X بتوقيت الرياض" : ""}</span>
      <span>بيانات الإعلانات تتحدث تلقائيًا كل 5 دقائق</span>
      ${D.salla ? `<span>أرقام متجر سلة من تقارير المتجر بتوقيت الرياض، وتتحدث مرتين يوميًا (10 صباحًا و10 مساءً)، آخر تحديث <span class="num">${(D.salla.updated_at || "").replace("T", " ").slice(0, 16)}</span></span>` : ""}`;
  };

  /* ── monthly target: progress, what is left, what each remaining day needs, and the ROAS budget ── */
  function renderGoal(D) {
    const M = D.month, host = $("#goal");
    if (!M || !D.salla) { host.hidden = true; return; }
    host.hidden = false;
    const T = TARGET.sales, R = TARGET.roas;
    const done = M.net, left = Math.max(T - done, 0);
    const daysLeft = M.dim - M.dom + 1;                       // today still counts as a selling day
    const perDay = left / daysLeft;
    // pace and ROAS use finished days only: today's ad spend updates every 5 minutes, Salla twice a day
    const past = M.days.filter(d => d.date < M.today);
    const fin = past.length ? past : M.days.filter(d => !d.future);
    const salesF = fin.reduce((a, d) => a + d.net, 0), spendF = fin.reduce((a, d) => a + d.spend, 0);
    const expF = T * fin.length / M.dim, gap = salesF - expF;
    const avg = salesF / fin.length, forecast = avg * M.dim;
    const roas = spendF ? salesF / spendF : null;
    const budget = T / R, budgetLeft = budget - M.spend;
    const plan = T / M.dim;
    const ok = (good, txt) => `<span class="tag ${good ? "good" : "bad"}">${txt}</span>`;
    const finLbl = past.length ? "حتى نهاية أمس" : "اليوم";
    const split = Object.keys(M.spend_by).length > 1 ? Object.entries(M.spend_by).map(([k, v]) => `${PL[k]} ${sar(v, true)}`).join(" · ") : "";
    const mName = MONTHS[+M.today.slice(5, 7) - 1];

    host.innerHTML = `
      <header class="card-h">
        <div><h2>هدف شهر ${mName}</h2><p>هدف صافي المبيعات (بعد الخصومات) <b class="num">${sar(T)}</b> ر.س، وهدف العائد <b class="num">${R}x</b> (صافي مبيعات المتجر ÷ إنفاق كل المنصات)</p></div>
        <span class="count">اليوم ${M.dom} من ${M.dim}</span>
      </header>
      <div class="goal-grid">
        <div class="goal-main">
          <div class="pace-top">
            <div><small class="lbl">المحقق من صافي المبيعات</small><div class="big">${sar(done)} <small>/ ${sar(T, true)} ر.س</small></div></div>
            <div class="big pctv">${pct(done / T, 1)}</div>
          </div>
          <div class="bar"><b style="width:${Math.min(done / T, 1) * 100}%"></b><em style="inset-inline-start:${expF / T * 100}%" title="المفروض ${finLbl}"></em></div>
          <div class="bar-cap"><span>الخط العمودي = المفروض نكون وصلنا له ${finLbl} (${sar(expF)} ر.س)</span></div>
          <div class="g-tiles">
            <div><small>المتبقي من الهدف</small><b>${sar(left)}</b><span>ر.س</span></div>
            <div class="hl"><small>المطلوب يوميًا من اليوم</small><b>${sar(perDay)}</b><span>ر.س لمدة ${daysLeft} ${daysLeft > 10 || daysLeft < 3 ? "يوم" : "أيام"}</span></div>
            <div><small>متوسطنا اليومي الفعلي</small><b>${sar(avg)}</b><span>${ok(avg >= plan, `الخطة ${sar(plan)} يوميًا`)}</span></div>
            <div><small>الفرق عن الخطة ${finLbl}</small><b class="${gap >= 0 ? "pos" : "neg"}">${gap >= 0 ? "+" : "−"}${sar(Math.abs(gap))}</b><span>${gap >= 0 ? "متقدمين على الخطة" : "متأخرين عن الخطة"}</span></div>
            <div><small>المتوقع نهاية الشهر بنفس المعدل</small><b>${sar(forecast)}</b><span>${ok(forecast >= T, pct(forecast / T, 0) + " من الهدف")}</span></div>
            <div><small>طلبات الشهر</small><b>${nf(M.orders)}</b><span>متوسط الطلب ${sar(M.orders ? done / M.orders : null)} ر.س</span></div>
          </div>
        </div>
        <div class="goal-roas">
          <small class="lbl">العائد الفعلي للشهر ${finLbl}</small>
          <div class="big ${roas != null && roas >= R ? "pos" : "neg"}">${x2(roas)}</div>
          <div>${ok(roas != null && roas >= R, roas == null ? "–" : roas >= R ? `فوق الهدف ${R}x` : `تحت الهدف ${R}x`)}</div>
          <ul>
            <li><span>إنفاق الإعلانات هذا الشهر</span><b>${sar(M.spend)}</b></li>
            ${split ? `<li class="sub"><span>${split}</span></li>` : ""}
            <li><span>ميزانية الشهر عند عائد ${R}x</span><b>${sar(budget)}</b></li>
            <li><span>المتبقي من الميزانية</span><b class="${budgetLeft >= 0 ? "" : "neg"}">${sar(budgetLeft)}</b></li>
            <li><span>الإنفاق اليومي المناسب للباقي</span><b>${sar(Math.max(budgetLeft, 0) / daysLeft)}</b></li>
          </ul>
        </div>
      </div>
      <div class="legend"><span><i style="background:${C.salla}"></i>صافي المبيعات التراكمي</span><span><i class="dash"></i>خط الهدف</span></div>
      <div class="chart goal-chart" id="goalChart"></div>`;
    let acc = 0;
    const cum = M.days.map(d => d.future ? null : (acc += d.net));
    Charts.timeChart($("#goalChart"), { type: "line", labels: M.days.map(d => d.date), fmt: (v, ax) => sar(v, ax || false),
      series: [{ label: "صافي المبيعات التراكمي", color: C.salla, values: cum, area: true },
               { label: "خط الهدف", color: "var(--text-secondary)", values: M.days.map((d, i) => T * (i + 1) / M.dim), dash: true }] });
  }

  /* ── platforms vs Salla, stacked: each platform's own numbers, then the store's real totals ── */
  function renderCompare(D) {
    const host = $("#compare"), k = D.kpi;
    if (!D.salla) { host.hidden = true; return; }
    host.hidden = false;
    const row = r => `
      <div class="cmp-row" style="--c:${r.c}">
        <div class="cmp-name"><i></i><div><b>${r.name}</b><small>${r.sub}</small></div></div>
        <div><small>الإنفاق</small><b>${sar(r.spend)}</b></div>
        <div><small>${r.key === "salla" ? "الطلبات الفعلية" : "الطلبات"}</small><b>${nf(r.orders)}</b></div>
        <div><small>${r.key === "salla" ? "صافي المبيعات" : "الإيراد"}</small><b>${sar(r.rev)}</b></div>
        <div><small>ROAS</small><b class="${r.key === "salla" ? (r.roas >= TARGET.roas ? "pos" : "neg") : ""}">${x2(r.roas)}</b></div>
        <div><small>تكلفة الطلب</small><b>${sar(r.cpa)}</b></div>
        <div><small>متوسط الطلب</small><b>${sar(r.aov)}</b></div>
      </div>`;
    const rows = D.platforms.map(p => ({ key: p.key, name: p.label, c: C[p.key], sub: "كما تسجلها المنصة",
      spend: p.spend, orders: p.purchases, rev: p.revenue, roas: p.roas, cpa: p.cpa, aov: p.aov }));
    if (rows.length > 1) rows.push({ key: "ads", name: "المنصات مجتمعة", c: "var(--text-secondary)", sub: "مجموع ما سجلته المنصات",
      spend: k.spend, orders: k.purch, rev: k.rev, roas: k.roas, cpa: k.cpa, aov: k.purch ? k.rev / k.purch : null });
    rows.push({ key: "salla", name: "سلة", c: C.salla, sub: "الأرقام الفعلية للمتجر",
      spend: k.spend, orders: k.orders, rev: k.net_sales, roas: k.spend ? k.net_sales / k.spend : null, cpa: k.orders ? k.spend / k.orders : null, aov: k.orders ? k.net_sales / k.orders : null });

    const po = k.purch, so = k.orders, diff = po - so, max = Math.max(po, so, 1);
    const verdict = !so && !po ? "لا توجد طلبات في هذه الفترة"
      : diff > 0 ? `المنصات سجّلت <b class="num">${nf(diff)}</b> طلب أكثر من طلبات سلة الفعلية، لأن العميل الواحد قد يشاهد إعلان أكثر من منصة فتنسب كل منصة الطلب لنفسها`
      : diff < 0 ? `سلة سجّلت <b class="num">${nf(-diff)}</b> طلب أكثر مما سجلته المنصات، وهي طلبات جاءت من مصادر أخرى (بحث، زيارة مباشرة، تواصل) أو لم تلتقطها المنصات`
      : "طلبات المنصات مطابقة لطلبات سلة في هذه الفترة";
    host.innerHTML = `
      <header class="card-h"><div><h2>مقارنة المنصات بسلة</h2><p>أرقام كل منصة كما تسجلها لنفسها، وتحتها أرقام المتجر الفعلية لنفس الفترة. عائد سلة = صافي المبيعات بعد الخصومات ÷ إنفاق كل المنصات</p></div></header>
      <div class="cmp-list">${rows.map(row).join("")}</div>
      <div class="cmp-verdict">
        <div class="cmp-bars">
          <div><span>طلبات المنصات</span><i><b style="width:${po / max * 100}%;background:${C.meta}"></b></i><em class="num">${nf(po)}</em></div>
          <div><span>طلبات سلة</span><i><b style="width:${so / max * 100}%;background:${C.salla}"></b></i><em class="num">${nf(so)}</em></div>
        </div>
        <p>${verdict}</p>
      </div>`;
  }

  window.renderKPIs = function (D) {
    const k = D.kpi, p = D.prev, days = D.daily, both = multi(D);
    const store = D.salla ? [
      { l: "إجمالي المبيعات", v: sar(k.sales), u: "ر.س", d: deltaHTML(k.sales, p.sales), sp: days.map(x => x.sales), c: C.salla, hero: true, note: "متجر سلة قبل الخصومات" },
      { l: "صافي المبيعات بعد الخصومات", v: sar(k.net_sales), u: "ر.س", d: deltaHTML(k.net_sales, p.net_sales), sp: days.map(x => x.net_sales), c: C.salla, note: `الخصومات ${sar(k.discounts)} ر.س` },
      { l: "عدد الطلبات", v: nf(k.orders), d: deltaHTML(k.orders, p.orders), sp: days.map(x => x.orders), c: C.salla, note: "طلبات المتجر" },
      { l: "متوسط قيمة طلب المتجر", ab: "AOV", v: sar(k.aov), u: "ر.س", d: deltaHTML(k.aov, p.aov), sp: days.map(x => x.orders ? x.net_sales / x.orders : null), c: C.salla, note: "صافي المبيعات ÷ الطلبات" },
      both
        ? { l: "حصة الإعلانات من المبيعات", v: pct(k.ads_share), d: deltaHTML(k.ads_share, p.ads_share, false, true), sp: days.map(x => x.net_sales ? x.rev / x.net_sales : null), c: C.salla, note: "إيراد المنصات ÷ صافي المبيعات" }
        : { l: "حصة سناب شات من المبيعات", v: pct(k.snap_share), d: deltaHTML(k.snap_share, p.snap_share, false, true), sp: days.map(x => x.net_sales ? x.rev_snap / x.net_sales : null), c: C.salla, note: "إيراد سناب ÷ صافي المبيعات" },
    ] : [];
    const by = (f, fmt) => both ? keys(D).map(key => `${PL[key]} ${fmt(k[f + "_" + key])}`).join(" · ") : "";
    const split = by("spend", v => sar(v, true));
    const ads = [
      { l: both ? "إجمالي الإنفاق الإعلاني" : "إنفاق سناب شات", v: sar(k.spend), u: "ر.س", d: deltaHTML(k.spend, p.spend), sp: days.map(x => x.spend), hero: !D.salla, note: split },
      { l: "الإيراد المحقق", v: sar(k.rev), u: "ر.س", d: deltaHTML(k.rev, p.rev), sp: days.map(x => x.rev), note: by("rev", v => sar(v, true)) },
      D.salla
        ? { l: "العائد على الإنفاق", ab: "ROAS", v: x2(k.spend ? k.net_sales / k.spend : null), d: deltaHTML(k.spend ? k.net_sales / k.spend : null, p.spend ? p.net_sales / p.spend : null), sp: days.map(x => x.spend ? x.net_sales / x.spend : null), note: "صافي مبيعات المتجر ÷ إجمالي الإنفاق" + (both ? " · " + by("roas", x2) : "") }
        : { l: "العائد على الإنفاق", ab: "ROAS", v: x2(k.roas), d: deltaHTML(k.roas, p.roas), sp: days.map(x => x.spend ? x.rev / x.spend : null), note: by("roas", x2) },
      { l: "عمليات الشراء", v: nf(k.purch), d: deltaHTML(k.purch, p.purch), sp: days.map(x => x.purch), note: by("purch", nf) },
      { l: "تكلفة عملية الشراء", ab: "CPA", v: sar(k.cpa), u: "ر.س", d: deltaHTML(k.cpa, p.cpa, true) },
    ];
    if (!both) {
      const s = platOf(D, "snap") || {};
      if (!D.salla) ads.push({ l: "متوسط قيمة طلب سناب", ab: "AOV", v: sar(s.aov), u: "ر.س" });
      ads.push({ l: "تكلفة الألف ظهور", ab: "CPM", v: sar(s.cpm), u: "ر.س", note: `${sar(s.impressions, true)} ظهور` },
        { l: "نسبة النقر", ab: "CTR", v: pct(s.ctr, 2), note: `${nf(s.clicks)} نقرة` });
    }
    const tiles = [...store, ...ads];
    $("#kpis").innerHTML = tiles.map((t, i) => `
      <div class="kpi ${t.hero ? "hero" : ""}" style="animation-delay:${i * 40}ms">
        <div class="l">${t.l}${t.ab ? `<abbr>${t.ab}</abbr>` : ""}</div>
        <div class="v">${t.v}${t.u ? `<small>${t.u}</small>` : ""}</div>
        <div class="d">${t.d || ""}<span>${t.note || ""}</span></div>
        ${t.sp ? `<div class="spark" data-i="${i}"></div>` : ""}
      </div>`).join("");
    tiles.forEach((t, i) => { const h = document.querySelector(`.spark[data-i="${i}"]`); if (h) Charts.spark(h, t.sp, t.c || (both ? C.muted : C.snap)); });
  };

  window.renderTrend = function (D) {
    const d = D.daily, L = d.map(x => x.date), t = state.trend, K = keys(D);
    const perPlat = (field, extra = {}) => K.map(k => ({ label: PL[k], color: C[k], values: d.map(x => x[field + "_" + k]), ...extra }));
    let opts, sub;
    if (t === "sales") {
      sub = D.salla ? "مبيعات المتجر اليومية مقابل الإيراد المحقق من الحملات" : "الإيراد اليومي المحقق من الحملات";
      const ser = K.map(k => ({ label: "إيراد " + PL[k], color: C[k], values: d.map(x => x["rev_" + k]), area: !D.salla && K.length === 1 }));
      if (D.salla) ser.unshift({ label: "إجمالي المبيعات", color: C.salla, values: d.map(x => x.sales), area: true },
        { label: "صافي المبيعات بعد الخصومات", color: "#7fd8c4", values: d.map(x => x.net_sales) });
      opts = { type: "line", labels: L, fmt: (v, ax) => sar(v, ax || false), series: ser };
    } else if (t === "spend") {
      sub = K.length > 1 ? "الإنفاق اليومي بالريال لكل منصة" : "الإنفاق اليومي بالريال";
      opts = { type: "stack", labels: L, fmt: (v, ax) => sar(v, ax || false), series: perPlat("spend") };
    } else if (t === "roas") {
      sub = D.salla ? "عائد اليوم = صافي مبيعات المتجر في اليوم ÷ إجمالي إنفاق كل المنصات في نفس اليوم، وتحته عائد كل منصة كما تسجله" : "العائد اليومي على الإنفاق لكل منصة";
      const ser = K.map(k => ({ label: "ROAS " + PL[k], color: C[k], values: d.map(x => x["spend_" + k] ? x["rev_" + k] / x["spend_" + k] : null), area: !D.salla && K.length === 1 }));
      if (D.salla) ser.unshift({ label: "ROAS الإجمالي (صافي مبيعات المتجر ÷ كل الإنفاق)", color: C.salla, values: d.map(x => x.spend ? x.net_sales / x.spend : null), area: true });
      opts = { type: "line", labels: L, fmt: (v, ax) => ax ? nf(v, 1) + "x" : x2(v), series: ser };
    } else {
      sub = "عمليات الشراء اليومية";
      opts = { type: "stack", labels: L, fmt: v => nf(v), series: perPlat("purch") };
    }
    $("#trendSub").textContent = sub;
    $("#trendLegend").innerHTML = opts.series.length > 1 ? opts.series.map(x => `<span><i style="background:${x.color}"></i>${x.label}</span>`).join("") : "";
    Charts.timeChart($("#trendChart"), opts);
  };

  function platCard(p) {
    const steps = [["الظهور", p.impressions], ["النقرات", p.clicks], ["إضافة للسلة", p.atc], ["بدء الدفع", p.checkouts], ["الشراء", p.purchases]]
      .filter(x => (p.key !== "google" && p.key !== "x") || (x[0] !== "إضافة للسلة" && x[0] !== "بدء الدفع"));   // Google's and X's tables only carry the Purchases goal
    const top = Math.max(p.impressions || 0, 1);
    const funnel = steps.map((s, i) => {
      const w = i === 0 ? 100 : Math.max(1.5, Math.pow((s[1] || 0) / top, 0.28) * 100);
      const r = i && steps[i - 1][1] ? s[1] / steps[i - 1][1] : null;
      const conv = i === 0 || r == null || r > 1 ? "" : `<small>${pct(r, i === 1 ? 2 : 1)}</small>`;
      return `<div class="f-row"><span class="lab">${s[0]}</span><span class="track"><b style="width:${w}%"></b></span><span class="val">${nf(s[1])}${conv}</span></div>`;
    }).join("");
    const info = p.key === "snap"
      ? `الإنفاق الأصلي <span class="num">${nf(p.spend_native, 0)} ${p.native_currency || "USD"}</span>`
      : p.key === "google" ? "حملات البحث"
      : p.key === "x" ? `إعلانات X · الإنفاق الأصلي <span class="num">${nf(p.spend_native, 0)} ${p.native_currency || "USD"}</span>`
      : `Facebook · Instagram${(p.native_currency || "SAR").toUpperCase() !== "SAR" ? ` · الإنفاق الأصلي <span class="num">${nf(p.spend_native, 0)} ${p.native_currency}</span>` : ""}`;
    return `
      <article class="card plat" style="--c:${C[p.key]}">
        <div class="plat-h"><h2><i></i>${p.label}</h2><div class="meta-info">${info}</div></div>
        <div class="plat-kpis">
          <div><small>الإنفاق (ر.س)</small><b>${sar(p.spend)}</b></div>
          <div><small>الإيراد</small><b>${sar(p.revenue)}</b></div>
          <div><small>ROAS</small><b>${x2(p.roas)}</b></div>
          <div><small>CPA</small><b>${sar(p.cpa)}</b></div>
          <div><small>CPM</small><b>${sar(p.cpm)}</b></div>
          <div><small>CTR</small><b>${pct(p.ctr, 2)}</b></div>
          <div><small>CPC</small><b>${nf(p.cpc, 2)}</b></div>
          <div><small>معدل التحويل</small><b>${pct(p.cvr, 2)}</b></div>
        </div>
        <h3 style="margin:18px 0 10px;font-size:13px;font-weight:600;color:var(--text-secondary)">مسار العميل من الظهور حتى الشراء</h3>
        <div class="funnel">${funnel}</div>
      </article>`;
  }

  const metaPending = `
      <article class="card plat pending" style="--c:${C.meta}">
        <div class="plat-h"><h2><i></i>Meta</h2><div class="meta-info">Facebook · Instagram</div></div>
        <div class="plat-kpis ghost-kpis">
          <div><small>الإنفاق (ر.س)</small><b>–</b></div><div><small>الإيراد</small><b>–</b></div>
          <div><small>ROAS</small><b>–</b></div><div><small>CPA</small><b>–</b></div>
        </div>
        <div class="pending-box">
          <svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>
          <b>جاري استكمال ربط حساب Meta</b>
          <p>ستظهر أرقام حملات فيسبوك وإنستغرام هنا تلقائيًا فور اكتمال صلاحيات الربط البرمجي للحساب.</p>
        </div>
      </article>`;

  window.renderPlatforms = function (D) {
    $("#platforms").innerHTML = D.platforms.map(platCard).join("") + (hasMeta(D) ? "" : metaPending);
  };

  const COLS = [
    { k: "name", l: "الحملة" }, { k: "platform", l: "المنصة", multi: 1 }, { k: "spend", l: "الإنفاق", n: 1 }, { k: "series", l: "اتجاه الإنفاق", nosort: 1 },
    { k: "impressions", l: "الظهور", n: 1 }, { k: "ctr", l: "CTR", n: 1 }, { k: "cpm", l: "CPM", n: 1 },
    { k: "purchases", l: "المشتريات", n: 1 }, { k: "revenue", l: "الإيراد", n: 1 }, { k: "roas", l: "ROAS", n: 1 }, { k: "cpa", l: "CPA", n: 1 },
  ];
  window.renderCampaigns = function (D) {
    const { key, dir } = state.sort;
    const cols = COLS.filter(c => !c.multi || multi(D));
    const rows = D.campaigns.slice().sort((a, b) => {
      const x = a[key], y = b[key];
      return typeof x === "string" ? dir * x.localeCompare(y) : dir * ((x ?? -1) - (y ?? -1));
    });
    const tot = rows.reduce((a, c) => { ["spend", "purchases", "revenue", "impressions", "clicks"].forEach(k => a[k] = (a[k] || 0) + (c[k] || 0)); return a; }, {});
    const plat = c => multi(D) ? `<td><span class="pill"><i style="background:${C[c.platform]}"></i>${PL[c.platform]}</span></td>` : "";
    const head = `<thead><tr>${cols.map(c => `<th data-k="${c.k}" class="${c.n ? "n" : ""} ${key === c.k ? "sorted" + (dir > 0 ? " asc" : "") : ""}">${c.l}</th>`).join("")}</tr></thead>`;
    const body = rows.map((c, i) => `<tr>
        <td class="name" title="${esc(c.name)}">${bidi(c.name)}</td>${plat(c)}<td class="n">${sar(c.spend)}</td><td><span class="mini" data-c="${i}"></span></td>
        <td class="n">${nf(c.impressions)}</td><td class="n">${pct(c.ctr, 2)}</td><td class="n">${nf(c.cpm, 1)}</td>
        <td class="n">${nf(c.purchases)}</td><td class="n">${sar(c.revenue)}</td><td class="n">${neutral(c.roas)}</td><td class="n">${sar(c.cpa)}</td></tr>`).join("")
      || `<tr><td colspan="${cols.length}" class="muted">لا توجد حملات بإنفاق في هذه الفترة</td></tr>`;
    const foot = `<tfoot><tr><td><b>الإجمالي</b></td>${multi(D) ? "<td></td>" : ""}<td class="n"><b>${sar(tot.spend)}</b></td><td></td><td class="n">${nf(tot.impressions)}</td>
      <td class="n">${pct(tot.impressions ? tot.clicks / tot.impressions : null, 2)}</td><td class="n">${nf(tot.impressions ? tot.spend * 1000 / tot.impressions : null, 1)}</td>
      <td class="n">${nf(tot.purchases)}</td><td class="n">${sar(tot.revenue)}</td><td class="n">${neutral(tot.spend ? tot.revenue / tot.spend : null)}</td>
      <td class="n">${sar(tot.purchases ? tot.spend / tot.purchases : null)}</td></tr></tfoot>`;
    $("#campTable").innerHTML = head + `<tbody>${body}</tbody>` + foot;
    rows.forEach((c, i) => Charts.spark(document.querySelector(`.mini[data-c="${i}"]`), c.series, C[c.platform] || C.snap, { w: 90, h: 24 }));
    $("#campTable thead").onclick = e => {
      const th = e.target.closest("th"); if (!th) return;
      const col = cols.find(c => c.k === th.dataset.k); if (!col || col.nosort) return;
      state.sort = { key: col.k, dir: state.sort.key === col.k ? -state.sort.dir : (col.n ? -1 : 1) };
      renderCampaigns(state.data);
    };
  };
})();
