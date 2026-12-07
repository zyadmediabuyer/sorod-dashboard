/* Client view (/client and GitHub Pages): Snapchat and Meta (Meta shown as "connection in progress"
   until its data arrives), plus Salla store totals (sales, orders, AOV) when the payload carries them (D.salla).
   No UTM, alerts, break-even or tracking-gap content. */
(function () {
  if (!window.CLIENT_MODE && location.pathname !== "/client") return;
  document.body.classList.add("client");
  document.title = "سرود · أداء الحملات الإعلانية";
  document.querySelector("h1").innerHTML = "سرود <span>أداء الحملات الإعلانية</span>";
  document.querySelector(".sub").textContent = "سلة · Snapchat · Meta";
  const tabs = document.querySelectorAll("#trendTabs button");
  ["الإيراد", "الإنفاق", "العائد", "المشتريات"].forEach((t, i) => { tabs[i].textContent = t; });
  document.querySelector(".top-actions").insertAdjacentHTML("beforeend", '<a class="logout" href="/logout">خروج</a>');
  const campHeadP = document.querySelector("#campTable").closest("section").querySelector(".card-h p");

  const neutral = v => `<span class="roas">${x2(v)}</span>`;
  const platOf = (D, key) => D.platforms.find(p => p.key === key);
  const hasMeta = D => !!platOf(D, "meta");
  const keys = D => D.platforms.map(p => p.key);

  window.render = function () {
    const D = state.data;
    const both = hasMeta(D);
    campHeadP.textContent = both
      ? "أرقام حملات سناب شات وميتا كما تظهر في مدير الإعلانات، قابلة للفرز بالضغط على عنوان العمود"
      : "أرقام حملات سناب شات كما تظهر في مدير الإعلانات، قابلة للفرز بالضغط على عنوان العمود";
    $("#cmpText").innerHTML = `${D.range.days} يوم · مقارنة بالفترة السابقة <span class="num">${D.range.prev_from} → ${D.range.prev_to}</span>`;
    renderSync(D);
    $("#syncText").textContent = $("#syncText").textContent.replace(" · مباشر", "").replace(" · تجريبي", "");
    renderKPIs(D);
    renderTrend(D);
    renderPlatforms(D);
    renderCampaigns(D);
    const m = platOf(D, "meta");
    $("#foot").innerHTML = `
      <span>المبالغ بالريال السعودي، وإنفاق سناب شات محوّل من الدولار بسعر <b class="num">${D.usd_to_sar}</b></span>
      <span>يوم سناب شات محسوب بتوقيت الحساب الإعلاني (المحيط الهادئ)${m ? `، ويوم ميتا بتوقيت حسابه (${esc(m.timezone || "")})` : ""}</span>
      <span>بيانات الإعلانات تتحدث تلقائيًا كل 30 دقيقة</span>
      ${D.salla ? `<span>أرقام متجر سلة من تقارير المتجر بتوقيت الرياض، وتتحدث مرتين يوميًا (10 صباحًا و10 مساءً)، آخر تحديث <span class="num">${(D.salla.updated_at || "").replace("T", " ").slice(0, 16)}</span></span>` : ""}`;
  };

  window.renderKPIs = function (D) {
    const k = D.kpi, p = D.prev, days = D.daily, both = hasMeta(D);
    const store = D.salla ? [
      { l: "إجمالي المبيعات", v: sar(k.sales), u: "ر.س", d: deltaHTML(k.sales, p.sales), sp: days.map(x => x.sales), c: C.salla, hero: true, note: "متجر سلة قبل الخصومات" },
      { l: "صافي المبيعات بعد الخصومات", v: sar(k.net_sales), u: "ر.س", d: deltaHTML(k.net_sales, p.net_sales), sp: days.map(x => x.net_sales), c: C.salla, note: `الخصومات ${sar(k.discounts)} ر.س` },
      { l: "عدد الطلبات", v: nf(k.orders), d: deltaHTML(k.orders, p.orders), sp: days.map(x => x.orders), c: C.salla, note: "طلبات المتجر" },
      { l: "متوسط قيمة طلب المتجر", ab: "AOV", v: sar(k.aov), u: "ر.س", d: deltaHTML(k.aov, p.aov), sp: days.map(x => x.orders ? x.net_sales / x.orders : null), c: C.salla, note: "صافي المبيعات ÷ الطلبات" },
      both
        ? { l: "حصة الإعلانات من المبيعات", v: pct(k.ads_share), d: deltaHTML(k.ads_share, p.ads_share, false, true), sp: days.map(x => x.net_sales ? x.rev / x.net_sales : null), c: C.salla, note: "إيراد المنصتين ÷ صافي المبيعات" }
        : { l: "حصة سناب شات من المبيعات", v: pct(k.snap_share), d: deltaHTML(k.snap_share, p.snap_share, false, true), sp: days.map(x => x.net_sales ? x.rev_snap / x.net_sales : null), c: C.salla, note: "إيراد سناب ÷ صافي المبيعات" },
    ] : [];
    const split = both ? `سناب ${sar(k.spend_snap, true)} · ميتا ${sar(k.spend_meta, true)}` : "";
    const ads = [
      { l: both ? "إجمالي الإنفاق الإعلاني" : "إنفاق سناب شات", v: sar(k.spend), u: "ر.س", d: deltaHTML(k.spend, p.spend), sp: days.map(x => x.spend), hero: !D.salla, note: split },
      { l: "الإيراد المحقق", v: sar(k.rev), u: "ر.س", d: deltaHTML(k.rev, p.rev), sp: days.map(x => x.rev), note: both ? `سناب ${sar(k.rev_snap, true)} · ميتا ${sar(k.rev_meta, true)}` : "" },
      { l: "العائد على الإنفاق", ab: "ROAS", v: x2(k.roas), d: deltaHTML(k.roas, p.roas), sp: days.map(x => x.spend ? x.rev / x.spend : null), note: both ? `سناب ${x2(k.roas_snap)} · ميتا ${x2(k.roas_meta)}` : "" },
      { l: "عمليات الشراء", v: nf(k.purch), d: deltaHTML(k.purch, p.purch), sp: days.map(x => x.purch), note: both ? `سناب ${nf(k.purch_snap)} · ميتا ${nf(k.purch_meta)}` : "" },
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
      sub = "العائد اليومي على الإنفاق لكل منصة";
      opts = { type: "line", labels: L, fmt: (v, ax) => ax ? nf(v, 1) + "x" : x2(v),
        series: K.map(k => ({ label: "ROAS " + PL[k], color: C[k], values: d.map(x => x["spend_" + k] ? x["rev_" + k] / x["spend_" + k] : null), area: K.length === 1 })) };
    } else {
      sub = "عمليات الشراء اليومية";
      opts = { type: "stack", labels: L, fmt: v => nf(v), series: perPlat("purch") };
    }
    $("#trendSub").textContent = sub;
    $("#trendLegend").innerHTML = opts.series.length > 1 ? opts.series.map(x => `<span><i style="background:${x.color}"></i>${x.label}</span>`).join("") : "";
    Charts.timeChart($("#trendChart"), opts);
  };

  function platCard(p) {
    const steps = [["الظهور", p.impressions], ["النقرات", p.clicks], ["إضافة للسلة", p.atc], ["بدء الدفع", p.checkouts], ["الشراء", p.purchases]];
    const top = Math.max(p.impressions || 0, 1);
    const funnel = steps.map((s, i) => {
      const w = i === 0 ? 100 : Math.max(1.5, Math.pow((s[1] || 0) / top, 0.28) * 100);
      const r = i && steps[i - 1][1] ? s[1] / steps[i - 1][1] : null;
      const conv = i === 0 || r == null || r > 1 ? "" : `<small>${pct(r, i === 1 ? 2 : 1)}</small>`;
      return `<div class="f-row"><span class="lab">${s[0]}</span><span class="track"><b style="width:${w}%"></b></span><span class="val">${nf(s[1])}${conv}</span></div>`;
    }).join("");
    const info = p.key === "snap"
      ? `الإنفاق الأصلي <span class="num">${nf(p.spend_native, 0)} ${p.native_currency || "USD"}</span>`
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
    const cols = COLS.filter(c => !c.multi || hasMeta(D));
    const rows = D.campaigns.slice().sort((a, b) => {
      const x = a[key], y = b[key];
      return typeof x === "string" ? dir * x.localeCompare(y) : dir * ((x ?? -1) - (y ?? -1));
    });
    const tot = rows.reduce((a, c) => { ["spend", "purchases", "revenue", "impressions", "clicks"].forEach(k => a[k] = (a[k] || 0) + (c[k] || 0)); return a; }, {});
    const plat = c => hasMeta(D) ? `<td><span class="pill"><i style="background:${C[c.platform]}"></i>${PL[c.platform]}</span></td>` : "";
    const head = `<thead><tr>${cols.map(c => `<th data-k="${c.k}" class="${c.n ? "n" : ""} ${key === c.k ? "sorted" + (dir > 0 ? " asc" : "") : ""}">${c.l}</th>`).join("")}</tr></thead>`;
    const body = rows.map((c, i) => `<tr>
        <td class="name" title="${esc(c.name)}">${bidi(c.name)}</td>${plat(c)}<td class="n">${sar(c.spend)}</td><td><span class="mini" data-c="${i}"></span></td>
        <td class="n">${nf(c.impressions)}</td><td class="n">${pct(c.ctr, 2)}</td><td class="n">${nf(c.cpm, 1)}</td>
        <td class="n">${nf(c.purchases)}</td><td class="n">${sar(c.revenue)}</td><td class="n">${neutral(c.roas)}</td><td class="n">${sar(c.cpa)}</td></tr>`).join("")
      || `<tr><td colspan="${cols.length}" class="muted">لا توجد حملات بإنفاق في هذه الفترة</td></tr>`;
    const foot = `<tfoot><tr><td><b>الإجمالي</b></td>${hasMeta(D) ? "<td></td>" : ""}<td class="n"><b>${sar(tot.spend)}</b></td><td></td><td class="n">${nf(tot.impressions)}</td>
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
