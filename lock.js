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

  async function fetchEnc() {
    const r = await fetch("data.enc.json?t=" + Date.now(), { cache: "no-store" });
    return r.json();
  }

  // Salla daily totals (orders, sales), published twice a day from the store reports
  async function loadSalla(pw) {
    try {
      const r = await fetch("salla.enc.json?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) return null;
      return await decrypt(await r.json(), pw);
    } catch (e) { return null; }
  }

  /* ── build the same payload the server's client view returns ── */
  const div = (a, b) => (b ? a / b : null);
  function addDays(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function span(a, b) { return Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5) + 1; }

  function build(DATA, SALLA, from, to) {
    const fx = (DATA.currency || "USD").toUpperCase() === "USD" ? DATA.usd_to_sar : 1;
    const days = span(from, to);
    const pTo = addDays(from, -1), pFrom = addDays(pTo, -(days - 1));
    const rows = DATA.rows.map(r => ({ date: r[0], cid: r[1], spend: r[2] * fx, native: r[2], imp: r[3], clicks: r[4], atc: r[5], chk: r[6], purch: r[7], value: r[8] * fx }));
    const inR = (a, b) => rows.filter(r => r.date >= a && r.date <= b);
    const cur = inR(from, to), prev = inR(pFrom, pTo);
    const sum = (rs, k) => rs.reduce((s, r) => s + r[k], 0);
    const sRows = SALLA ? SALLA.rows.map(r => ({ date: r[0], orders: r[1], cancelled: r[2], gross: r[3], net: r[5] != null ? r[5] : r[3] })) : [];
    const sIn = (a, b) => sRows.filter(r => r.date >= a && r.date <= b);
    const sTot = (a, b) => { const rs = sIn(a, b); return { sales: rs.reduce((x, r) => x + r.gross, 0), net: rs.reduce((x, r) => x + r.net, 0), orders: rs.reduce((x, r) => x + r.orders, 0) }; };
    const k = (rs, a, b) => { const sp = sum(rs, "spend"), rv = sum(rs, "value"), pu = sum(rs, "purch");
      const o = { spend_snap: sp, rev_snap: rv, purch_snap: pu, roas_snap: div(rv, sp), cpa_snap: div(sp, pu) };
      if (SALLA) { const t = sTot(a, b); Object.assign(o, { sales: t.sales, net_sales: t.net, discounts: t.sales - t.net, orders: t.orders, aov: div(t.net, t.orders), snap_share: div(rv, t.net) }); }
      return o; };
    const daily = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i), rs = cur.filter(r => r.date === d);
      const sd = sRows.find(r => r.date === d);
      daily.push({ date: d, spend_snap: sum(rs, "spend"), rev_snap: sum(rs, "value"), purch_snap: sum(rs, "purch"),
        sales: sd ? sd.gross : (SALLA ? 0 : null), net_sales: sd ? sd.net : (SALLA ? 0 : null), orders: sd ? sd.orders : (SALLA ? 0 : null) });
    }
    const t = { spend: sum(cur, "spend"), native: sum(cur, "native"), imp: sum(cur, "imp"), clicks: sum(cur, "clicks"),
      atc: sum(cur, "atc"), chk: sum(cur, "chk"), purch: sum(cur, "purch"), value: sum(cur, "value") };
    const snap = { key: "snap", label: "Snapchat", spend: t.spend, spend_native: t.native, native_currency: DATA.currency, timezone: DATA.timezone,
      impressions: t.imp, clicks: t.clicks, atc: t.atc, checkouts: t.chk, purchases: t.purch, revenue: t.value,
      roas: div(t.value, t.spend), cpa: div(t.spend, t.purch), ctr: div(t.clicks, t.imp), cpm: div(t.spend * 1000, t.imp),
      cpc: div(t.spend, t.clicks), cvr: div(t.purch, t.clicks), aov: div(t.value, t.purch) };
    const byC = {};
    cur.forEach(r => {
      const c = byC[r.cid] = byC[r.cid] || { platform: "snap", id: r.cid, name: (DATA.campaigns[r.cid] || {}).name || r.cid,
        status: (DATA.campaigns[r.cid] || {}).status || "", spend: 0, impressions: 0, clicks: 0, atc: 0, checkouts: 0, purchases: 0, revenue: 0, s: {} };
      c.spend += r.spend; c.impressions += r.imp; c.clicks += r.clicks; c.atc += r.atc; c.checkouts += r.chk; c.purchases += r.purch; c.revenue += r.value;
      c.s[r.date] = (c.s[r.date] || 0) + r.spend;
    });
    const campaigns = Object.values(byC).filter(c => c.spend > 0).map(c => ({ ...c,
      roas: div(c.revenue, c.spend), cpa: div(c.spend, c.purchases), ctr: div(c.clicks, c.impressions), cpm: div(c.spend * 1000, c.impressions),
      series: daily.map(d => c.s[d.date] || 0) }));
    return { view: "client", mode: "live", store: "سرود", usd_to_sar: DATA.usd_to_sar,
      range: { from, to, days, prev_from: pFrom, prev_to: pTo }, kpi: k(cur, from, to), prev: k(prev, pFrom, pTo), daily, salla: SALLA ? { updated_at: SALLA.generated_at } : null, platforms: [snap], campaigns,
      sync: { snap: DATA.generated_at.replace("+03:00", ""), ...(SALLA ? { salla: SALLA.generated_at.replace("+03:00", "") } : {}) }, errors: [], sync_running: false };
  }

  function installShim(getData, getSalla) {
    const real = window.fetch.bind(window);
    window.fetch = async (url, opts) => {
      if (typeof url === "string" && url.startsWith("/api/data")) {
        const q = new URLSearchParams(url.split("?")[1] || "");
        const body = build(getData(), getSalla(), q.get("start"), q.get("end"));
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
    let DATA = await decrypt(enc, pw), SALLA = await loadSalla(pw);
    installShim(() => DATA, () => SALLA);
    // keep the data fresh while the page stays open (Actions rewrites the file every ~30 min)
    setInterval(async () => { try { DATA = await decrypt(await fetchEnc(), pw); SALLA = (await loadSalla(pw)) || SALLA; } catch (e) {} }, 10 * 60 * 1000);
    document.getElementById("lock").remove();
    document.querySelector(".top").hidden = false;
    document.querySelector("main").hidden = false;
    await loadScripts(["assets/charts.js?v=4", "assets/app.js?v=4", "assets/client.js?v=4"]);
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
