// A tiny stick figure who lives in the toy box next to the name.
// Press the red button and he pops out, lands on the "now" line and sits on
// its edge. He walks and sits on the tops of text lines, watches the cursor,
// dozes off, and can be picked up by the head, swung and thrown.
// Press the button again and he jumps back in.
(() => {
  const box = document.querySelector(".toybox");
  const nowEl = document.querySelector(".now");
  if (!box || !nowEl) return;
  const crate = box.querySelector(".crate");
  const homeLink = nowEl.querySelector("a");

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  const ink = getComputedStyle(root).getPropertyValue("--ink").trim() || "#000";

  const cv = document.createElement("canvas");
  cv.setAttribute("aria-hidden", "true");
  cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999";
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d");

  let W, H, dpr;
  function resize() {
    dpr = devicePixelRatio || 1;
    W = innerWidth;
    H = innerHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
  }
  resize();

  // Body (px). Hip is the origin; y grows downward.
  const THIGH = 7, SHIN = 7, LEG = 14, UPPER = 5, FORE = 5;
  const NECK = 11, SHOULDER = 9.5, HEAD_Y = 15.5, HEAD_R = 4.5;
  const G = 2200, SPEED = 30;

  const rand = (a, b) => a + Math.random() * (b - a);
  const chance = (p) => Math.random() < p;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  // ---- Platforms: the top of every line of text, in document coordinates ----
  const SELECTOR = "h1, .links, .now, main h2, main li, .books summary";
  const LIFT = 2; // from the text box top down to where the glyphs start
  let plats = [], floor = { floor: true, l: 6, r: 600, y: 600 };

  function measure() {
    const sx = scrollX, sy = scrollY, out = [];
    const range = document.createRange();
    for (const el of document.querySelectorAll(SELECTOR)) {
      const lines = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.textContent.trim()) continue;
        range.selectNodeContents(n);
        for (const q of range.getClientRects()) {
          if (q.width < 1 || q.height < 4) continue;
          const L = lines.find((L) => Math.abs(L.t - q.top) < 6);
          if (L) { L.l = Math.min(L.l, q.left); L.r = Math.max(L.r, q.right); L.t = Math.min(L.t, q.top); L.b = Math.max(L.b, q.bottom); }
          else lines.push({ l: q.left, r: q.right, t: q.top, b: q.bottom });
        }
      }
      // Inline images (the Longyan eye) extend the line they sit in
      for (const img of el.querySelectorAll("img")) {
        const q = img.getBoundingClientRect(), cy = (q.top + q.bottom) / 2;
        const L = lines.find((L) => cy > L.t && cy < L.b);
        if (L) { L.l = Math.min(L.l, q.left); L.r = Math.max(L.r, q.right); }
      }
      for (const L of lines) out.push({ el, l: L.l + sx, r: L.r + sx, y: L.t + sy + LIFT });
    }
    plats = out;
    floor = { floor: true, l: 6, r: root.clientWidth - 6, y: Math.max(root.scrollHeight, innerHeight) - 2 };
    rebind();
  }

  // After a layout change, put him back on the same line of the same element
  function rebind() {
    const old = s.plat;
    if (!old) return;
    let p = floor;
    if (!old.floor) {
      const same = plats.filter((q) => q.el === old.el);
      if (!same.length) { fallFree(); return; }
      p = same.reduce((a, b) => (Math.abs(b.y - old.y) < Math.abs(a.y - old.y) ? b : a));
    }
    s.plat = p;
    if (s.mode === "sit") { s.x = edgeX(p, s.dir); s.y = p.y; }
    else { s.x = clamp(s.x, p.l + 3, p.r - 3); s.y = p.y - LEG; }
  }

  const homePlat = () => {
    const mine = plats.filter((p) => p.el === nowEl);
    const a = homeLink && homeLink.getBoundingClientRect();
    if (!a) return mine[0];
    const ay = a.top + scrollY;
    return mine.reduce((best, p) => (Math.abs(p.y - ay) < Math.abs(best.y - ay) ? p : best), mine[0]);
  };

  function boxGeom() {
    const r = crate.getBoundingClientRect();
    return { cx: r.left + r.width / 2 + scrollX, top: r.top + scrollY };
  }

  // ---- State ----
  const s = {
    mode: "boxed", // boxed | walk | idle | sit | crouch | air | land | dizzy | held
    x: 0, y: 0, vx: 0, vy: 0, dir: 1,
    t: 0, p: 0, timer: 0, modeT: 0,
    rot: 0, w: 0,
    plat: null, target: null, intent: null, after: null,
    kind: "stand", sleep: false, impact: 0,
    bubble: null, bubbleT: 0, blinkT: 3,
    lastMove: 0, lastNotice: -99,
  };

  function setMode(m) { s.mode = m; s.modeT = 0; }
  function say(text, dur = 0.7) { s.bubble = text; s.bubbleT = dur; }
  function stand(p) { s.plat = p; s.y = p.y - LEG; }
  function edgeX(p, dir) { return dir > 0 ? p.r - 2 : p.l + 2; }

  function idle(kind, dur) { setMode("idle"); s.kind = kind; s.timer = dur ?? rand(1.2, 3.5); }
  function walkOn(dir, dur) { setMode("walk"); if (dir) s.dir = dir; s.timer = dur ?? rand(2, 6); }
  function sitAtEdge() {
    setMode("sit");
    s.x = edgeX(s.plat, s.dir);
    s.y = s.plat.y;
    s.sleep = false;
    s.intent = null;
    s.timer = s.plat.el === nowEl ? rand(14, 30) : rand(6, 14);
  }
  function crouchThen(fn, dur = 0.16) { setMode("crouch"); s.timer = dur; s.after = fn; }
  function jumpTo(tx, ty, T, target, intent) {
    setMode("air");
    s.plat = null;
    s.vx = (tx - s.x) / T;
    s.vy = (ty - s.y) / T - 0.5 * G * T;
    if (Math.abs(s.vx) > 5) s.dir = Math.sign(s.vx);
    s.target = target;
    s.intent = intent || null;
  }
  function fallFree() { setMode("air"); s.plat = null; s.target = null; }

  function choose() {
    if (reduce) { idle("stand", Infinity); return; }
    if (chance(0.12) && tryJumpUp()) return;
    if (s.mode === "walk" || chance(0.35)) {
      idle(pick(["stand", "stand", "look", "look", "stretch", "scratch"]));
      return;
    }
    walkOn(chance(0.4) ? -s.dir : s.dir);
  }

  // Jump up to a line of text above him
  function tryJumpUp() {
    const feet = s.y + LEG;
    const opts = plats.filter((p) => p.y < feet - 18 && p.y > feet - 150 && p.r > s.x - 160 && p.l < s.x + 160 && p.r - p.l > 24);
    if (!opts.length) return false;
    const p = pick(opts);
    const tx = clamp(s.x + rand(-60, 60), p.l + 8, p.r - 8);
    s.dir = tx >= s.x ? 1 : -1;
    crouchThen(() => jumpTo(tx, p.y - LEG, 0.55, p), 0.22);
    return true;
  }

  function atEdge() {
    const p = s.plat;
    if (p.floor) { s.dir *= -1; idle("look", rand(0.6, 1.4)); return; }
    if (s.intent === "sit") { sitAtEdge(); return; }
    const r = Math.random();
    if (r < 0.4) sitAtEdge();
    else if (r < 0.75) { s.dir *= -1; idle("look", rand(0.6, 1.4)); }
    else crouchThen(() => { fallFree(); s.vx = s.dir * rand(60, 110); s.vy = -rand(260, 380); });
  }

  // Glance at the cursor when it comes close; sometimes wave
  function notice() {
    if (ptr.sx == null || s.t - s.lastNotice < 8 || s.t - s.lastMove > 1) return false;
    const dx = ptr.sx + scrollX - s.x, dy = ptr.sy + scrollY - (s.y - HEAD_Y);
    if (dx * dx + dy * dy > 110 * 110) return false;
    s.lastNotice = s.t;
    s.dir = dx >= 0 ? 1 : -1;
    idle(chance(0.5) ? "wave" : "look", 1.6);
    return true;
  }

  // ---- Box ----
  function letOut() {
    measure();
    const home = homePlat();
    if (!home) return;
    box.classList.add("open");
    box.setAttribute("aria-pressed", "true");
    box.setAttribute("aria-label", "Put the little guy back");
    const g = boxGeom();
    Object.assign(s, { x: g.cx, y: g.top + 22, vx: 0, vy: 0, rot: 0, w: 0, dir: 1, sleep: false, bubble: null, impact: 0 });
    const a = homeLink.getBoundingClientRect();
    const tx = clamp(a.left + scrollX + 12, home.l + 6, home.r - 30);
    if (reduce) { stand(home); s.dir = 1; sitAtEdge(); return; }
    // Wait for the lid to open, then spring out
    crouchThen(() => jumpTo(tx, home.y - LEG, 0.55, home, "sit"), 0.14);
  }

  function putBack() {
    if (reduce) { enterBox(); return; }
    const g = boxGeom();
    s.sleep = false;
    s.intent = null;
    s.dir = g.cx >= s.x ? 1 : -1;
    const go = () => {
      const d = Math.hypot(g.cx - s.x, g.top - s.y);
      jumpTo(g.cx, g.top + 26, clamp(d / 450, 0.5, 0.9), "box");
    };
    if (s.mode === "air") go();
    else {
      if (s.mode === "sit") stand(s.plat);
      say("!", 0.4);
      crouchThen(go, 0.2);
    }
  }

  function enterBox() {
    setMode("boxed");
    s.plat = null;
    s.target = null;
    box.classList.remove("open");
    box.setAttribute("aria-pressed", "false");
    box.setAttribute("aria-label", "Let the little guy out");
  }

  box.addEventListener("click", () => {
    if (s.mode === "boxed") letOut();
    else if (s.mode !== "held") putBack();
  });

  // ---- Simulation ----
  function step(dt) {
    s.t += dt;
    s.modeT += dt;
    if (s.bubble && (s.bubbleT -= dt) <= 0) s.bubble = null;
    if ((s.blinkT -= dt) < -0.13) s.blinkT = rand(2, 6);

    switch (s.mode) {
      case "boxed": return;
      case "held": return held(dt);
      case "air": return air(dt);
      case "crouch":
        if ((s.timer -= dt) <= 0) s.after();
        return;
      case "land":
        if ((s.timer -= dt) <= 0) {
          if (s.impact > 1500 && !reduce) { setMode("dizzy"); s.timer = 2.2; say("@#!", 0.8); }
          else afterLanding();
        }
        return;
      case "dizzy":
        if ((s.timer -= dt) <= 0) afterLanding();
        return;
      case "sit": return sit(dt);
      case "walk": return walk(dt);
      case "idle":
        s.timer -= dt;
        if (s.kind !== "wave" && s.kind !== "look" && notice()) return;
        if (s.timer <= 0) choose();
        return;
    }
  }

  function afterLanding() {
    s.impact = 0;
    if (s.intent === "sit" && !s.plat.floor) {
      walkOn(1, Infinity); // walk to the right-hand end of the line
      s.intent = "sit";
      return;
    }
    s.intent = null;
    idle(chance(0.5) ? "look" : "stand", rand(0.6, 1.4));
  }

  function walk(dt) {
    const p = s.plat;
    s.x += s.dir * SPEED * dt;
    s.p += (Math.PI * SPEED * dt) / 12;
    s.timer -= dt;
    const lo = p.l + 3, hi = p.r - 3;
    if (s.dir > 0 ? s.x >= hi : s.x <= lo) { s.x = clamp(s.x, lo, hi); atEdge(); return; }
    if (s.intent !== "sit" && notice()) return;
    if (s.timer <= 0) choose();
  }

  function sit(dt) {
    s.timer -= dt;
    const quiet = s.t - s.lastMove;
    if (!s.sleep && !reduce && s.modeT > 12 && quiet > 8) s.sleep = true;
    if (s.sleep) {
      if (quiet < 0.2 && cursorNear(150)) { s.sleep = false; s.modeT = 0; say("!", 0.6); }
      return;
    }
    if (s.timer > 0 || reduce) return;
    if (chance(s.plat.el === nowEl ? 0.2 : 0.45)) {
      stand(s.plat);
      s.dir *= -1;
      s.x += s.dir * 4;
      walkOn(s.dir, rand(1.5, 4));
    } else s.timer = rand(6, 14);
  }

  function cursorNear(r) {
    if (ptr.sx == null) return false;
    const dx = ptr.sx + scrollX - s.x, dy = ptr.sy + scrollY - (s.y - HEAD_Y);
    return dx * dx + dy * dy < r * r;
  }

  function held(dt) {
    const { vx } = pointerVelocity();
    const target = clamp(vx * 0.0015, -0.9, 0.9);
    s.w += ((target - s.rot) * 140 - s.w * 9) * dt;
    s.rot += s.w * dt;
    s.x = ptr.sx + scrollX - HEAD_Y * Math.sin(s.rot);
    s.y = ptr.sy + scrollY + HEAD_Y * Math.cos(s.rot);
  }

  function air(dt) {
    const prevFeet = s.y + LEG;
    s.vy += G * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.w += (-s.rot * 80 - s.w * 6) * dt;
    s.rot += s.w * dt;
    if (s.target !== "box") {
      if (s.x < floor.l + 2) { s.x = floor.l + 2; s.vx = Math.abs(s.vx) * 0.5; }
      if (s.x > floor.r - 2) { s.x = floor.r - 2; s.vx = -Math.abs(s.vx) * 0.5; }
    }
    if (s.y < 22 && s.vy < 0) { s.y = 22; s.vy = -s.vy * 0.4; }

    if (s.target === "box") {
      if (s.vy > 0 && s.y >= boxGeom().top + 20) enterBox();
      return;
    }
    if (s.vy <= 0) return;
    const feet = s.y + LEG;
    const cands = s.target ? [s.target, floor] : [...plats, floor];
    for (const p of cands) {
      if (prevFeet <= p.y + 0.5 && feet >= p.y && (p.floor || (s.x >= p.l && s.x <= p.r))) { land(p); return; }
    }
    if (s.target && s.y > s.target.y + 80) s.target = null; // missed: land anywhere
  }

  function land(p) {
    s.impact = Math.max(s.impact, s.vy);
    stand(p);
    if (s.vy > 1100) { s.vy *= -0.3; s.vx *= 0.5; s.plat = null; return; } // bounce
    s.vx = s.vy = s.rot = s.w = 0;
    s.target = null;
    setMode("land");
    s.timer = 0.28;
  }

  // ---- Poses ----
  // legs: [thigh angle, knee bend]; arms: [upper angle, elbow bend].
  // Angles are from straight down; positive points the way he faces.
  function pose() {
    const t = s.t;
    const P = {
      lean: 0.02, head: [0, 0.35 * Math.sin(t * 2.2)], ground: true, dy: 0,
      legs: [[0.08, 0.05], [-0.08, 0.05]],
      arms: [[0.12, 0.15], [-0.12, 0.15]],
    };
    switch (s.mode) {
      case "walk": {
        const a = Math.sin(s.p) * 0.45, c = Math.cos(s.p);
        P.legs = [[a, 0.9 * Math.max(0, c) + 0.05], [-a, 0.9 * Math.max(0, -c) + 0.05]];
        P.arms = [[-a * 0.8, 0.35], [a * 0.8, 0.35]];
        P.lean = 0.07;
        P.head = [0, 0];
        break;
      }
      case "idle":
        if (s.kind === "stretch") {
          const e = Math.sin(Math.PI * clamp(s.modeT / 1.6, 0, 1));
          P.arms = [[0.12 + 2.75 * e, 0.15], [-0.12 - 2.75 * e, 0.15]];
          P.lean = 0.02 - 0.14 * e;
          P.head = [-0.6 * e, -0.4 * e];
        } else if (s.kind === "wave") {
          P.arms = [[2.5 + 0.3 * Math.sin(t * 13), 0.5 + 0.45 * Math.sin(t * 13)], [-0.12, 0.15]];
        } else if (s.kind === "scratch") {
          P.arms = [[2.0, 2.2 + 0.25 * Math.sin(t * 22)], [-0.12, 0.15]];
          P.head = [0.4, 0.3];
        }
        break;
      case "crouch":
      case "land":
        P.legs = [[0.95, 1.7], [0.75, 1.5]];
        P.arms = [[0.7, 0.5], [-0.3, 0.5]];
        P.lean = 0.25;
        P.head = [0, 0];
        break;
      case "dizzy":
        P.lean = 0.12 * Math.sin(t * 5);
        P.arms = [[0.3 + 0.1 * Math.sin(t * 5), 0.2], [-0.3, 0.2]];
        P.legs = [[0.12, 0.15], [-0.12, 0.15]];
        break;
      case "air":
        P.ground = false;
        P.head = [0, 0];
        if (s.vy < 0) {
          P.legs = [[0.7, 1.3], [0.2, 0.9]];
          P.arms = [[2.3, 0.3], [-2.3, 0.3]];
        } else {
          P.legs = [[0.35, 0.25], [-0.3, 0.35]];
          P.arms = [[1.9 + 0.25 * Math.sin(t * 20), 0.2], [-1.9 - 0.25 * Math.sin(t * 20 + 1), 0.2]];
        }
        break;
      case "held": {
        P.ground = false;
        P.head = [0, 0];
        const k = Math.sin(t * 15);
        P.legs = [[0.2 + 0.4 * k, 0.5 + 0.4 * k], [-0.2 - 0.4 * k, 0.5 - 0.4 * k]];
        P.arms = [[2.2 + 0.3 * Math.sin(t * 17), 0.4], [-2.2 - 0.3 * Math.sin(t * 17 + 1), 0.4]];
        break;
      }
      case "sit": {
        P.ground = false;
        P.dy = -1;
        const th = Math.PI / 2 - 0.05;
        if (s.sleep) {
          P.legs = [[th, th - 0.08], [th, th - 0.02]];
          P.arms = [[0.4, 0.5], [0.2, 0.5]];
          P.lean = 0.22;
          P.head = [1, 1.3];
        } else {
          const kick = reduce ? 0 : 0.35;
          P.legs = [[th, th - 0.1 - kick * Math.sin(t * 3)], [th, th - 0.1 - kick * Math.sin(t * 3 + Math.PI)]];
          P.arms = [[-0.55, -0.2], [-0.75, -0.2]];
          P.lean = -0.06;
          P.head = [0, 0.25 * Math.sin(t * 1.7)];
        }
        break;
      }
    }
    if (P.ground) {
      let maxFoot = 0;
      for (const [th, b] of P.legs) maxFoot = Math.max(maxFoot, THIGH * Math.cos(th) + SHIN * Math.cos(th - b));
      P.dy = LEG - maxFoot;
    }
    return P;
  }

  // ---- Drawing ----
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (s.mode === "boxed") return;
    const P = pose();
    const ox = s.x - scrollX, oy = s.y - scrollY + P.dy;

    ctx.save();
    // Hide whatever part of him is still inside the box
    if (box.classList.contains("open")) {
      const g = boxGeom();
      if (Math.abs(s.x - g.cx) < 18 && s.y + LEG > g.top) {
        ctx.beginPath();
        ctx.rect(0, 0, W, g.top - scrollY);
        ctx.clip();
      }
    }
    ctx.translate(ox, oy);
    ctx.rotate(s.rot);
    ctx.scale(s.dir, 1);
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 2;
    ctx.lineCap = ctx.lineJoin = "round";

    const sl = Math.sin(P.lean), cl = Math.cos(P.lean);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(sl * NECK, -cl * NECK);
    for (const [th, b] of P.legs) {
      const kx = THIGH * Math.sin(th), ky = THIGH * Math.cos(th);
      ctx.moveTo(0, 0);
      ctx.lineTo(kx, ky);
      ctx.lineTo(kx + SHIN * Math.sin(th - b), ky + SHIN * Math.cos(th - b));
    }
    const shx = sl * SHOULDER, shy = -cl * SHOULDER;
    for (const [u, f] of P.arms) {
      const ex = shx + UPPER * Math.sin(u), ey = shy + UPPER * Math.cos(u);
      ctx.moveTo(shx, shy);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex + FORE * Math.sin(u + f), ey + FORE * Math.cos(u + f));
    }
    ctx.stroke();

    const hx = sl * HEAD_Y + P.head[0], hy = -cl * HEAD_Y + P.head[1];
    ctx.beginPath();
    ctx.arc(hx, hy, HEAD_R, 0, Math.PI * 2);
    ctx.stroke();

    // Head position on screen, for the eye, bubbles, z's and stars
    const m = ctx.getTransform();
    const hs = m.transformPoint(new DOMPoint(hx, hy));
    const headX = hs.x / dpr, headY = hs.y / dpr;

    // Eye: looks forward, follows a nearby cursor, blinks, closes when asleep
    let ex = 1.6, ey = -0.2;
    if (s.mode === "held") { ex = 0.4; ey = 1.2; }
    else if (ptr.sx != null && s.t - s.lastMove < 4) {
      const dx = ptr.sx - headX, dy = ptr.sy - headY, d = Math.hypot(dx, dy);
      if (d < 260 && d > 1) {
        // screen direction -> body frame
        const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
        ex = ((dx * c - dy * sn) / d) * 1.7 * s.dir;
        ey = ((dx * sn + dy * c) / d) * 1.7;
      }
    } else if (s.mode === "idle" && s.kind === "look") {
      ex = 1.7 * Math.sin(s.modeT * 2.2);
    }
    if (s.sleep || s.blinkT < 0 || s.mode === "dizzy") {
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(hx + ex - 1.3, hy + ey);
      ctx.lineTo(hx + ex + 1.3, hy + ey);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(hx + ex, hy + ey, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.textAlign = "center";
    if (s.bubble) {
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      ctx.fillText(s.bubble, headX, headY - 9);
    }
    if (s.sleep) {
      for (let i = 0; i < 3; i++) {
        const ph = (s.t * 0.5 + i / 3) % 1;
        ctx.globalAlpha = Math.sin(Math.PI * ph);
        ctx.font = `500 ${7 + ph * 4}px Inter, system-ui, sans-serif`;
        ctx.fillText("z", headX + 6 + ph * 8, headY - 5 - ph * 16);
      }
      ctx.globalAlpha = 1;
    }
    if (s.mode === "dizzy") {
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const a = s.t * 6 + (i * Math.PI * 2) / 3;
        const x = headX + Math.cos(a) * 7, y = headY - 7 + Math.sin(a) * 2.5;
        ctx.beginPath();
        ctx.moveTo(x - 1.5, y); ctx.lineTo(x + 1.5, y);
        ctx.moveTo(x, y - 1.5); ctx.lineTo(x, y + 1.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    step(Math.min(0.05, (now - last) / 1000));
    last = now;
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---- Layout tracking ----
  addEventListener("resize", () => { resize(); measure(); });
  new ResizeObserver(() => measure()).observe(document.body);
  if (document.fonts) document.fonts.ready.then(measure);

  // ---- Input ----
  const ptr = { sx: null, sy: null, hist: [], downT: 0, downX: 0, downY: 0 };
  function pointerVelocity() {
    const now = performance.now();
    while (ptr.hist.length > 1 && now - ptr.hist[0].t > 80) ptr.hist.shift();
    const a = ptr.hist[0];
    const dt = a ? (now - a.t) / 1000 : 0;
    if (dt <= 0.008) return { vx: 0, vy: 0 };
    return { vx: (ptr.sx - a.x) / dt, vy: (ptr.sy - a.y) / dt };
  }

  function hit(cx, cy) {
    if (s.mode === "boxed") return false;
    const dx = cx + scrollX - s.x, dy = cy + scrollY - s.y;
    const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
    const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
    return Math.abs(lx) < 12 && ly > -23 && ly < 15;
  }

  let dragging = null, justDragged = false, hovering = false;
  const setCursor = (c) => { root.style.cursor = c; };
  function track(x, y) { ptr.sx = x; ptr.sy = y; s.lastMove = s.t; }

  function grab(x, y) {
    track(x, y);
    setMode("held");
    s.plat = null;
    s.target = null;
    s.intent = null;
    s.sleep = false;
    s.w = 0;
    ptr.hist = [{ x, y, t: performance.now() }];
    ptr.downT = performance.now();
    ptr.downX = x;
    ptr.downY = y;
    say("!", 0.5);
    setCursor("grabbing");
  }
  function drag(x, y) {
    track(x, y);
    ptr.hist.push({ x, y, t: performance.now() });
  }
  function release() {
    const tap = performance.now() - ptr.downT < 200 && Math.hypot(ptr.sx - ptr.downX, ptr.sy - ptr.downY) < 5;
    fallFree();
    if (tap) { s.vx = 0; s.vy = -330; say(pick(["hey!", "!", "?"]), 0.7); }
    else {
      const { vx, vy } = pointerVelocity();
      s.vx = clamp(vx, -2500, 2500);
      s.vy = clamp(vy, -2500, 2500);
      if (Math.hypot(vx, vy) > 1200) say("wheee", 0.8);
    }
    dragging = null;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 0);
    setCursor(hovering ? "grab" : "");
  }

  addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button !== 0 || !hit(e.clientX, e.clientY)) return;
    e.preventDefault();
    e.stopPropagation();
    dragging = e.pointerId;
    grab(e.clientX, e.clientY);
  }, true);

  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    if (dragging === e.pointerId) { drag(e.clientX, e.clientY); return; }
    track(e.clientX, e.clientY);
    const h = hit(e.clientX, e.clientY);
    if (h !== hovering) { hovering = h; setCursor(h ? "grab" : ""); }
  }, true);

  const end = (e) => { if (dragging === e.pointerId) release(); };
  addEventListener("pointerup", end, true);
  addEventListener("pointercancel", end, true);

  // A drag that ends over a link shouldn't click it
  addEventListener("click", (e) => {
    if (justDragged) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // Touch: only block scrolling while holding him
  addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (e.touches.length !== 1) return;
    if (!hit(t.clientX, t.clientY)) { track(t.clientX, t.clientY); return; }
    e.preventDefault();
    dragging = "touch";
    grab(t.clientX, t.clientY);
  }, { passive: false, capture: true });
  addEventListener("touchmove", (e) => {
    if (dragging !== "touch") return;
    e.preventDefault();
    drag(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false, capture: true });
  const touchEnd = () => { if (dragging === "touch") release(); };
  addEventListener("touchend", touchEnd, true);
  addEventListener("touchcancel", touchEnd, true);
})();
