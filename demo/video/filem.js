// Scenes of the Cagar demo film. Every frame is a pure function of time t (no Date.now, no randomness, no CSS animation):
// one paused GSAP tween calls seek(t). Times, headlines and camera targets come from filem.json through #X (index.tmpl).
// Camera targets are in CSS px of each capture (1280 wide; tools/video-shots.mjs writes the boxes it measured).
(() => {
  const X = document.getElementById("X").dataset;
  const T = JSON.parse(X.t), B = JSON.parse(X.b), K = JSON.parse(X.k), H = JSON.parse(X.h);
  const TEMPOH = +document.getElementById("root").dataset.duration;

  // ---------- time maths ----------
  const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), pr = (t, a, b) => cl((t - a) / (b - a));
  const eo = (x) => 1 - Math.pow(1 - x, 3), eio = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const lerp = (a, b, k) => a + (b - a) * k, px = (n) => n + "px";
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  /** Value along keys [[t, v...], ...] with ease-in-out between keys. */
  function along(t, keys) {
    if (t <= keys[0][0]) return keys[0].slice(1);
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1], b = keys[i];
      if (t < b[0]) { const k = eio(pr(t, a[0], b[0])); return a.slice(1).map((v, j) => lerp(v, b[j + 1], k)); }
    }
    return keys[keys.length - 1].slice(1);
  }

  // ---------- DOM ----------
  function el(tag, cls, css, inner, parent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (css) Object.assign(e.style, css);
    if (inner != null) e.innerHTML = inner;
    parent.appendChild(e);
    return e;
  }
  function words(parent, text) {
    const list = text.split(" ");
    return list.map((w, i) => { const s = el("span", "w", null, esc(w), parent); if (i < list.length - 1) parent.appendChild(document.createTextNode(" ")); return s; });
  }
  function playWords(spans, t, a) {
    spans.forEach((s, i) => { const k = eo(pr(t, a + i * 0.07, a + i * 0.07 + 0.45)); s.style.opacity = k; s.style.transform = `translateY(${(1 - k) * 0.45}em)`; });
  }
  const S = (id) => document.getElementById("s-" + id);

  /** Left column: kicker + headline (+ optional note), each a list of {at, text} that replace one another. */
  function column(parent, kicker, heads, note) {
    const box = el("div", "kiri", null, null, parent);
    const kk = el("div", "kicker", null, esc(kicker), box);
    const hs = heads.map(([at, text]) => { const h = el("div", "papar", { position: "absolute", left: 0, top: "56px", width: "100%" }, null, box); return { at, h, sp: words(h, text) }; });
    const nt = note ? el("div", "nota", { position: "absolute", left: 0, top: "330px" }, note[1], box) : null;
    return {
      box,
      seek(t, b) {
        box.style.opacity = Math.min(eo(pr(t, b[0], b[0] + 0.5)), 1 - pr(t, b[1] - 0.4, b[1]));
        kk.style.opacity = eo(pr(t, b[0] + 0.1, b[0] + 0.6));
        hs.forEach((x, i) => {
          const next = hs[i + 1];
          x.h.style.opacity = next ? 1 - pr(t, next.at - 0.3, next.at) : 1;
          playWords(x.sp, t, i === 0 ? b[0] + 0.25 : x.at);
        });
        if (nt) { const k = eo(pr(t, note[0], note[0] + 0.5)); nt.style.opacity = k; nt.style.transform = `translateY(${(1 - k) * 20}px)`; }
      },
    };
  }

  // Browser window at the right with captures that cross-fade; the camera = [t, centre x, centre y, zoom] in CSS px.
  const L = { x: 560, y: 92, w: 1264, h: 836 }, CSS = 1280, BASE = L.w / CSS, VH = (L.h - 52) / BASE;
  const LOCK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8fd3c3" stroke-width="2.4" style="margin-right:10px"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  function browser(parent, shots, cam, rings = []) {
    const w = el("div", "pelayar", { left: px(L.x), top: px(L.y), width: px(L.w), height: px(L.h) }, null, parent);
    const krom = el("div", "krom", null, "<i></i><i></i><i></i>", w);
    const url = el("div", "url", null, null, krom);
    const view = el("div", "", { position: "absolute", left: 0, top: "52px", width: px(L.w), height: px(L.h - 52), overflow: "hidden" }, null, w);
    const sk = el("div", "skrin", { width: px(CSS) }, null, view);
    const layers = shots.map((m) => { const i = el("img", "", { width: px(CSS), opacity: 0 }, null, sk); i.src = `assets/shots/${m.f}.png`; i.alt = ""; return { m, i }; });
    const rs = rings.map((r) => ({ r, e: el("div", "cincin", { opacity: 0 }, null, sk) }));
    let shown = null;
    return {
      w,
      seek(t) {
        let on = 0;
        layers.forEach(({ m }, i) => { if (t >= m.from) on = i; });
        layers.forEach(({ m, i }, j) => { i.style.opacity = j < on ? 1 : j === on ? (j === 0 ? 1 : eo(pr(t, m.from, m.from + 0.45))) : 0; });
        const hgt = K[shots[on].f]?.height ?? 2000;
        const [cx, cy, z] = along(t, cam);
        const vw = CSS / z, vh = VH / z;
        const x0 = cl(cx - vw / 2, 0, Math.max(0, CSS - vw)), y0 = cl(cy - vh / 2, 0, Math.max(0, hgt - vh));
        sk.style.transform = `scale(${BASE * z}) translate(${-x0}px, ${-y0}px)`;
        rs.forEach(({ r, e }) => {
          e.style.opacity = Math.min(eo(pr(t, r.a, r.a + 0.35)), 1 - pr(t, r.b - 0.3, r.b));
          Object.assign(e.style, { left: px(r.x - 10), top: px(r.y - 8), width: px(r.w + 20), height: px(r.h + 16), borderWidth: px(4 / (BASE * z)) });
        });
        if (shots[on].url !== shown) {
          shown = shots[on].url;
          // An absolute URL is another site (the block explorer); a path is on the Cagar site.
          const m = /^https:\/\/([^/]+)(.*)$/.exec(shown);
          url.innerHTML = m ? `${LOCK}https://<b>${esc(m[1])}</b>${esc(m[2])}` : `${LOCK}https://<b>${esc(X.hos)}</b>${esc(shown)}`;
        }
      },
    };
  }
  const box = (shot, key) => K[shot]?.[key];
  const ring = (b, a, e) => ({ ...b, a, b: e });

  // ---------- scenes ----------
  const hook = column(S("hook"), H.hook.k, [[0, H.hook.h]]);
  const home = column(S("home"), H.home.k, [[0, H.home.h], [T.agentcan, H.home.h2]]);
  const pHome = browser(S("home"), [{ f: "home", url: "/", from: 0 }],
    [[B.home[0] + 1.2, 640, 420, 1], [T.hold0, 640, 420, 1], [T.hold0 + 1.6, 940, 630, 1.8]]);
  const EX = H.ex;
  const guest = column(S("guest"), H.guest.k, [[0, H.guest.h], [T.relayer, H.guest.h2], [T.explorer, H.guest.h3]]);
  const pGuest = browser(S("guest"),
    [{ f: "stay", url: "/stay/seri-pantai", from: 0 }, { f: "stay-done", url: "/stay/seri-pantai", from: T.signs }, { f: "ex-hold", url: EX.hold, from: T.explorer }],
    [[B.guest[0], 760, 470, 1.35], [T.signs, 760, 470, 1.35], [T.relayer - 0.2, 924, 775, 1.6], [T.explorer, 924, 775, 1.6], [T.explorer + 0.05, 450, 640, 1.5]],
    [ring(box("stay", "pay"), B.guest[0] + 0.6, T.signs), ring(box("stay-done", "timeline"), T.relayer + 0.4, T.explorer),
      { x: 266, y: 494, w: 86, h: 30, a: T.explorer + 0.7, b: T.moved }, { x: 266, y: 750, w: 425, h: 32, a: T.moved, b: B.guest[1] }]);
  // The explorer log page opens below its "contract must be verified" banner (CSS y 385–425): the view starts at y 434.
  const host = column(S("host"), H.host.k, [[0, H.host.h], [T.captured, H.host.h2], [T.releases, H.host.h3]]);
  const pHost = browser(S("host"),
    [{ f: "host-pick", url: "/host", from: 0 }, { f: "host-captured", url: "/host", from: T.cleaning + 1.4 }, { f: "ex-capture", url: EX.capture, from: T.captured }],
    [[B.host[0], 640, 640, 1.15], [T.line - 0.6, 640, 640, 1.15], [T.line + 0.4, 300, 860, 1.75], [T.cleaning + 1.4, 300, 860, 1.75], [T.cleaning + 2, 640, 700, 1.3], [T.captured - 0.05, 640, 700, 1.3], [T.captured, 730, 765, 1.2]],
    [{ x: 118, y: 778, w: 290, h: 30, a: T.late, b: T.cleaning + 1.4 }, { x: 118, y: 822, w: 290, h: 30, a: T.cleaning, b: T.cleaning + 1.4 },
      ring(box("host-captured", "notice"), T.cleaning + 1.8, T.captured), { x: 256, y: 619, w: 990, h: 77, a: T.captured + 0.6, b: B.host[1] }]);
  const receipt = column(S("receipt"), H.receipt.k, [[0, H.receipt.h]]);
  const pRec = browser(S("receipt"), [{ f: "receipt", url: H.receipt.url, from: 0 }],
    [[B.receipt[0], 640, 420, 1.1], [T.checks - 0.6, 640, 420, 1.1], [T.checks + 0.6, 924, 600, 1.9]],
    [ring(box("receipt", "lines"), T.browser, T.match + 0.4), { x: 690, y: 645, w: 482, h: 42, a: T.match + 0.4, b: B.receipt[1] }]);
  const expiry = column(S("expiry"), H.expiry.k, [[0, H.expiry.h]], [T.whole, H.expiry.note]);
  const pExp = browser(S("expiry"), [{ f: "ex-expiry", url: H.expiry.url, from: 0 }],
    [[B.expiry[0], 640, 520, 1.1], [T.keeper, 640, 520, 1.1], [T.relexp, 450, 640, 1.5]],
    [{ x: 360, y: 494, w: 112, h: 30, a: T.relexp + 0.3, b: T.whole }, { x: 266, y: 750, w: 425, h: 32, a: T.whole, b: B.expiry[1] }]);
  // The refusal on screen is the relayer's simulation; ex-reject is the same kind of request mined on purpose (status 0).
  const agent = column(S("agent"), H.agent.k, [[0, H.agent.h], [T.refuses, H.agent.h2], [T.reject, H.agent.h2b], [T.revokes, H.agent.h3], [T.cannot, H.agent.h4]]);
  const pAg = browser(S("agent"),
    [{ f: "agent-mandate", url: "/agent", from: 0 }, { f: "agent", url: "/agent", from: T.assume - 0.4 }, { f: "ex-reject", url: EX.reject, from: T.reject - 0.2 },
      { f: "agent-revoked", url: "/agent", from: T.revokes },
      { f: "ex-revoke", url: EX.revoke, from: T.relayer2 - 0.2 }, { f: "agent-inside", url: "/agent", from: T.inside - 0.6 }],
    [[B.agent[0], 330, 700, 1.6], [T.assume - 0.4, 330, 700, 1.6], [T.compromised, 330, 1440, 1.7], [T.tries + 0.4, 330, 1440, 1.7], [T.tries + 1.6, 900, 1060, 1.7],
      [T.reject - 0.25, 900, 1060, 1.7], [T.reject - 0.2, 560, 540, 1.45], [T.revokes, 560, 540, 1.45], [T.revokes + 0.05, 330, 750, 1.45], [T.relayer2 - 0.2, 330, 750, 1.45], [T.relayer2 - 0.15, 450, 640, 1.5],
      [T.inside - 0.6, 450, 640, 1.5], [T.inside - 0.55, 900, 1100, 1.7]],
    [ring(box("agent-mandate", "mandate"), T.mandate, T.assume - 0.4), { x: 104, y: 1380, w: 450, h: 140, a: T.compromised + 0.3, b: T.tries + 0.6 },
      ring(box("agent", "blocked"), T.refuses, T.reject - 0.2),
      { x: 266, y: 494, w: 76, h: 30, a: T.mined, b: T.revokes }, { x: 276, y: 572, w: 985, h: 42, a: T.failed, b: T.revokes }, ring(box("agent-revoked", "status"), T.revokes + 0.4, T.relayer2 - 0.2),
      { x: 360, y: 494, w: 112, h: 30, a: T.relayer2 + 0.2, b: T.inside - 0.6 }, ring(box("agent-inside", "blocked"), T.inside, B.agent[1])]);
  // Stolen agent key: the six drill attacks against a spending budget and a hold mandate (contract test BudgetVsMandate).
  const budget = column(S("budget"), H.budget.k, [[0, H.budget.h], [T.fifteen, H.budget.h2], [T.zero3, H.budget.h3]]);
  const rows = [...S("budget").querySelectorAll(".banding .r")], tot = [...S("budget").querySelectorAll(".banding .jumlah b")];
  // 402 quote from the live site, then the MCP tool (local smoke run): both are recorded outputs, shortened.
  const api = column(S("api"), H.api.k, [[0, H.api.h], [T.a402, H.api.h2], [T.mcp, H.api.h3]]);
  const panes = [...S("api").querySelectorAll(".tx")];
  const proof = column(S("proof"), H.proof.k, [[0, H.proof.h]]);
  const nums = [...S("proof").querySelectorAll(".bukti .k")], tx = S("proof").querySelector(".tx"), src = S("proof").querySelector(".sumber");
  const ak = ["ak-logo", "ak-h", "ak-u", "ak-s"].map((id) => document.getElementById(id));
  const fan = document.getElementById("lk-fan"), a1 = document.getElementById("lk-a1");

  function scene(t, name, col, br) {
    const b = B[name];
    col.seek(t, b);
    if (br) { const k = Math.min(eo(pr(t, b[0], b[0] + 0.6)), 1 - pr(t, b[1] - 0.4, b[1])); br.w.style.opacity = k; br.w.style.transform = `translateY(${(1 - eo(pr(t, b[0], b[0] + 0.7))) * 50}px)`; br.seek(t); }
  }

  function seek(t) {
    // hook: frame 0 already shows the sketch and the headline (social players use it as the thumbnail)
    hook.seek(t, B.hook); playWords(hook.box.querySelectorAll(".w"), t, -1); hook.box.style.opacity = 1 - pr(t, B.hook[1] - 0.4, B.hook[1]);
    hook.box.firstChild.style.opacity = 1;
    S("hook").style.opacity = 1 - pr(t, B.hook[1] - 0.4, B.hook[1]);
    a1.style.strokeDasharray = "600"; a1.style.strokeDashoffset = String(600 * (1 - eo(pr(t, 0, 1.2))) * 0.6);
    fan.style.opacity = 0.35 + 0.65 * eo(pr(t, T.agent0, T.agent0 + 0.6));
    document.getElementById("lk-2").style.opacity = 0.6 + 0.4 * eo(pr(t, T.agent0 - 0.3, T.agent0 + 0.3));
    scene(t, "home", home, pHome);
    scene(t, "guest", guest, pGuest);
    scene(t, "host", host, pHost);
    scene(t, "receipt", receipt, pRec);
    scene(t, "expiry", expiry, pExp);
    scene(t, "agent", agent, pAg);
    scene(t, "budget", budget);
    rows.forEach((r, i) => { const k = eo(pr(t, T.six3 + i * 0.22, T.six3 + i * 0.22 + 0.4)); r.style.opacity = k; r.style.transform = `translateX(${(1 - k) * 30}px)`; });
    tot.forEach((n, i) => { const at = [T.fifteen, T.zero3][i], k = eo(pr(t, at, at + 0.5)); n.style.opacity = k; n.style.transform = `scale(${0.8 + 0.2 * k})`; });
    scene(t, "api", api);
    panes.forEach((n, i) => { const at = [B.api[0] + 0.6, T.mcp - 0.4][i], k = eo(pr(t, at, at + 0.5)); n.style.opacity = k; n.style.transform = `translateY(${(1 - k) * 30}px)`; });
    scene(t, "proof", proof);
    nums.forEach((n, i) => { const at = [T.six, T.zero2, T.tests][i], k = eo(pr(t, at, at + 0.5)); n.style.opacity = k; n.style.transform = `translateY(${(1 - k) * 40}px)`; });
    const kt = eo(pr(t, T.match3 - 0.6, T.match3)); tx.style.opacity = kt; src.style.opacity = kt;
    // end card
    const ka = eo(pr(t, B.akhir[0], B.akhir[0] + 0.6)); S("akhir").style.opacity = ka;
    S("proof").style.visibility = ka >= 1 ? "hidden" : "visible";
    ak[0].style.transform = `scale(${0.85 + 0.15 * eo(pr(t, B.akhir[0], B.akhir[0] + 0.7))})`;
    ak[1].style.opacity = eo(pr(t, T.shouldnt, T.shouldnt + 0.6));
    ak[2].style.opacity = eo(pr(t, T.shouldnt + 1.6, T.shouldnt + 2.2));
    ak[3].style.opacity = eo(pr(t, T.shouldnt + 2.2, T.shouldnt + 2.8));
  }

  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  // A property setter, not onUpdate: timeline.seek() suppresses callbacks by default, but it always sets properties.
  const clock = { _t: 0, get t() { return this._t; }, set t(v) { this._t = v; seek(v); } };
  tl.to(clock, { t: TEMPOH, duration: TEMPOH, ease: "none" }, 0);
  document.querySelectorAll(".cap span").forEach((sp) => {
    const c = sp.parentElement, st = +c.dataset.start, du = +c.dataset.duration;
    tl.fromTo(sp, { opacity: 0 }, { opacity: 1, duration: 0.08, ease: "none" }, st);
    tl.to(sp, { opacity: 0, duration: 0.1, ease: "power2.in" }, st + du - 0.1);
  });
  window.__timelines.main = tl;
  seek(0);
  tl.seek(0);
})();
