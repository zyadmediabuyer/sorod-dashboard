/* Static (GitHub Pages) loader: unlock data.enc.json with the password, then serve the client
   dashboard from it by answering its /api/data requests in the browser. */
(function () {
  window.CLIENT_MODE = true;
  const KEY = "sorod_dash_pw";
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function decrypt(enc, pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(enc.salt), iterations: enc.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(enc.iv) }, key, b64(enc.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // The ad data is refreshed every 5 minutes on the `data` branch (pushing to main would rebuild Pages each time).
  // GitHub's API serves it fresh; raw.githubusercontent.com (5-min cache) and the copy on Pages are fallbacks.
  const REPO = "zyadmediabuyer/sorod-dashboard";
  const SOURCES = [
    ["https://api.github.com/repos/" + REPO + "/contents/data.enc.json?ref=data", { headers: { Accept: "application/vnd.github.raw" } }],
    ["https://raw.githubusercontent.com/" + REPO + "/data/data.enc.json", {}],
    ["data.enc.json", {}],
  ];
  async function fetchEnc() {
    for (const [url, opt] of SOURCES) {
      try {
        const r = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store", ...opt });
        if (r.ok) { const j = await r.json(); if (j && j.data) return j; }
      } catch (e) { /* try the next source */ }
    }
    throw new Error("no data source");
  }

  // Salla daily totals (orders, sales), published twice a day from the store reports
  async function loadSalla(pw) {
    try {
      const r = await fetch("salla.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      return await decrypt(await r.json(), pw);
    } catch (e) { return null; }
  }

  // Google Ads daily numbers (read from the Ads UI in Chrome twice a day), same shape as the Meta block
  async function loadGoogle(pw) {
    try {
      const r = await fetch("google.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      return await decrypt(await r.json(), pw);
    } catch (e) { return null; }
  }

  // X (Twitter) Ads daily numbers, read from the Ads Manager table in Chrome, same shape as Google (USD, converted below)
  async function loadX(pw) {
    try {
      const r = await fetch("x.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      return await decrypt(await r.json(), pw);
    } catch (e) { return null; }
  }

  // Salla orders by traffic source (UTM) from the store's conversion report
  async function loadSrc(pw) {
    try {
      const r = await fetch("salla_sources.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      return await decrypt(await r.json(), pw);
    } catch (e) { return null; }
  }
  const GRP = { snap: "snap", instagram: "meta", facebook: "meta", x: "x", google: "google", tiktok: "tiktok", direct: "direct" };
  const GLAB = { snap: "سناب شات", meta: "Meta (انستجرام + فيسبوك)", x: "إكس (تويتر)", google: "جوجل", tiktok: "تيك توك", direct: "مباشر", other: "أخرى" };
  function sallaSrc(SD, SRC, from, to) {
    if (!SD || !SD.src || !SD.src.length) return null;
    const g = {}, have = new Set(SD.src.filter(r => r[0] >= from && r[0] <= to).map(r => r[0]));
    if (!have.size) return null;
    SD.src.filter(r => r[0] >= from && r[0] <= to).forEach(r => { const k = GRP[r[1]] || "other", a = g[k] = g[k] || { visits: 0, orders: 0, sales: 0 }; a.visits += r[2]; a.orders += r[3]; a.sales += r[4]; });
    const sources = Object.entries(g).map(([k, a]) => { const p = SRC.find(x => x.key === k), sp = p ? p.cur.filter(r => have.has(r.date)).reduce((s, r) => s + r.spend, 0) : 0;
      return { key: k, label: GLAB[k] || k, ...a, cvr: div(a.orders, a.visits), spend: sp || null, roas: sp ? a.sales / sp : null }; }).sort((a, b) => b.sales - a.sales);
    const cm = {};
    (SD.camp || []).filter(r => r[0] >= from && r[0] <= to).forEach(r => { const id = r[1] + "|" + r[2], a = cm[id] = cm[id] || { campaign: r[1], source: GLAB[GRP[r[2]] || "other"] || r[2], visits: 0, orders: 0, sales: 0 }; a.visits += r[3]; a.orders += r[4]; a.sales += r[5]; });
    const campaigns = Object.values(cm).map(a => ({ ...a, cvr: div(a.orders, a.visits) })).sort((a, b) => b.sales - a.sales).slice(0, 25);
    const ds = [...have].sort();
    return { sources, campaigns, from: ds[0], to: ds[ds.length - 1], days: ds.length };
  }

  /* ── build the same payload the server's client view returns ── */
  const div = (a, b) => (b ? a / b : null);
  function addDays(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function span(a, b) { return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5) + 1; }

  function build(DATA, SALLA, GOOGLE, X, from, to) {
    const days = span(from, to);
    const pTo = addDays(from, -1), pFrom = addDays(pTo, -(days - 1));
    const sum = (rs, k) => rs.reduce((s, r) => s + r[k], 0);
    // one source per ad platform: Snap (always) and Meta (once its token is set in the workflow)
    const SRC = [{ key: "snap", label: "Snapchat", d: DATA }];
    if (DATA.meta && DATA.meta.rows) SRC.push({ key: "meta", label: "Meta", d: DATA.meta });
    if (GOOGLE && GOOGLE.rows && GOOGLE.rows.length) SRC.push({ key: "google", label: "Google Ads", d: GOOGLE });
    if (X && X.rows && X.rows.length) SRC.push({ key: "x", label: "X", d: X });
    SRC.forEach(p => {
      const fx = (p.d.currency || "USD").toUpperCase() === "USD" ? DATA.usd_to_sar : 1;
      p.rows = p.d.rows.map(r => ({ date: r[0], cid: r[1], spend: r[2] * fx, native: r[2], imp: r[3], clicks: r[4], atc: r[5], chk: r[6], purch: r[7], value: r[8] * fx }));
      p.cur = p.rows.filter(r => r.date >= from && r.date <= to);
      p.prev = p.rows.filter(r => r.date >= pFrom && r.date <= pTo);
    });
    const sRows = SALLA ? SALLA.rows.map(r => ({ date: r[0], orders: r[1], cancelled: r[2], gross: r[3], net: r[5] != null ? r[5] : r[3] })) : [];
    const sIn = (a, b) => sRows.filter(r => r.date >= a && r.date <= b);
    const sTot = (a, b) => { const rs = sIn(a, b); return { sales: rs.reduce((x, r) => x + r.gross, 0), net: rs.reduce((x, r) => x + r.net, 0), orders: rs.reduce((x, r) => x + r.orders, 0) }; };
    const k = (part, a, b) => {
      const o = {};
      let sp = 0, rv = 0, pu = 0;
      SRC.forEach(p => { const rs = p[part], s = sum(rs, "spend"), v = sum(rs, "value"), n = sum(rs, "purch");
        Object.assign(o, { ["spend_" + p.key]: s, ["rev_" + p.key]: v, ["purch_" + p.key]: n, ["roas_" + p.key]: div(v, s), ["cpa_" + p.key]: div(s, n) });
        sp += s; rv += v; pu += n; });
      Object.assign(o, { spend: sp, rev: rv, purch: pu, roas: div(rv, sp), cpa: div(sp, pu) });
      if (SALLA) { const t = sTot(a, b); Object.assign(o, { sales: t.sales, net_sales: t.net, discounts: t.sales - t.net, orders: t.orders, aov: div(t.net, t.orders),
        snap_share: div(o.rev_snap, t.net), ads_share: div(rv, t.net), mer: div(t.net, sp) }); }
      return o; };
    const daily = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i), sd = sRows.find(r => r.date === d);
      const row = { date: d, spend: 0, rev: 0, purch: 0,
        sales: sd ? sd.gross : (SALLA ? 0 : null), net_sales: sd ? sd.net : (SALLA ? 0 : null), orders: sd ? sd.orders : (SALLA ? 0 : null) };
      SRC.forEach(p => { const rs = p.cur.filter(r => r.date === d), s = sum(rs, "spend"), v = sum(rs, "value"), n = sum(rs, "purch");
        row["spend_" + p.key] = s; row["rev_" + p.key] = v; row["purch_" + p.key] = n; row.spend += s; row.rev += v; row.purch += n; });
      daily.push(row);
    }
    const platforms = SRC.map(p => {
      const c = p.cur, t = { spend: sum(c, "spend"), native: sum(c, "native"), imp: sum(c, "imp"), clicks: sum(c, "clicks"),
        atc: sum(c, "atc"), chk: sum(c, "chk"), purch: sum(c, "purch"), value: sum(c, "value") };
      return { key: p.key, label: p.label, spend: t.spend, spend_native: t.native, native_currency: p.d.currency, timezone: p.d.timezone,
        impressions: t.imp, clicks: t.clicks, atc: t.atc, checkouts: t.chk, purchases: t.purch, revenue: t.value,
        roas: div(t.value, t.spend), cpa: div(t.spend, t.purch), ctr: div(t.clicks, t.imp), cpm: div(t.spend * 1000, t.imp),
        cpc: div(t.spend, t.clicks), cvr: div(t.purch, t.clicks), aov: div(t.value, t.purch) };
    });
    const byC = {};
    SRC.forEach(p => p.cur.forEach(r => {
      const meta = p.d.campaigns[r.cid] || {};
      const c = byC[p.key + r.cid] = byC[p.key + r.cid] || { platform: p.key, id: r.cid, name: meta.name || r.cid,
        status: meta.status || "", spend: 0, impressions: 0, clicks: 0, atc: 0, checkouts: 0, purchases: 0, revenue: 0, s: {} };
      c.spend += r.spend; c.impressions += r.imp; c.clicks += r.clicks; c.atc += r.atc; c.checkouts += r.chk; c.purchases += r.purch; c.revenue += r.value;
      c.s[r.date] = (c.s[r.date] || 0) + r.spend;
    }));
    const campaigns = Object.values(byC).filter(c => c.spend > 0).map(c => ({ ...c,
      roas: div(c.revenue, c.spend), cpa: div(c.spend, c.purchases), ctr: div(c.clicks, c.impressions), cpm: div(c.spend * 1000, c.impressions),
      series: daily.map(d => c.s[d.date] || 0) }));
    // current month (Riyadh calendar), independent of the selected range: feeds the monthly target card
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
    const mFrom = today.slice(0, 8) + "01";
    const dim = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).getUTCDate();
    const month = { from: mFrom, today, dim, dom: +today.slice(8, 10), spend: 0, spend_by: {}, days: [] };
    for (let i = 0; i < dim; i++) {
      const d = addDays(mFrom, i), sd = sRows.find(r => r.date === d), future = d > today;
      const sp = {}; SRC.forEach(p => { sp[p.key] = future ? 0 : sum(p.rows.filter(r => r.date === d), "spend"); });
      month.days.push({ date: d, future, sales: future ? null : (sd ? sd.gross : 0), net: future ? null : (sd ? sd.net : 0), orders: future ? null : (sd ? sd.orders : 0),
        spend: future ? null : Object.values(sp).reduce((a, b) => a + b, 0) });
      SRC.forEach(p => { month.spend_by[p.key] = (month.spend_by[p.key] || 0) + sp[p.key]; });
    }
    month.spend = Object.values(month.spend_by).reduce((a, b) => a + b, 0);
    month.sales = month.days.reduce((a, d) => a + (d.sales || 0), 0);
    month.net = month.days.reduce((a, d) => a + (d.net || 0), 0);
    month.orders = month.days.reduce((a, d) => a + (d.orders || 0), 0);
    month.salla_last = sRows.length ? sRows[sRows.length - 1].date : null;
    return { view: "client", mode: "live", store: "سرود", usd_to_sar: DATA.usd_to_sar, month,
      range: { from, to, days, prev_from: pFrom, prev_to: pTo }, kpi: k("cur", from, to), prev: k("prev", pFrom, pTo), daily, salla: SALLA ? { updated_at: SALLA.generated_at } : null, salla_src: sallaSrc(window.__SRCD, SRC, from, to), platforms, campaigns,
      sync: { snap: DATA.generated_at.replace("+03:00", ""), ...(GOOGLE ? { google: GOOGLE.generated_at.replace("+03:00", "") } : {}), ...(X ? { x: X.generated_at.replace("+03:00", "") } : {}), ...(DATA.meta ? { meta: DATA.generated_at.replace("+03:00", "") } : {}), ...(SALLA ? { salla: SALLA.generated_at.replace("+03:00", "") } : {}) }, errors: [], sync_running: false };
  }

  function installShim(getData, getSalla, getGoogle, getX) {
    const real = window.fetch.bind(window);
    window.fetch = async (url, opts) => {
      if (typeof url === "string" && url.startsWith("/api/data")) {
        const q = new URLSearchParams(url.split("?")[1] || "");
        const body = build(getData(), getSalla(), getGoogle(), getX(), q.get("start"), q.get("end"));
        return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
      }
      if (typeof url === "string" && url.startsWith("/api/")) return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
      return real(url, opts);
    };
  }

  function loadScripts(list) {
    return list.reduce((p, src) => p.then(() => new Promise((ok, bad) => {
      const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.body.appendChild(s);
    })), Promise.resolve());
  }

  async function start(pw, enc) {
    let DATA = await decrypt(enc, pw), SALLA = await loadSalla(pw), GOOGLE = await loadGoogle(pw), X = await loadX(pw);
    window.__SRCD = await loadSrc(pw);
    installShim(() => DATA, () => SALLA, () => GOOGLE, () => X);
    // keep the data fresh while the page stays open (Actions rewrites the file every ~30 min)
    // re-read every 2 minutes (Snap/Meta refresh every 5) and redraw only when the data actually changed
    setInterval(async () => {
      try {
        let changedSrc = false;
        const D2 = await decrypt(await fetchEnc(), pw), S2 = (await loadSalla(pw)) || SALLA, G2 = (await loadGoogle(pw)) || GOOGLE, X2 = (await loadX(pw)) || X;
        const changed = D2.generated_at !== DATA.generated_at || (S2 && S2.generated_at) !== (SALLA && SALLA.generated_at) || (G2 && G2.generated_at) !== (GOOGLE && GOOGLE.generated_at) || (X2 && X2.generated_at) !== (X && X.generated_at);
        const SD2 = (await loadSrc(pw)) || window.__SRCD; if ((SD2 && SD2.generated_at) !== (window.__SRCD && window.__SRCD.generated_at)) { window.__SRCD = SD2; changedSrc = true; }
        DATA = D2; SALLA = S2; GOOGLE = G2; X = X2;
        if ((changed || changedSrc) && typeof load === "function") load();
      } catch (e) {}
    }, 2 * 60 * 1000);
    document.getElementById("lock").remove();
    document.querySelector(".top").hidden = false;
    document.querySelector("main").hidden = false;
    await loadScripts(["assets/charts.js?v=10", "assets/app.js?v=13", "assets/client.js?v=13"]);
    // the shim answers instantly, so app.js drew once before client.js replaced the renderers: draw again
    document.getElementById("live").className = "live";
    load();
    document.querySelector(".logout").addEventListener("click", e => { e.preventDefault(); localStorage.removeItem(KEY); location.reload(); });
  }

  window.addEventListener("DOMContentLoaded", async () => {
    const enc = await fetchEnc();
    const saved = localStorage.getItem(KEY);
    if (saved) { try { await start(saved, enc); return; } catch (e) { localStorage.removeItem(KEY); } }
    const form = document.getElementById("lockForm"), err = document.getElementById("lockErr");
    form.onsubmit = async e => {
      e.preventDefault();
      const pw = form.password.value;
      form.querySelector("button").disabled = true;
      try {
        await decrypt(enc, pw);
        if (form.remember.checked) localStorage.setItem(KEY, pw);
        await start(pw, enc);
      } catch (x) {
        err.hidden = false;
        form.querySelector("button").disabled = false;
      }
    };
  });
})();
