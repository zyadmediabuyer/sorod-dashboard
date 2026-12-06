/* Minimal SVG chart kit: time series (lines / stacked bars) with crosshair tooltips, sparklines. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const tip = () => document.getElementById("tip");

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function niceMax(v) {
    if (!v || v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }

  function showTip(x, y, html) {
    const t = tip();
    t.innerHTML = html;
    t.hidden = false;
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 16, top = y - h / 2;
    if (left + w > innerWidth - 8) left = x - w - 16;
    top = Math.max(8, Math.min(top, innerHeight - h - 8));
    t.style.left = left + "px";
    t.style.top = top + "px";
  }
  function hideTip() { tip().hidden = true; }

  /* opts: {labels, series:[{label,color,values,dash,area}], type:'line'|'stack', fmt, refs:[{y,label}], xfmt} */
  function timeChart(host, opts) {
    host.innerHTML = "";
    const W = host.clientWidth || 600, H = host.clientHeight || 280;
    const m = { t: 10, r: 14, b: 26, l: 54 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" }, host);
    const n = opts.labels.length;
    let max = 0;
    if (opts.type === "stack") {
      for (let i = 0; i < n; i++) max = Math.max(max, opts.series.reduce((a, s) => a + (s.values[i] || 0), 0));
    } else {
      opts.series.forEach(s => s.values.forEach(v => { if (v != null) max = Math.max(max, v); }));
    }
    (opts.refs || []).forEach(r => { max = Math.max(max, r.y * 1.1); });
    max = niceMax(max * 1.04);
    const y = v => m.t + ih - (v / max) * ih;
    const band = iw / Math.max(n, 1);
    const x = i => opts.type === "stack" ? m.l + band * i + band / 2 : m.l + (n <= 1 ? iw / 2 : (iw * i) / (n - 1));

    const ax = el("g", { class: "axis" }, svg);
    for (let k = 0; k <= 4; k++) {
      const v = (max / 4) * k, yy = y(v);
      el("line", { x1: m.l, x2: W - m.r, y1: yy, y2: yy, class: k === 0 ? "base-line" : "grid-line" }, ax);
      const t = el("text", { x: m.l - 8, y: yy + 4, "text-anchor": "end" }, ax);
      t.textContent = opts.fmt(v, true);
    }
    const step = Math.max(1, Math.ceil(n / Math.floor(iw / 64)));
    for (let i = 0; i < n; i += step) {
      const t = el("text", { x: x(i), y: H - 6, "text-anchor": "middle" }, ax);
      t.textContent = (opts.xfmt || (d => d.slice(5).replace("-", "/")))(opts.labels[i]);
    }
    (opts.refs || []).forEach(r => {
      el("line", { x1: m.l, x2: W - m.r, y1: y(r.y), y2: y(r.y), class: "ref-line" }, svg);
      const t = el("text", { x: m.l + 6, y: y(r.y) - 5, "text-anchor": "start", class: "ref-label" }, svg);
      t.textContent = r.label;
    });

    if (opts.type === "stack") {
      const bw = Math.max(3, Math.min(30, band * 0.62));
      for (let i = 0; i < n; i++) {
        let acc = 0;
        const live = opts.series.filter(s => (s.values[i] || 0) > 0);
        live.forEach((s, j) => {
          const v = s.values[i] || 0;
          const top = y(acc + v), bot = y(acc);
          const gap = j > 0 ? 2 : 0;                // 2px surface gap between stacked segments
          const h = Math.max(0, bot - top - gap);
          const isTop = j === live.length - 1;
          const rr = isTop ? Math.min(4, h / 2, bw / 2) : 0;
          const x0 = x(i) - bw / 2, y0 = top, y1 = top + h;
          const d = rr
            ? `M${x0},${y1} V${y0 + rr} Q${x0},${y0} ${x0 + rr},${y0} H${x0 + bw - rr} Q${x0 + bw},${y0} ${x0 + bw},${y0 + rr} V${y1} Z`
            : `M${x0},${y1} V${y0} H${x0 + bw} V${y1} Z`;
          el("path", { d, fill: s.color, stroke: "none" }, svg);
          acc += v;
        });
      }
    } else {
      opts.series.forEach(s => {
        const pts = s.values.map((v, i) => v == null ? null : [x(i), y(v)]);
        let d = "", open = false;
        pts.forEach(p => { if (!p) { open = false; return; } d += (open ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1); open = true; });
        if (s.area && d) {
          const first = pts.find(Boolean), last = [...pts].reverse().find(Boolean);
          const gid = "g" + Math.random().toString(36).slice(2);
          const g = el("linearGradient", { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 }, el("defs", {}, svg));
          el("stop", { offset: "0%", "stop-color": s.color, "stop-opacity": .22 }, g);
          el("stop", { offset: "100%", "stop-color": s.color, "stop-opacity": 0 }, g);
          el("path", { d: d + `L${last[0]},${y(0)} L${first[0]},${y(0)} Z`, fill: `url(#${gid})`, stroke: "none" }, svg);
        }
        el("path", { d, stroke: s.color, "stroke-width": 2, fill: "none", "stroke-dasharray": s.dash ? "5 4" : "none" }, svg);
        if (n <= 31) pts.forEach(p => p && el("circle", { cx: p[0], cy: p[1], r: 2.3, fill: s.color, stroke: "var(--surface-1)", "stroke-width": 1.5 }, svg));
      });
    }

    // hover layer
    const cross = el("line", { y1: m.t, y2: m.t + ih, class: "cross", visibility: "hidden" }, svg);
    const dots = opts.type === "stack" ? [] : opts.series.map(s => el("circle", { r: 4.5, fill: s.color, stroke: "var(--surface-1)", "stroke-width": 2, visibility: "hidden" }, svg));
    const hit = el("rect", { x: m.l, y: m.t, width: iw, height: ih, fill: "transparent", stroke: "none" }, svg);
    hit.addEventListener("mousemove", ev => {
      const r = svg.getBoundingClientRect();
      const px = (ev.clientX - r.left) * (W / r.width);
      let i = opts.type === "stack" ? Math.floor((px - m.l) / band) : Math.round(((px - m.l) / iw) * (n - 1));
      i = Math.max(0, Math.min(n - 1, i));
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      dots.forEach((dt, k) => {
        const v = opts.series[k].values[i];
        if (v == null) { dt.setAttribute("visibility", "hidden"); return; }
        dt.setAttribute("cx", x(i)); dt.setAttribute("cy", y(v)); dt.setAttribute("visibility", "visible");
      });
      let rows = opts.series.map(s => `<div class="r"><span><i style="background:${s.color}"></i>${s.label}</span><b>${s.values[i] == null ? "–" : opts.fmt(s.values[i])}</b></div>`).join("");
      if (opts.extra) rows += opts.extra(i);
      showTip(ev.clientX, ev.clientY, `<h4>${opts.labels[i]}</h4>${rows}`);
    });
    hit.addEventListener("mouseleave", () => { hideTip(); cross.setAttribute("visibility", "hidden"); dots.forEach(d => d.setAttribute("visibility", "hidden")); });
  }

  function spark(host, values, color, opts = {}) {
    host.innerHTML = "";
    const W = opts.w || host.clientWidth || 120, H = opts.h || host.clientHeight || 30;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none" }, host);
    const vals = values.map(v => v || 0);
    const max = Math.max(...vals, 1e-9), n = vals.length;
    if (n < 2) return;
    const pts = vals.map((v, i) => [(W * i) / (n - 1), H - 2 - (v / max) * (H - 4)]);
    const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join("");
    if (opts.area !== false) el("path", { d: d + `L${W},${H} L0,${H} Z`, fill: color, "fill-opacity": .12, stroke: "none" }, svg);
    el("path", { d, stroke: color, "stroke-width": 1.6, fill: "none", "vector-effect": "non-scaling-stroke" }, svg);
  }

  window.Charts = { timeChart, spark, showTip, hideTip };
})();
