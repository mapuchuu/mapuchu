// A tiny stick figure who lives in the toy box next to the name.
// Press the red button and he springs out like a jack-in-the-box, lands on
// the "now" line and sits on its edge. He walks on the actual tops of the
// letters, walks along any line (his head pokes up past the one above),
// watches the cursor, and panics when you pick him up by the head. If the
// cursor hovers just above him he may jump up, grab it, swing and flip off.
// Now and then he cartwheels, climbs up or down between lines, throws a
// grappling hook up to a line too high to jump to and climbs the rope, sprints (and
// skids to a teetering stop at the end of a line), reads the words under his
// feet, dances, sneezes or trips. At the bottom of the page he potters about
// for a while before heading for the mortar.
// Press the button again, or dangle him over the box, to put him back.
(() => {
  const box = document.querySelector(".toybox");
  const nowEl = document.querySelector(".now");
  if (!box || !nowEl) return;
  const crate = box.querySelector(".crate");
  const homeLink = nowEl.querySelector("a");

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  const ink = getComputedStyle(root).getPropertyValue("--ink").trim() || "#000";
  const paper = getComputedStyle(root).getPropertyValue("--bg").trim() || "#fff";

  // The canvas sits in the page rather than being fixed to the screen, so a
  // scroll moves it together with the text (on the compositor) and he can't
  // trail behind. It covers the screen plus a margin above and below and is
  // re-placed each frame. The layer around it is cut to the page's height so
  // the canvas never makes the page longer.
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:absolute;left:0;top:0;width:100%;height:0;overflow:hidden;pointer-events:none;z-index:9999";
  const cv = document.createElement("canvas");
  cv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
  layer.appendChild(cv);
  document.body.appendChild(layer);
  const ctx = cv.getContext("2d");

  // W x CH: canvas size in CSS px. VX, VY: its top-left in page coordinates.
  let W, H, CH, dpr, VX = 0, VY = 0, docH = 0;
  function resize() {
    dpr = devicePixelRatio || 1;
    W = root.clientWidth;
    H = innerHeight;
    CH = Math.ceil(H * 1.8);
    cv.width = W * dpr;
    cv.height = CH * dpr;
    cv.style.width = W + "px";
    cv.style.height = CH + "px";
  }
  resize();
  function place() {
    const y = clamp(Math.round(scrollY - H * 0.4), 0, Math.max(0, docH - CH));
    if (y !== VY) { VY = y; cv.style.transform = `translateY(${y}px)`; }
  }

  // Body (px). Hip is the origin; y grows downward.
  const THIGH = 7, SHIN = 7, LEG = 14, UPPER = 6.5, FORE = 6.5; // long arms, to reach round the big head
  // HEAD_R: half the head's height. It's a bobblehead, so the face photo reads;
  // the chin sits on the top of the neck.
  const NECK = 11, SHOULDER = 9.5, HEAD_R = 9.5, HEAD_Y = NECK - 1 + HEAD_R, HEAD_W = HEAD_R * 0.75; // HEAD_W: half its width
  const G = 2200, WALK = 30, TIGHT = 0; // TIGHT: min headroom to stand on a line (any line will do: his head can poke up past the one above)

  const rand = (a, b) => a + Math.random() * (b - a);
  const chance = (p) => Math.random() < p;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  // ---- Ground: the real top of every letter, in document coordinates ----
  // The browser only gives a box per line, whose top sits above the letters.
  // Each glyph is drawn once off screen and scanned column by column for the
  // top of its ink, so an "h" is tall only over its stem and x-height over its
  // shoulder, a "T" is tall across its bar, and so on: the ground follows the
  // real outline of the letters, not their bounding boxes.
  const mcv = document.createElement("canvas");
  const mctx = mcv.getContext("2d", { willReadFrequently: true });
  const glyphCache = new Map();
  const GS = 4; // scan at 4x for sub-pixel tops
  function glyph(font, ch) {
    const key = font + "\u0000" + ch;
    let v = glyphCache.get(key);
    if (v) return v;
    mctx.font = font;
    const m = mctx.measureText(ch);
    const asc = m.actualBoundingBoxAscent, pad = 3;
    const w = Math.ceil(m.width + Math.max(0, m.actualBoundingBoxRight - m.width)) + pad * 2;
    const h = Math.ceil(asc + Math.max(0, m.actualBoundingBoxDescent)) + pad * 2;
    let runs = null;
    if (w > 0 && h > 0 && w < 200 && h < 200) {
      mcv.width = w * GS;
      mcv.height = h * GS;
      mctx.setTransform(GS, 0, 0, GS, 0, 0);
      mctx.font = font;
      mctx.textBaseline = "alphabetic";
      mctx.fillText(ch, pad, pad + asc);
      const d = mctx.getImageData(0, 0, mcv.width, mcv.height).data, W4 = mcv.width;
      runs = [];
      for (let c = 0; c < w; c++) {
        // First row (from the top) with solid ink anywhere in this pixel column
        let top = -1;
        for (let y = 0; y < mcv.height && top < 0; y++) {
          for (let k = 0; k < GS; k++) if (d[(y * W4 + c * GS + k) * 4 + 3] > 110) { top = y; break; }
        }
        if (top < 0) continue;
        const ht = pad + asc - top / GS, x = c - pad; // height above the baseline, x from the glyph's origin
        const last = runs[runs.length - 1];
        // Columns of about the same height make one run
        if (last && last[1] === x && Math.abs(last[2] - ht) < 0.8) { last[1] = x + 1; last[2] = Math.max(last[2], ht); }
        else runs.push([x, x + 1, ht]);
      }
      if (!runs.length) runs = null;
    }
    v = [asc, m.fontBoundingBoxAscent, runs];
    glyphCache.set(key, v);
    return v;
  }

  const SELECTOR = "h1, .links, .now, main h2, main li, .books summary";
  let plats = [], floor = { floor: true, l: 6, r: 600, y: 600 };

  function measure() {
    const sx = scrollX, sy = scrollY, out = [];
    const range = document.createRange();
    for (const el of document.querySelectorAll(SELECTOR)) {
      // Skip text that isn't shown (the book list while Latest reads is
      // closed still has a layout, so it would be an invisible ledge)
      if (el.closest("details:not([open])") && !el.closest("summary")) continue;
      if (el.checkVisibility && !el.checkVisibility()) continue;
      const lines = [];
      const lineAt = (base) => {
        let L = lines.find((L) => Math.abs(L.base - base) < 4);
        if (!L) lines.push((L = { base, segs: [] }));
        return L;
      };
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent;
        if (!text.trim()) continue;
        const cs = getComputedStyle(n.parentElement);
        const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        for (let i = 0; i < text.length; ) {
          const len = text.codePointAt(i) > 0xffff ? 2 : 1;
          const ch = text.slice(i, i + len);
          if (!/\s/.test(ch)) {
            range.setStart(n, i);
            range.setEnd(n, i + len);
            const q = range.getClientRects()[0];
            if (q && q.width > 0.5) {
              const [asc, fontAsc, runs] = glyph(font, ch);
              const base = q.top + fontAsc, L = lineAt(base);
              if (!runs) L.segs.push({ l: q.left + sx, r: q.right + sx, top: base - asc + sy });
              // The letter's outline, a run at a time, kept inside its box
              else for (const [a, b, ht] of runs) {
                const l = Math.max(q.left, q.left + a), r = Math.min(q.right, q.left + b);
                if (r - l > 0.2) L.segs.push({ l: l + sx, r: r + sx, top: base - ht + sy });
              }
            }
          }
          i += len;
        }
      }
      // Inline images (the Longyan eye) and icons (GitHub, LinkedIn, email) are ground too
      for (const img of el.querySelectorAll("img, svg")) {
        const q = img.getBoundingClientRect();
        if (!q.width) continue;
        // Icons with no text beside them make a line of their own
        const L = lines.find((L) => L.base > q.top - 2 && L.base < q.bottom + 6) || lineAt(q.bottom);
        if (L) L.segs.push({ l: q.left + sx, r: q.right + sx, top: q.top + sy });
      }
      for (const L of lines) {
        if (!L.segs.length) continue;
        L.segs.sort((a, b) => a.l - b.l);
        // The line's usual letter height (x-height, mostly): where his feet prefer to go
        const tops = L.segs.map((g) => g.top).sort((a, b) => a - b);
        out.push({
          xh: tops[Math.floor(tops.length * 0.6)],
          el,
          l: L.segs[0].l,
          r: Math.max(...L.segs.map((g) => g.r)),
          y: Math.min(...L.segs.map((g) => g.top)),
          base: L.base + sy,
          segs: L.segs,
        });
      }
    }
    plats = out;
    findRemarks(sx, sy);
    wake();
    layer.style.height = "0px";
    docH = Math.max(root.scrollHeight, innerHeight);
    layer.style.height = docH + "px";
    floor = { floor: true, l: 6, r: root.clientWidth - 6, y: docH - 2 };
    rebind();
  }

  // Height of the ground under x: the tallest letter under his feet,
  // bridging the small gaps between words.
  function surface(p, x, hw = 3) {
    if (p.floor) return p.y;
    let best = Infinity, left = null, right = null;
    for (const g of p.segs) {
      if (g.r < x - hw) { left = g; continue; }
      if (g.l > x + hw) { right = g; break; }
      best = Math.min(best, g.top);
    }
    if (best === Infinity) best = Math.min(left ? left.top : Infinity, right ? right.top : Infinity);
    return best === Infinity ? p.y : best;
  }

  // Space between the ground under x and the line of text above it
  function headroom(p, x) {
    const top = surface(p, x);
    let above = -Infinity;
    for (const q of plats) {
      if (q === p || q.base >= top - 1 || q.r < x - 8 || q.l > x + 8) continue;
      above = Math.max(above, q.base);
    }
    return above === -Infinity ? Infinity : top - (above + 4);
  }

  // After a layout change, put him back on the same line of the same element
  // The same line of the same element in the fresh measurements
  function remeasured(old) {
    if (!old || old.floor || plats.includes(old)) return old;
    const same = plats.filter((q) => q.el === old.el);
    return same.length ? same.reduce((a, b) => (Math.abs(b.y - old.y) < Math.abs(a.y - old.y) ? b : a)) : old;
  }
  function rebind() {
    // A hook or a climb in progress keeps hold of its line
    if (s.hk) {
      const o = s.hk.p, n = remeasured(o);
      if (n !== o) { s.hk.A.y += n.y - o.y; s.hk.p = n; }
    }
    if (s.cl) {
      const o = s.cl.p, n = remeasured(o);
      if (n !== o && s.mode === "climb") { const d = n.y - o.y; s.cl.hy += d; for (const k of s.cl.keys || []) k.y += d; }
      s.cl.p = n;
      if (s.cl.top) s.cl.top = remeasured(s.cl.top);
    }
    const old = s.plat;
    if (!old) return;
    let p = floor;
    if (old.floor && floor.y > old.y + 1) { fallFree(); s.vx = 0; s.vy = 0; return; } // page grew: free fall
    if (!old.floor) {
      const same = plats.filter((q) => q.el === old.el);
      if (!same.length) { fallFree(); return; }
      p = same.reduce((a, b) => (Math.abs(b.y - old.y) < Math.abs(a.y - old.y) ? b : a));
    }
    s.plat = p;
    if (s.mode === "sit") { s.x = edgeX(p, s.dir); s.y = surface(p, s.x, 2); }
    else { s.x = clamp(s.x, p.l + 3, p.r - 3); s.y = surface(p, s.x) - LEG; }
  }

  const homePlat = () => {
    const mine = plats.filter((p) => p.el === nowEl);
    if (!mine.length) return null;
    const ay = homeLink.getBoundingClientRect().bottom + scrollY;
    return mine.reduce((best, p) => (Math.abs(p.base - ay) < Math.abs(best.base - ay) ? p : best));
  };

  function boxGeom() {
    const r = crate.getBoundingClientRect();
    return { cx: r.left + r.width / 2 + scrollX, top: r.top + scrollY };
  }
  const lidOpen = () => box.classList.contains("open");
  function openLid() {
    box.classList.add("open");
    box.setAttribute("aria-pressed", "true");
    box.setAttribute("aria-label", "Put the little guy back");
  }
  function closeLid() {
    box.classList.remove("open");
    box.setAttribute("aria-pressed", s.mode === "boxed" ? "false" : "true");
    box.setAttribute("aria-label", s.mode === "boxed" ? "Let the little guy out" : "Put the little guy back");
  }

  // ---- State ----
  const s = {
    mode: "boxed", // boxed | spring | walk | idle | sit | crouch | air | land | dizzy | held | hang | jet | perch | tele | cartwheel | climb | hook | skid | slide | tumble | stumble
    x: 0, y: 0, vx: 0, vy: 0, dir: 1,
    t: 0, p: 0, timer: 0, modeT: 0,
    rot: 0, w: 0, overBox: false, ax: 0, mortarT: 0, aimedT: 0, clickT: 0, follow: false,
    plat: null, target: null, intent: null, after: null, launch: null,
    kind: "stand", sleep: false, impact: 0,
    bubble: null, bubbleT: 0, blinkT: 3,
    loose: false, heldT: 0, sweatT: 0, limp: false,
    lastMove: 0, lastNotice: -99, lastGrab: -99,
    spin: 0, spinDir: 1, hangT: 0, goingHome: false,
    run: false, dashT: 0, skidA: 0, cartPiv: 0, cl: null, mortarAt: 0, zone: null, nextRemark: 4, hatT: -9, hatEnd: -9, fishing: false, lookAt: null, gaze: 0, watchUntil: 0, watchNext: 0, ikH: 0, ikT: 0, ikG: null, ikV: null, sneezed: false, pvx: 0, pvy: 0, px: 0, py: 0,
    energy: 0.8, lastBored: 0, braceAt: -99, pointAt: null, lastPoint: -99, hoverT: 0, lastPet: -99, lastStartle: -99, gt: null, blend: null, lastP: null, lastPT: -9, hk: null, hands: null,
  };
  const spring = { L: 0, v: 0, target: 0, k: 900, damp: 10, hold: 0 };
  let parts = [];
  let busy = false; // box animation in progress

  function setMode(m) {
    // Remember the pose he's in, to ease out of it
    s.blend = s.lastP && s.t - s.lastPT < 0.1 ? s.lastP : null;
    s.mode = m; s.modeT = 0; s.run = false; s.fishing = false;
  }
  function say(text, dur = 0.7) { s.bubble = text; s.bubbleT = dur; s.bubOff = null; }
  function stand(p) { s.plat = p; s.y = surface(p, s.x) - LEG; }
  function edgeX(p, dir) { return dir > 0 ? p.r - 6 : p.l + 6; } // seat: hips well onto the last letter

  function idle(kind, dur) { setMode("idle"); s.kind = kind; s.timer = dur ?? rand(1.2, 3.5); }
  function walkOn(dir, dur) { setMode("walk"); if (dir) s.dir = dir; s.timer = dur ?? rand(2, 6); }
  function sitAtEdge() {
    setMode("sit");
    s.x = edgeX(s.plat, s.dir);
    s.y = surface(s.plat, s.x, 2);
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
    const fl = s.plat && s.plat.floor;
    // At the bottom of the page he potters about for a while before heading for the mortar
    if (fl && (reduce || s.t > s.mortarAt)) { toMortar(); return; }
    if (reduce) { idle("stand", Infinity); return; }
    const e = s.energy, pep = 0.4 + 0.9 * e; // tired: fewer stunts; wired: more
    // Nobody's moved the mouse in a while: he tries to get your attention
    if (s.t - s.lastMove > 30 && s.t - s.lastBored > 40 && chance(0.5)) {
      s.lastBored = s.t;
      idle("wave", 2);
      say(pick(["hello?", "anyone there?", "psst", "helloooo"]), 1.4);
      return;
    }
    // Worn out: yawn, then off to the end of the line for a sit
    if (e < 0.3 && !fl && chance(0.5)) {
      if (chance(0.5)) { idle("yawn", 2.2); say(pick(["*yawn*", "yaaawn", "so sleepy"]), 1.3); return; }
      const [lo, hi] = bounds(s.plat);
      walkOn(hi - s.x < s.x - lo ? 1 : -1, Infinity);
      s.intent = "sit";
      return;
    }
    if (chance((fl ? 0.3 : 0.16) * pep) && tryClimb()) return;
    if (chance(0.08 * pep) && tryJumpUp()) return;
    if (chance(0.07 * pep) && tryHook()) return;
    if (chance(0.09 * pep) && tryCartwheel()) return;
    if (s.mode === "walk" || chance(0.35)) {
      const kinds = ["stand", "stand", "look", "look", "stretch", "scratch", "dance", "tap", "sneeze"];
      if (e > 0.8) kinds.push("dance", "tap");
      if (e < 0.45) kinds.push("yawn", "stand");
      if (!fl) kinds.push("read", "read");
      const kind = pick(kinds);
      idle(kind, { read: rand(2.5, 4), dance: rand(2, 3.5), tap: rand(1.5, 3), sneeze: 1.6, yawn: 2.2 }[kind]);
      if (kind === "dance") say("\u266A", 1.2);
      if (kind === "yawn") say("*yawn*", 1.2);
      if (kind === "read") say(pick(["hmm", "ooh", "huh"]), 0.9);
      s.sneezed = false;
      return;
    }
    const dir = chance(0.4) ? -s.dir : s.dir;
    const [lo, hi] = bounds(s.plat);
    if (chance((fl ? 0.3 : 0.18) * pep) && hi - lo > 140) { run(dir); return; }
    walkOn(dir);
  }

  // Where he can walk on p. On the floor the mortar stands in the way,
  // unless he's heading for it.
  function bounds(p) {
    if (p.floor && s.intent !== "mortar") {
      // Not past the mortar, but if he's already standing closer than that
      // (dropped there, or he stopped on his way in) he stays put rather than
      // being yanked back
      const m = mortarGeom().x, l = p.l + 3, r = p.r - 3;
      if (s.x < m) return [l, Math.min(r, Math.max(m - 30, s.x))];
      return [Math.min(r, Math.max(l, m + 30, s.x)), r];
    }
    return [p.l + 3, p.r - 3];
  }

  // ---- Cartwheel: arms up, then hand, hand, foot, foot along the line ----
  // During the turn he's a rigid star that rolls over whichever hand or
  // foot is touching the letters, so nothing slides.
  const CART_ARMS = [[2.45, 0], [-2.45, 0]], CART_LEGS = [[0.7, 0], [-0.7, 0]];
  const CART_PTS = [
    ...CART_LEGS.map(([th]) => [LEG * Math.sin(th), LEG * Math.cos(th)]),
    ...CART_ARMS.map(([u]) => [(UPPER + FORE) * Math.sin(u), -SHOULDER + (UPPER + FORE) * Math.cos(u)]),
  ];
  const CART_IN = 0.3, CART_ROLL = 0.95, CART_OUT = 0.45; // arms up, turn, land
  // Going over, his chin tucks toward his chest: the head turns about the
  // top of his neck. Whatever of it still reaches past his hands lifts him a
  // little off them rather than pushing his head through the letters.
  const cartTuck = (rot) => 0.95 * Math.sqrt(Math.max(0, -Math.cos(rot))) + 0.2 * Math.abs(Math.sin(rot));
  function cartHead(rot, dir = s.dir) {
    const a = cartTuck(rot), L = HEAD_Y - NECK;
    const x = L * Math.sin(a) * dir, y = 1 - NECK - L * Math.cos(a), c = Math.cos(rot), sn = Math.sin(rot);
    return [x * c - y * sn, x * sn + y * c];
  }
  // Point i of the star relative to the hip, at rotation rot
  function cartPt(i, rot, dir = s.dir) {
    const [x, y] = CART_PTS[i], bx = x * dir, c = Math.cos(rot), sn = Math.sin(rot);
    return [bx * c - y * sn, bx * sn + y * c];
  }
  // How far one turn carries him on flat ground
  const CART_D = (() => {
    let x = 0, piv = 0, prev = 0;
    for (let i = 1; i <= 360; i++) {
      const r = (i / 360) * Math.PI * 2;
      x += cartPt(piv, prev, 1)[0] - cartPt(piv, r, 1)[0];
      let low = -Infinity;
      for (let j = 0; j < CART_PTS.length; j++) { const y = cartPt(j, r, 1)[1]; if (y > low) { low = y; piv = j; } }
      prev = r;
    }
    return x;
  })();
  function tryCartwheel() {
    const p = s.plat;
    if (!p) return false;
    const [lo, hi] = bounds(p);
    for (const dir of [s.dir, -s.dir]) {
      const end = s.x + dir * (CART_D + 6);
      if (end < lo + 3 || end > hi - 3) continue;
      if ([0, 0.25, 0.5, 0.75, 1].some((k) => headroom(p, s.x + dir * CART_D * k) < 34)) continue;
      s.dir = dir;
      setMode("cartwheel");
      s.cartPiv = 0; // starts rolling over his front foot
      return true;
    }
    return false;
  }
  function cartwheel(dt) {
    const t = s.modeT, p = s.plat;
    if (t < CART_IN || t >= CART_IN + CART_ROLL) {
      s.rot = 0;
      // Coming out of the star he's higher than standing height: settle
      // down onto his feet rather than drop in one frame
      s.y += (surface(p, s.x) - LEG - s.y) * Math.min(1, dt * 16);
      if (t >= CART_IN + CART_ROLL + CART_OUT) {
        idle("stand", rand(0.5, 1));
        if (chance(0.5)) say(pick(["ta-da!", "nailed it", "hup!"]), 0.8);
      }
      return;
    }
    const k = (t - CART_IN) / CART_ROLL;
    const e = 0.45 * k + 0.55 * (0.5 - 0.5 * Math.cos(Math.PI * k)); // eases in and out
    const r = s.dir * Math.PI * 2 * e;
    s.x += cartPt(s.cartPiv, s.rot)[0] - cartPt(s.cartPiv, r)[0]; // pivot stays put
    s.rot = r;
    let best = Infinity;
    for (let j = 0; j < CART_PTS.length; j++) {
      const [px, py] = cartPt(j, r);
      const y = surface(p, s.x + px, 1) - py;
      if (y < best) { best = y; s.cartPiv = j; }
    }
    const [hx, hy] = cartHead(r);
    s.y = Math.min(best, surface(p, s.x + hx, HEAD_W) - hy - HEAD_R - 0.5);
  }

  // ---- Climbing onto the line above, from just past the end of it ----
  // He grabs the last letter, hangs, pulls up, gets a knee over and stands.
  function clear(x, top, bottom, skip) {
    return !plats.some((q) => !skip.includes(q) && q.r > x - 9 && q.l < x + 9 && q.base > top && q.y < bottom);
  }
  function tryClimb() {
    const cur = s.plat;
    if (!cur) return false;
    const [lo, hi] = bounds(cur), opts = [];
    for (const p of plats) {
      if (p === cur || p.r - p.l < 30) continue;
      for (const e of [1, -1]) {
        const edge = e > 0 ? p.r : p.l, xs = edge + e * LEDGE_GAP;
        if (xs < lo || xs > hi || Math.abs(xs - s.x) > 240) continue;
        const hy = surface(p, edge - e * 3, 2), feet = surface(cur, xs), h = feet - hy;
        if (h < 22 || h > 66 || !roomy(p, edge - e * 12) || !roomy(p, edge - e * 4)) continue; // room to get his head over
        if (!clear(xs, hy - 12, feet - 1, [p, cur])) continue; // nothing else in the way
        let ok = true; // the walk there mustn't drop him through his line
        for (let x = s.x; Math.abs(x - xs) > 10; x += Math.sign(xs - x) * 6) if (!roomy(cur, x)) { ok = false; break; }
        if (ok) opts.push({ p, e, edge, xs, hy });
      }
    }
    if (!opts.length) return false;
    s.cl = pick(opts);
    if (Math.abs(s.cl.xs - s.x) < 3) { startClimb(); return true; }
    walkOn(s.cl.xs > s.x ? 1 : -1, Infinity);
    s.intent = "climb";
    s.ax = s.cl.xs;
    return true;
  }
  // Climbing down is the same climb played backwards: knee over the edge,
  // lower himself until he hangs from the last letter, drop to the line below
  function tryClimbDown() {
    const p = s.plat, e = s.dir;
    if (!p || p.floor || reduce) return false;
    const edge = e > 0 ? p.r : p.l, xs = edge + e * LEDGE_GAP, hy = surface(p, edge - e * 3, 2);
    for (const q of [...plats, floor]) {
      if (q === p || (!q.floor && (xs < q.l + 3 || xs > q.r - 3))) continue;
      const [lo, hi] = bounds(q);
      if (xs < lo || xs > hi) continue;
      const feet = surface(q, xs), h = feet - hy;
      if (h < 22 || h > 66 || !clear(xs, hy - 12, feet - 1, [p, q])) continue;
      s.cl = { p: q, top: p, e, edge, xs, hy, down: true };
      startClimb();
      return true;
    }
    return false;
  }
  const LEDGE_GAP = Math.ceil(HEAD_W) + 4; // where he stands below a ledge: head clear of its letters
  function startClimb() {
    const c = s.cl, { e, edge, hy } = c, p = c.down ? c.top : c.p;
    s.intent = null;
    if (!plats.includes(c.p) && c.p !== floor) { idle("look", 0.8); return; } // the page moved
    s.dir = -e;
    // Going down, the climb starts where he'll land and ends where he stands now
    const x0 = c.down ? c.xs : s.x, y0 = c.down ? surface(c.p, c.xs) - LEG : s.y;
    const endX = c.down ? s.x : edge - e * 12;
    const hang = { x: edge + e * (HANG[0] - 1.5), y: hy - HANG[1] }; // hands on the corner, arms up past his head
    const K = (t, x, y, lean, ph) => ({ t, x, y, lean, ph });
    const tail = (t) => [
      K(t + 0.38, edge + e * 1, hy + 3, 0.4, "pull"), // chest up to the letters, head clear above them
      K(t + 0.68, edge - e * 4, hy - 6, 0.5, "mantle"), // knee up, hips over
      K(t + 1.0, endX, surface(p, endX) - LEG, 0.02, "stand"),
    ];
    c.keys = y0 > hang.y + 1
      // Too high to reach: crouch, jump, hang for a moment
      ? [K(0, x0, y0, 0.02), K(0.14, x0, y0 + 3, 0.15, "crouch"), K(0.36, hang.x, hang.y, HANG_LEAN, "hop"), K(0.64, hang.x, hang.y, HANG_LEAN, "hang"), ...tail(0.64)]
      // Low ledge: reach up and scramble straight over
      : [K(0, x0, y0, 0.02), K(0.22, x0, y0, 0.1, "reach"), ...tail(0.22)];
    c.T = c.keys[c.keys.length - 1].t;
    setMode("climb");
    s.plat = null;
    climb(); // set the first pose now, so the frame drawn next has one
    if (c.down) { if (chance(0.4)) say(pick(["careful...", "easy", "hmm"]), 0.9); }
    else if (chance(0.3)) say(pick(["hup", "nngh"]), 0.7);
  }
  function climb() {
    const c = s.cl, K = c.keys, T = c.down ? Math.max(0, c.T - s.modeT) : s.modeT;
    let i = 1;
    while (i < K.length - 1 && T >= K[i].t) i++;
    const a = K[i - 1], b = K[i], k = clamp((T - a.t) / (b.t - a.t), 0, 1);
    const e = b.ph === "hop" ? 1 - (1 - k) * (1 - k) : k * k * (3 - 2 * k);
    s.x = a.x + (b.x - a.x) * e;
    s.y = a.y + (b.y - a.y) * e;
    if (b.ph === "hang") s.x += Math.sin(k * Math.PI * 2) * 1.5 * c.e; // a little swing
    c.ph = b.ph; c.k = k; c.lean = a.lean + (b.lean - a.lean) * e;
    if (s.modeT >= c.T) {
      s.hk = null;
      if (!plats.includes(c.p) && c.p !== floor) { fallFree(); return; }
      stand(c.p);
      if (c.down) s.dir = c.e; // turns back round
      idle(c.down ? "look" : "dust", c.down ? 0.7 : 0.8);
    }
  }

  // Two-bone reach from (sx, sy) toward (tx, ty), in his facing frame.
  // Returns [first angle, bend] as the pose arrays use them. back: bend
  // the joint backward (elbows) rather than forward (knees).
  function reach(sx, sy, tx, ty, L1, L2, back) {
    let dx = tx - sx, dy = ty - sy, d = Math.hypot(dx, dy);
    const dc = clamp(d, 0.5, L1 + L2 - 0.01);
    dx *= dc / (d || 1); dy *= dc / (d || 1);
    const base = Math.atan2(dx, dy), al = Math.acos(clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1));
    // Of the two ways the joint can bend, take the one toward the back (or front)
    const opts = [base + al, base - al].map((a1) => {
      const jx = L1 * Math.sin(a1), jy = L1 * Math.cos(a1);
      return [a1, Math.atan2(dx - jx, dy - jy), jx];
    });
    const [a1, a2] = (opts[0][2] < opts[1][2]) === back ? opts[0] : opts[1];
    return [a1, a2 - a1];
  }

  // A release counts once, regardless of how many times he hits the ground.
  // Start the escape clock only once he's back on his feet.
  const HARD_THROW = 430;
  let throws = [], startled = false, escape = null, hiding = false;
  function thrown(speed) {
    const now = performance.now();
    throws = throws.filter(t => now - t < 20000);
    throws.push(now);
    startled = true;
    s.bubble = null;
    // A fast flick may finish between two animation frames. Release at the
    // actual pointer position, retaining the angle of the dangling body.
    s.x = ptr.sx + scrollX - HEAD_Y * Math.sin(s.rot);
    s.y = Math.min(floor.y - LEG, ptr.sy + scrollY + HEAD_Y * Math.cos(s.rot));
    s.loose = true;
    const dir = Math.abs(s.vx) > 50 ? Math.sign(s.vx) : s.dir;
    s.w = clamp(s.w * .35 + dir * (5 + speed / 110), -21, 21);
    resetWaist();
  }

  function startEscape() {
    startled = false;
    s.impact = 0;
    s.intent = s.goal = s.lookAt = null;
    const home = throws.length >= 3;
    escape = { home, until: s.t + 6, pause: s.t + .32, dash: s.t + 1.45, jump: 0 };
    s.dir = Math.sign(ptr.sx + scrollX - s.x) || -s.dir;
    idle("look", Infinity);
  }

  // Pick a nearby visible line that buys some space. A cornered runner
  // can vault back over the pointer rather than jitter against an edge.
  function dodge(px, py) {
    let best, score = Math.hypot(s.x - px, s.y - py) + 14;
    for (const p of plats) {
      if (p === s.plat || p.r - p.l < 28 || Math.abs(p.y - s.y) > 105 ||
          p.y < scrollY + 45 || p.y > scrollY + innerHeight - 8) continue;
      for (const dir of [s.dir, -s.dir]) {
        const x = clamp(s.x + dir * 100, p.l + 10, p.r - 10);
        if (Math.abs(x - s.x) > 135 || !roomy(p, x)) continue;
        const y = surface(p, x) - LEG;
        const value = Math.hypot(x - px, y - py) - .22 * Math.abs(y - s.y);
        if (value > score) { best = { x, y, p }; score = value; }
      }
    }
    if (!best) return false;
    escape.jump = s.t + .85;
    const dy = best.y - s.y;
    const T = Math.sqrt(2 * (24 + Math.max(0, -dy)) / G) + Math.sqrt(2 * (24 + Math.max(0, dy)) / G);
    jumpTo(best.x, best.y, T, best.p);
    return true;
  }

  function evade(dt) {
    const e = escape, px = ptr.sx + scrollX, py = ptr.sy + scrollY + HEAD_Y;
    const dx = s.x - px, near = ptr.mouse && Math.hypot(dx, s.y - py) < 125;
    if (s.t < e.pause) return;
    const [lo, hi] = bounds(s.plat);
    const toward = e.home ? boxGeom().cx - s.x : dx;
    const keepRunning = s.run && !near && !e.home;
    const dir = keepRunning ? s.dir : Math.abs(toward) > 8 ? Math.sign(toward) : s.run ? s.dir : -s.dir;
    const room = dir > 0 ? hi - s.x : s.x - lo;
    if (e.home && (room < 6 || Math.abs(toward) < 10 || s.t > e.pause + .55)) {
      hiding = true;
      putBack();
      return;
    }
    if (s.t >= e.until) {
      escape = null;
      afterLanding();
      return;
    }
    if (near) e.dash = Math.max(e.dash, s.t + .65);
    if (!e.home && (s.t >= e.dash || room < 6)) {
      if (room < 6 && (near || s.t < e.dash) && s.t >= e.jump && dodge(px, py)) return;
      if (s.run) idle("look", Infinity);
      s.dir = Math.sign(-dx) || s.dir;
      return;
    }
    if (!s.run || dir !== s.dir) run(dir);
    const distance = gaitSpeed() * dt;
    s.x = clamp(s.x + s.dir * distance, lo, hi);
    s.p += Math.PI * distance / 20;
  }

  // ---- Sprint: a burst of speed, then a skid and a wobble at the end of the line ----
  const RUN = WALK * 3.4;
  function run(dir) {
    walkOn(dir, rand(1.2, 2.5));
    s.run = true;
    s.dashT = 0;
  }
  function startSkid(dist) {
    setMode("skid");
    s.vx = s.dir * RUN;
    s.skidA = (RUN * RUN) / (2 * Math.max(4, dist));
  }
  function skid(dt) {
    const v = Math.abs(s.vx) - s.skidA * dt;
    const [lo, hi] = bounds(s.plat);
    if (v <= 0 || (s.dir > 0 ? s.x >= hi : s.x <= lo)) {
      s.x = clamp(s.x, lo, hi);
      s.vx = 0;
      if (s.plat.floor) { idle("look", rand(0.6, 1)); say(pick(["phew", "close one"]), 0.8); return; } // nothing to fall off
      idle("teeter", rand(1.1, 1.6));
      say(pick(["whoa!", "woah woah", "eep"]), 0.8);
      return;
    }
    // Text too low overhead for his head: stop short of it
    if (!roomy(s.plat, s.x + s.dir * 3)) { s.vx = 0; idle("look", rand(0.6, 1)); say(pick(["phew", "close one"]), 0.8); return; }
    s.vx = s.dir * v;
    s.x += s.vx * dt;
  }
  function endTeeter() {
    if (chance(0.3)) { fallFree(); s.vx = s.dir * 50; s.vy = -120; say("aaa!", 0.7); return; }
    s.dir *= -1;
    walkOn(s.dir, rand(1, 3));
  }

  // ---- Trip over his own feet now and then ----
  function stumble(dt) {
    const k = s.modeT / 0.7;
    s.x = clamp(s.x + s.dir * WALK * 0.7 * (1 - k) * dt, ...bounds(s.plat));
    if (k >= 1) idle("look", 0.6);
  }

  // Jump up to a line of text above him
  function tryJumpUp() {
    const feet = s.y + LEG;
    const opts = plats.filter((p) => p.y < feet - 18 && p.y > feet - 150 && p.r > s.x - 160 && p.l < s.x + 160 && p.r - p.l > 24);
    if (!opts.length) return false;
    const p = pick(opts);
    // Always off to one side, so the jump is an arc rather than straight up
    // (preferably the way he's facing)
    const d = rand(35, 90);
    for (const dir of chance(0.7) ? [s.dir, -s.dir] : [-s.dir, s.dir]) {
      const tx = s.x + dir * d;
      if (tx < p.l + 8 || tx > p.r - 8 || !roomy(p, tx)) continue;
      s.dir = dir;
      const rise = feet - surface(p, tx);
      crouchThen(() => jumpTo(tx, surface(p, tx) - LEG, 0.5 + rise / 900 + d / 1200, p), 0.22);
      return true;
    }
    return false;
  }

  // ---- Grappling hook: for lines too high to jump to ----
  // He whirls a little hook overhead, throws it onto a line well above him,
  // tugs to check it holds, then climbs the rope hand over hand, swinging a
  // bit, and pulls himself up over the letters like any other climb.
  // Climbing, his hands hold on out beside his face, never across it. A hand
  // reaching high takes its arm up behind his face to beside his temple; a
  // hand down at his jaw pulls with the elbow forward, in front.
  // GRIP: the middle of his hands on the rope, from the hip (facing right).
  // On the rope his whole body tips by ROPE_TILT so his weight hangs under
  // his hands: hips just behind the rope, head back away from it, feet
  // clamped on it below.
  // HANG: his hands on the corner of a ledge. His hips hang just out from
  // the corner and he leans back from it, so his face clears the letters.
  const GRIP = [9, -19], HANG = [3.5, -19.5], HANG_LEAN = -0.35;
  const ROPE_TILT = Math.atan2(GRIP[0], -GRIP[1]) * 0.8;
  // How far an arm's root rides up behind his face for a hand that high
  // above his shoulder. The face hides it, so he just looks like he's reaching.
  const armLift = (sy, ty) => clamp(sy - ty - 5, 0, 8) * 0.9;
  function handTo(lean, sx, sy, tx, ty, back, high = true) {
    const l = high ? armLift(sy, ty) : 0;
    return [reach(sx + Math.sin(lean) * l, sy - Math.cos(lean) * l, tx, ty, UPPER, FORE, back), l];
  }
  const HOOK_SPIN = 1.3, HOOK_TUG = 0.6;
  function tryHook() {
    const cur = s.plat;
    if (!cur || reduce) return false;
    const feet = s.y + LEG, opts = [];
    for (const p of plats) {
      if (p === cur || p.r - p.l < 40) continue;
      const rise = feet - p.y;
      if (rise < 150 || rise > 420 || p.y < scrollY + 30) continue; // higher than a jump, and on screen
      for (let i = 0; i < 6; i++) {
        const ax = rand(p.l + 10, p.r - 10);
        if (Math.abs(ax - s.x) > rise * 0.45) continue; // not too far out to the side
        const hy = surface(p, ax, 1.5);
        // Room to come up over the letters there, and to stand on them after
        if (!clear(ax, hy - 12, hy + 2, [p])) continue;
        const d = ax >= s.x ? 1 : -1, endX = ax + d * 12;
        if (endX < p.l + 3 || endX > p.r - 3) continue;
        opts.push({ p, ax, hy, rise });
        break;
      }
    }
    if (!opts.length) return false;
    return startHook(pick(opts));
  }
  function startHook(o) {
    s.dir = o.ax >= s.x ? 1 : Math.abs(o.ax - s.x) < 4 ? s.dir : -1;
    s.hk = { p: o.p, A: { x: o.ax, y: o.hy }, ph: "spin", th: 0, w: 0, R: null, flyT: 0.3 + o.rise / 1300 };
    s.intent = null;
    setMode("hook");
    s.lookAt = { x: o.ax, y: o.hy, until: s.t + HOOK_SPIN + 1 };
    if (chance(0.5)) say(pick(["hmm", "up there", "hold my rope"]), 0.9);
    return true;
  }
  function hooking(dt) {
    const h = s.hk;
    if (!h || (!plats.includes(h.p) && h.p !== floor)) { s.hk = null; s.rot = 0; s.plat ? idle("look", 0.6) : fallFree(); return; }
    const hand = s.hands ? s.hands[0] : [s.x, s.y - 30];
    if (h.ph === "spin") {
      ground(dt);
      h.w = Math.min(17, 7 + 9 * s.modeT);
      h.th += h.w * dt;
      if (s.modeT >= HOOK_SPIN) {
        // Let go at the top of a whirl, out toward the line
        h.ph = "throw"; h.t0 = s.modeT;
        h.R = { x: hand[0] + 11 * Math.sin(h.th), y: hand[1] - 11 * Math.cos(h.th) };
        say(pick(["hyah!", "hup!", "yoink"]), 0.7);
      }
      return;
    }
    if (h.ph === "throw") {
      ground(dt);
      if (s.modeT - h.t0 >= h.flyT) {
        h.ph = "tug"; h.t0 = s.modeT;
        parts.push({ kind: "dirt", x: h.A.x, y: h.A.y, vx: rand(-30, 30), vy: -rand(40, 80), life: 0.3, max: 0.3 });
      }
      return;
    }
    if (h.ph === "tug") {
      ground(dt);
      if (s.modeT - h.t0 >= HOOK_TUG) {
        // Off the ground: the rope takes him and he swings under the hook
        const gx = s.x + s.dir * GRIP[0], gy = s.y + GRIP[1];
        const ax = h.A.x + s.dir * 1.5; // where his hands end up: just past the hook
        h.L = Math.max(4, Math.hypot(gx - ax, gy - h.A.y));
        h.phi = Math.atan2(gx - ax, gy - h.A.y);
        h.pw = 0; h.c = 0; h.L0 = h.L; h.tw = 0;
        h.ph = "rope";
        s.plat = null;
        hookBody();
        if (chance(0.4)) say(pick(["here goes", "hup", "ok ok ok"]), 0.8);
      }
      return;
    }
    // Climbing: hand over hand, quick pulls with a pause between, while the
    // swing dies down (faster the shorter the rope gets)
    h.c += dt * 2 * Math.PI * 2.2;
    h.tw = Math.min(1, h.tw + dt * 4); // tips back under his hands as the rope takes his weight
    h.L = Math.max(1, h.L - (s.goal ? 320 : 210) * Math.max(0, Math.sin(h.c)) * dt); // quicker when he's headed somewhere
    const damp = 0.45 + 10 / h.L; // the swing from jumping on dies away over a few swings
    h.pw += (-(G / h.L) * Math.sin(h.phi) - damp * h.pw) * dt;
    h.phi += h.pw * dt;
    if (h.L < 30) h.phi *= Math.max(0, 1 - dt * 6);
    hookBody();
    if (h.L <= 1.5) toLedge();
  }
  // Put him on the rope: hands at distance L down it, body hanging along it
  function hookBody() {
    const h = s.hk, sn = Math.sin(h.phi), cs = Math.cos(h.phi);
    h.G = { x: h.A.x + s.dir * 1.5 + h.L * sn, y: h.A.y + h.L * cs };
    s.rot = -h.phi - s.dir * ROPE_TILT * h.tw * (1 + 0.12 * Math.sin(h.c)); // sways a little with each pull
    const c = Math.cos(s.rot), si = Math.sin(s.rot), gx = s.dir * GRIP[0], gy = GRIP[1];
    s.x = h.G.x - (gx * c - gy * si);
    s.y = h.G.y - (gx * si + gy * c);
  }
  // At the top of the rope: the rest is the ledge climb, from the hang
  function toLedge() {
    const h = s.hk, e = -s.dir, edge = h.A.x, hy = h.A.y, p = h.p;
    const hang = { x: edge + e * (HANG[0] - 1.5), y: hy - HANG[1] }, endX = edge - e * 12;
    const K = (t, x, y, lean, ph) => ({ t, x, y, lean, ph });
    s.rot = 0;
    s.cl = { p, e, edge, xs: s.x, hy, hook: true, keys: [
      K(0, s.x, s.y, -ROPE_TILT), K(0.15, hang.x, hang.y, HANG_LEAN, "hang"),
      K(0.53, edge + e * 1, hy + 3, 0.4, "pull"),
      K(0.83, edge - e * 4, hy - 6, 0.5, "mantle"),
      K(1.15, endX, surface(p, endX) - LEG, 0.02, "stand"),
    ] };
    s.cl.T = 1.15;
    setMode("climb");
    climb();
    if (chance(0.5)) say(pick(["made it", "nngh", "easy"]), 0.8);
  }
  // Where the hook is now, and which way its shank points (toward the rope)
  function hookAt() {
    const h = s.hk, hand = s.hands ? s.hands[0] : [s.x, s.y - 30];
    if (s.mode === "climb" || h.ph === "tug" || h.ph === "rope") return { x: h.A.x, y: h.A.y, a: Math.PI };
    if (h.ph === "spin") return { x: hand[0] + 11 * Math.sin(h.th), y: hand[1] - 11 * Math.cos(h.th), a: h.th + Math.PI };
    const k = clamp((s.modeT - h.t0) / h.flyT, 0, 1), R = h.R, A = h.A;
    const cx = (R.x + A.x) / 2, cy = Math.min(R.y, A.y) - 50, u = 1 - k;
    const x = u * u * R.x + 2 * u * k * cx + k * k * A.x, y = u * u * R.y + 2 * u * k * cy + k * k * A.y;
    return { x, y, a: Math.atan2(hand[0] - x, -(hand[1] - y)) };
  }
  function drawHook(x, y, a) {
    ctx.save();
    ctx.translate(x - VX, y - VY);
    ctx.rotate(a);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, -6.5); // shank, up toward the rope
    ctx.moveTo(0, 0); ctx.quadraticCurveTo(-4.2, 0.5, -4.4, -3.4); // tines
    ctx.moveTo(0, 0); ctx.quadraticCurveTo(4.2, 0.5, 4.4, -3.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -7.6, 1.1, 0, Math.PI * 2); // eye
    ctx.stroke();
    ctx.restore();
  }
  // Where the rope ties on: the far side of the hook's eye
  const eyeOf = (x, y, a) => [x + 8.7 * Math.sin(a), y - 8.7 * Math.cos(a)];
  function rope(pts) {
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0][0] - VX, pts[0][1] - VY);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] - VX, pts[i][1] - VY);
    ctx.stroke();
    ctx.restore();
  }
  // Behind him: the rope he's climbing and the hook it hangs from
  function drawHookBehind() {
    const h = s.hk;
    if (!h) return;
    const climbing = s.mode === "hook" && h.ph === "rope";
    const hanging = s.mode === "climb" && s.cl && s.cl.hook;
    if (!climbing && !hanging) return;
    const A = h.A, [ex, ey] = eyeOf(A.x, A.y, Math.PI);
    if (climbing) {
      // Taut above his hands; below them it runs on down between his feet
      const G = h.G, sn = Math.sin(h.phi), cs = Math.cos(h.phi), tail = Math.min(44, h.L0 - h.L + 34); // always on down past his feet
      rope([[ex, ey], [G.x, G.y], [G.x + sn * tail * 0.5, G.y + cs * tail * 0.5], [G.x + sn * tail * 0.3 + Math.sin(s.t * 3) * 1.5, G.y + tail]]);
    } else {
      const fade = s.cl.ph === "stand" ? 1 - s.cl.k : 1;
      if (fade <= 0) return;
      ctx.save();
      ctx.globalAlpha = fade;
      rope([[ex, ey], [A.x - s.cl.e * 2 + Math.sin(s.t * 3), A.y + 30]]);
      ctx.restore();
    }
    drawHook(A.x, A.y, Math.PI);
  }
  // In front: whirling it, throwing it, tugging on it
  function drawHookFront() {
    const h = s.hk;
    if (!h || s.mode !== "hook" || h.ph === "rope" || !s.hands) return;
    const k = hookAt(), hand = s.hands[0], [ex, ey] = eyeOf(k.x, k.y, k.a);
    if (h.ph === "spin") rope([hand, [ex, ey]]);
    else if (h.ph === "throw") {
      // The rope pays out behind the hook in a loose curve
      const mx = (hand[0] + ex) / 2, my = (hand[1] + ey) / 2 + 14;
      const pts = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        pts.push([u * u * hand[0] + 2 * u * t * mx + t * t * ex, u * u * hand[1] + 2 * u * t * my + t * t * ey]);
      }
      rope(pts);
    } else rope([s.hands[1], hand, [ex, ey]]);
    drawHook(k.x, k.y, k.a);
  }

  function atEdge() {
    const p = s.plat;
    if (p.floor) { s.dir *= -1; idle("look", rand(0.6, 1.4)); return; }
    if (s.intent === "sit") { sitAtEdge(); return; }
    if (s.intent === "fish") { sitAtEdge(); s.fishing = true; s.timer = rand(8, 14); say("blub", 1.2); return; }
    if (chance(0.3) && tryClimbDown()) return;
    const r = Math.random();
    if (r < 0.35) sitAtEdge();
    else if (r < 0.55) { idle("peek", rand(1, 1.8)); say(pick(["...", "hmm", "high"]), 0.8); }
    else if (r < 0.75) { s.dir *= -1; idle("look", rand(0.6, 1.4)); }
    else crouchThen(() => { fallFree(); s.vx = s.dir * rand(60, 110); s.vy = -rand(260, 380); });
  }

  // Glance at the cursor when it comes close; sometimes wave
  function notice() {
    if (tryGrabCursor()) return true;
    if (ptr.sx == null || s.t - s.lastNotice < 8 || s.t - s.lastMove > 1) return false;
    if (!cursorNear(110)) return false;
    s.lastNotice = s.t;
    s.dir = ptr.sx + scrollX >= s.x ? 1 : -1;
    idle(chance(0.5) ? "wave" : "look", 1.6);
    return true;
  }
  function cursorNear(r) {
    if (ptr.sx == null) return false;
    const dx = ptr.sx + scrollX - s.x, dy = ptr.sy + scrollY - (s.y - HEAD_Y);
    return dx * dx + dy * dy < r * r;
  }

  // ---- Mood ----
  // Energy runs down with running, cartwheels and climbing and comes back
  // sitting. Tired, he walks slower, slouches, yawns and looks
  // for somewhere to sit; full of beans, he runs and dances more.
  function mood(dt) {
    const m = s.mode, rate =
      m === "walk" ? (s.run ? -0.06 : -0.007) :
      m === "cartwheel" || m === "climb" || m === "hook" ? -0.09 :
      m === "sit" ? 0.05 :
      m === "boxed" ? 0.05 :
      m === "idle" ? 0.006 : 0;
    s.energy = clamp(s.energy + rate * dt, 0, 1);
  }

  // ---- Sent somewhere: click a line and he goes there ----
  // The line under the click, and the nearest spot on it with room to stand
  function clickedLine(x, y) {
    let best = null, bd = Infinity;
    for (const p of plats) {
      if (x < p.l - 4 || x > p.r + 4 || y < p.y - 6 || y > p.base + 8) continue;
      const d = Math.abs(y - (p.y + p.base) / 2);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) return null;
    const lo = best.l + 6, hi = best.r - 6, x0 = clamp(x, lo, hi);
    for (let d = 0; d <= hi - lo; d += 3) {
      for (const tx of d ? [x0 - d, x0 + d] : [x0]) if (tx >= lo && tx <= hi && roomy(best, tx)) return { p: best, x: tx };
    }
    return { p: best, x: null };
  }
  // He works out a way there one move at a time: walk along his line, hop
  // up or down to a line in reach, climb up over the end of a line, or throw
  // the hook at one far above. Then he looks again from wherever he is.
  const JUMP_UP = 140, JUMP_SIDE = 200, DROP_SIDE = 260, DROP_MAX = 240;
  // The spot on p with room to stand that's nearest want, within [lo, hi]
  function spotNear(p, want, lo, hi) {
    lo = Math.max(lo, p.l + 8); hi = Math.min(hi, p.r - 8);
    if (lo > hi) return null;
    const x0 = clamp(want, lo, hi);
    for (let d = 0; d <= hi - lo; d += 4) {
      for (const x of d ? [x0 - d, x0 + d] : [x0]) if (x >= lo && x <= hi && roomy(p, x)) return x;
    }
    return null;
  }
  function pursue() {
    const g = s.goal, cur = s.plat;
    if (!plats.includes(g.p) || s.t > g.until || ++g.steps > 14) { s.goal = null; return false; }
    if (s.mode === "sit") { s.x -= s.dir * 4; stand(cur); }
    s.intent = null;
    s.sleep = false;
    if (cur === g.p) {
      if (Math.abs(g.x - s.x) < 4) { s.goal = null; idle("look", rand(2, 3.5)); return true; }
      walkOn(g.x > s.x ? 1 : -1, Infinity);
      s.intent = "go";
      s.ax = g.x;
      return true;
    }
    // Walked over to where he meant to go from: carry on with that
    const nx = g.next;
    g.next = null;
    if (nx && nx.cur === cur && plats.includes(nx.p) && Math.abs(nx.from - s.x) < 8) return doMove(nx);
    const gy = surface(g.p, g.x);
    const cost = (x, y) => Math.abs(y - gy) + 0.5 * Math.abs(x - g.x);
    const now = cost(s.x, s.y + LEG), [lo, hi] = bounds(cur), moves = [];
    const add = (m) => {
      m.score = cost(m.tx, m.ty) + 0.4 * Math.abs(m.from - s.x) + (m.extra || 0);
      if (m.score < now - 8) moves.push(m);
    };
    // Places along his line he could go from
    const froms = [s.x];
    for (let x = lo; x <= hi; x += 24) if (Math.abs(x - s.x) > 12 && roomy(cur, x)) froms.push(x);
    for (const p of plats) {
      if (p === cur || p.r - p.l < 16) continue;
      for (const from of froms) {
        const feet = surface(cur, from), rise = feet - p.y;
        // A hop up, across, or down
        if (rise <= JUMP_UP && -rise <= DROP_MAX) {
          const side = rise > 0 ? JUMP_SIDE : DROP_SIDE, tx = spotNear(p, g.x, from - side, from + side);
          if (tx != null && !(rise > 18 && Math.abs(tx - from) < 25)) add({ kind: "jump", p, from, tx, ty: surface(p, tx) });
        }
        // The hook, for a line well above
        if (rise >= 150 && rise <= 420) {
          const k = rise * 0.45, want = clamp(g.x, from - k, from + k);
          for (let i = 0; i < 6; i++) {
            const ax = clamp(want + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 14, p.l + 10, p.r - 10);
            if (Math.abs(ax - from) > k) continue;
            const hy = surface(p, ax, 1.5), d = ax >= from ? 1 : -1, endX = ax + d * 12;
            if (endX < p.l + 3 || endX > p.r - 3 || !clear(ax, hy - 12, hy + 2, [p])) continue;
            add({ kind: "hook", p, from, ax, hy, rise, tx: endX, ty: surface(p, endX), extra: rise * 0.5 }); // slow, so only worth it for a big climb
            break;
          }
        }
      }
      // Climbing up over the end of a line just above
      for (const e of [1, -1]) {
        const edge = e > 0 ? p.r : p.l, xs = edge + e * LEDGE_GAP;
        if (xs < lo || xs > hi) continue;
        const hy = surface(p, edge - e * 3, 2), h = surface(cur, xs) - hy;
        if (h < 22 || h > 66 || !roomy(p, edge - e * 12) || !roomy(p, edge - e * 4) || !clear(xs, hy - 12, surface(cur, xs) - 1, [p, cur])) continue;
        const tx = edge - e * 12;
        add({ kind: "climb", p, from: xs, e, edge, hy, tx, ty: surface(p, tx), extra: -6 });
      }
    }
    if (!moves.length) { s.goal = null; return false; } // no way there: forget it
    moves.sort((a, b) => a.score - b.score);
    const m = pick(moves.filter((o) => o.score < moves[0].score + 45)); // not always the same way
    m.cur = cur;
    return doMove(m);
  }
  function doMove(m) {
    if (m.kind === "climb") {
      s.cl = { p: m.p, e: m.e, edge: m.edge, xs: m.from, hy: m.hy };
      if (Math.abs(m.from - s.x) < 3) startClimb();
      else { walkOn(m.from > s.x ? 1 : -1, Infinity); s.intent = "climb"; s.ax = m.from; }
      return true;
    }
    // Walk to where he'll go from first
    if (Math.abs(m.from - s.x) > 6) {
      walkOn(m.from > s.x ? 1 : -1, Infinity);
      s.intent = "go";
      s.ax = m.from;
      s.goal.next = m;
      return true;
    }
    if (m.kind === "hook") return startHook({ p: m.p, ax: m.ax, hy: m.hy, rise: m.rise });
    const ty = m.ty - LEG, T = clamp(0.42 + Math.hypot(m.tx - s.x, ty - s.y) / 1500, 0.45, 1.2);
    s.dir = m.tx >= s.x ? 1 : -1;
    crouchThen(() => jumpTo(m.tx, ty, T, m.p, "via"), 0.2);
    return true;
  }

  // ---- Reacting to you ----
  // Scrolling hard shakes his world; clicking near him startles him; a link
  // you're hovering nearby gets pointed at; resting the cursor on him is a pet.
  const calmNow = () => s.plat && !busy && !s.intent && !s.rot &&
    ((s.mode === "idle" && ["stand", "look", "tap", "stretch", "scratch", "read", "yawn"].includes(s.kind)) || (s.mode === "walk" && !s.run));
  let scrollV = 0, lastScrollY = scrollY, lastScrollT = performance.now(), clickAt = null;
  function hearts(n) {
    for (let i = 0; i < n; i++) parts.push({ kind: "heart", x: s.x + rand(-6, 6), y: s.y - HEAD_Y - 10, vx: rand(-12, 12), vy: -rand(30, 45), life: 1.1, max: 1.1 });
  }
  function react() {
    if (reduce || !s.plat) return false;
    // You clicked a line: head there (once he's standing somewhere)
    if (s.goal && !busy && !s.goingHome) {
      const m = s.mode;
      if ((m === "idle" && s.modeT > 0.15) || m === "sit" || (m === "walk" && s.intent !== "go" && s.intent !== "climb")) {
        clickAt = null;
        if (pursue()) return true;
      }
    }
    // Petted while sitting (or even asleep): he stays put and enjoys it
    if (s.mode === "sit" && s.hoverT > 0.8 && s.t - s.lastPet > 6) {
      s.lastPet = s.t;
      hearts(s.sleep ? 1 : 2);
      if (!s.sleep) say(pick(["hehe", "\u2665"]), 1.1);
      return false;
    }
    if (s.mode === "sit" && s.sleep) return false;
    // Scroll: decays quickly so only a real fling counts
    scrollV *= 0.85;
    if (Math.abs(scrollV) > 2600 && s.t - s.braceAt > 8 && (calmNow() || s.mode === "sit")) {
      s.braceAt = s.t;
      if (s.mode === "sit") { say(pick(["whoa", "hey!"]), 0.8); return false; }
      idle("brace", 1.1);
      say(pick(["whoa!", "earthquake!", "easy!!", "slow down"]), 1);
      return true;
    }
    // Click somewhere near him: look at it, and jump if it was right next to him
    if (clickAt) {
      const c = clickAt; clickAt = null;
      const d = Math.hypot(c.x - s.x, c.y - (s.y - 10));
      if (d < 320 && s.mode !== "sit") s.lookAt = { x: c.x, y: c.y, until: s.t + 1.4 };
      if (d < 55 && calmNow() && s.t - s.lastStartle > 5 && roomy(s.plat, s.x)) {
        s.lastStartle = s.t;
        s.dir = c.x >= s.x ? 1 : -1;
        say("!", 0.6);
        crouchThen(() => jumpTo(s.x - s.dir * 6, s.y, 0.32, s.plat), 0.07);
        return true;
      }
    }
    // Resting the cursor on him
    if (s.hoverT > 0.8 && s.t - s.lastPet > 10 && (calmNow() || (s.mode === "idle" && s.kind === "wave"))) {
      s.lastPet = s.t;
      idle("pet", 2.2);
      say(pick(["hehe", "\u2665", "that tickles"]), 1.2);
      hearts(2);
      return true;
    }
    // A link you're hovering, not far off: point at it
    const a = ptr.link;
    if (a && calmNow() && s.t - s.lastPoint > 18 && s.t - s.lastMove < 0.5) {
      const r = a.getBoundingClientRect(), lx = r.left + r.width / 2 + scrollX, ly = r.top + r.height / 2 + scrollY;
      const dx = lx - s.x, dy = ly - (s.y - SHOULDER);
      if (Math.abs(dx) > 30 && Math.abs(dx) < 260 && Math.abs(dy) < 140) {
        s.lastPoint = s.t;
        if (!chance(0.55)) return false;
        s.dir = dx > 0 ? 1 : -1;
        s.pointAt = { x: lx, y: ly };
        s.lookAt = { x: lx, y: ly, until: s.t + 1.8 };
        idle("point", 1.8);
        if (chance(0.6)) say(pick(["ooh", "click it!", "that one", "go on"]), 1.1);
        return true;
      }
    }
    return false;
  }

  // Now and then he watches the cursor for a few seconds, head cocked a
  // little toward it (or toward whatever he's been told to look at)
  const CALM = ["stand", "look", "tap", "wave", "shell", "present", "point", "pet", "yawn"];
  function gaze(dt) {
    let target = 0;
    const calm = (s.mode === "idle" && CALM.includes(s.kind)) || s.mode === "walk" || (s.mode === "sit" && !s.sleep);
    if (s.lookAt && s.t > s.lookAt.until) s.lookAt = null;
    let tx = null, ty;
    if (s.lookAt) { tx = s.lookAt.x; ty = s.lookAt.y; }
    else if (calm && !reduce && ptr.sx != null && s.t - s.lastMove < 4) {
      const px = ptr.sx + scrollX, py = ptr.sy + scrollY;
      if (Math.hypot(px - s.x, py - (s.y - HEAD_Y)) < 260) {
        if (s.t > s.watchUntil && s.t > s.watchNext && chance(dt * 0.5)) {
          s.watchUntil = s.t + rand(2, 5);
          s.watchNext = s.watchUntil + rand(3, 9);
        }
        if (s.t < s.watchUntil) { tx = px; ty = py; }
      }
    }
    if (calm && tx != null) {
      const dx = (tx - s.x) * s.dir, dy = ty - (s.y - HEAD_Y), d = Math.hypot(dx, dy);
      // Toward it sideways, and a touch more when it's up high
      if (d > 4) target = clamp((dx / d) * (0.2 + 0.1 * Math.max(0, -dy / d)), -0.26, 0.26);
    }
    if (escape && calm) {
      const behind = (ptr.sx + scrollX - s.x) * s.dir < 0;
      target = !s.run ? .26 : behind && s.modeT % 1.05 < .38 ? -.46 : .06;
    }
    s.gaze += (target - s.gaze) * Math.min(1, dt * 7);
    if (Math.abs(s.gaze) < 0.004 && !target) s.gaze = 0;
  }

  // ---- Remarks about the page ----
  // Now and then, standing on a phrase, he says something about it (and
  // sometimes acts it out). Each remark comes at most once a visit, only by
  // chance when he's there, and never soon after another one.
  const REMARKS = [
    { id: "name", find: ["Matthew Chu"], say: "that's me!", act: "wave" },
    { id: "longyan", find: ["Longyan"], say: "is that thing watching me?", act: "eye" },
    { id: "moonshot", find: ["Moonshot"], say: "to the moon", act: "moon" },
    { id: "aws", find: ["AWS EC2"], say: "cloudy up here" },
    { id: "parametrix", find: ["Parametrix"], act: "hat" },
    { id: "tax", find: ["Tax Accounting"], say: "can you do my taxes" },
    { id: "anthropeum", find: ["Anthropeum"], say: "I'd guess\u2026 Mesopotamia?" },
    { id: "press", find: ["New York Times", "NPR", "Scientific American", "Smithsonian Magazine"], say: "we're famous!", act: "wave" },
    { id: "bedroom", find: ["my bedroom"], say: "rent free HQ" },
    { id: "tiktok", find: ["TikTok"], say: "60M views \u{1F440}", act: "dance" },
    { id: "coins", find: ["proto-currencies"], say: "this used to buy a goat", act: "shell" },
    { id: "fish", find: ["Walstad fish tanks"], act: "fish" },
    { id: "bus", find: ["MiniBusBoard"], say: "is that my bus?" },
    { id: "magic", find: ["Magic the gathering"], say: "I tap two lands\u2026" },
    { id: "swan", find: ["The Black Swan"], say: "didn't see that coming", act: "read" },
    { id: "books", books: true, act: "read" },
  ];
  const said = new Map(); // remark id -> when he said it (he may say it again after a while)
  // Where each phrase is on the page (rects in page coordinates)
  function findRemarks(sx, sy) {
    const nodes = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode()); ) if (n.data.trim()) nodes.push(n);
    const range = document.createRange();
    const rectsOf = () => [...range.getClientRects()].filter((r) => r.width > 1).map((r) => ({ l: r.left + sx, r: r.right + sx, top: r.top + sy, b: r.bottom + sy }));
    for (const rm of REMARKS) {
      rm.rects = [];
      if (rm.books) {
        for (const li of document.querySelectorAll(".books[open] li")) {
          if (!li.firstChild) continue;
          range.selectNodeContents(li.firstChild);
          rm.rects.push(...rectsOf());
        }
        continue;
      }
      for (const n of nodes) for (const w of rm.find) {
        for (let i = n.data.indexOf(w); i >= 0; i = n.data.indexOf(w, i + w.length)) {
          range.setStart(n, i);
          range.setEnd(n, i + w.length);
          rm.rects.push(...rectsOf());
        }
      }
    }
  }
  // Called while he walks or stands about. Rolls the dice once each time he
  // steps onto a phrase.
  function remark() {
    if (reduce || !s.plat || s.plat.floor || busy) { s.zone = null; return false; }
    const feet = s.y + LEG;
    // Standing on it, on a line a little above it, or just below it with it
    // at head height (he can only stand where there's room over his head)
    const on = (q) => s.x > q.l - 3 && s.x < q.r + 3 && feet > q.top - 48 && feet < q.b + 55;
    const rm = REMARKS.find((r) => !(said.has(r.id) && s.t - said.get(r.id) < 90) && r.rects && r.rects.some(on));
    const id = rm ? rm.id : null;
    if (id === s.zone) return false;
    s.zone = id;
    if (!rm || s.t < s.nextRemark || !chance(0.65)) return false;
    said.set(rm.id, s.t);
    s.nextRemark = s.t + rand(8, 16);
    doRemark(rm);
    return true;
  }
  function doRemark(rm) {
    const text = rm.say, dur = text ? Math.max(1.4, 0.7 + text.length * 0.055) : 1.2;
    s.intent = null;
    switch (rm.act) {
      case "wave": idle("wave", dur); break;
      case "dance": idle("dance", Math.max(2.5, dur)); break;
      case "present": idle("present", Math.max(2, dur)); break;
      case "shell": idle("shell", Math.max(2.4, dur)); break;
      case "read": idle("read", rand(3, 4.5)); break;
      case "eye": {
        const r = nowEl.querySelector(".eye").getBoundingClientRect();
        const ex = r.left + r.width / 2 + scrollX, ey = r.top + r.height / 2 + scrollY;
        s.dir = ex >= s.x ? 1 : -1;
        s.lookAt = { x: ex, y: ey, until: s.t + dur + 0.6 };
        idle("look", dur + 0.6);
        break;
      }
      case "moon": {
        // As high as he can go without landing on the line above
        const room = headroom(s.plat, s.x), H = clamp(room - 8, 18, 60), T = Math.sqrt((8 * H) / G);
        say(text, 1.3);
        crouchThen(() => jumpTo(s.x + s.dir * 4, s.y, T, s.plat), 0.24);
        return;
      }
      case "hat":
        // A little yellow hard hat for a while
        s.hatT = s.t;
        s.hatEnd = s.t + rand(10, 16);
        idle("look", 1.2);
        break;
      case "detect": idle("detect", 4.6); break;
      case "fish": {
        // Off to the nearer end of the line to fish off it
        const [lo, hi] = bounds(s.plat);
        walkOn(hi - s.x < s.x - lo ? 1 : -1, Infinity);
        s.intent = "fish";
        break;
      }
      default: idle("look", dur);
    }
    if (text) say(text, dur);
  }
  // Metal detecting: beeps getting louder, then he digs up a coin
  function detecting(dt) {
    const k = s.modeT;
    const beat = (at, text, d) => { if (k >= at && k - dt < at) say(text, d); };
    beat(0.3, "beep\u2026", 0.7);
    beat(1.4, "beep\u2026", 0.7);
    beat(2.5, "BEEP!", 0.8);
    if (k >= 3.2 && !s.dug) {
      s.dug = true;
      const x = s.x + s.dir * 14, y = s.y + LEG - 1;
      for (let i = 0; i < 6; i++) parts.push({ kind: "dirt", x, y, vx: rand(-60, 60), vy: -rand(80, 180), life: 0.5, max: 0.5 });
      parts.push({ kind: "coin", x, y: y - 2, vx: -s.dir * 25, vy: -260, life: 0.9, max: 0.9 });
      say("ooh", 0.9);
    }
    if (k < 0.1) s.dug = false;
  }

  // ---- Swinging from the cursor ----
  // He hangs by one hand, so the body slants under it. HAND is that hand in
  // his own coordinates (hip at the origin, facing right).
  const HANG_ARM = reach(0, -SHOULDER, -(HEAD_R * 0.75 + 1), -SHOULDER - (UPPER + FORE) * 0.82, UPPER, FORE, true); // hand up beside his head
  const HAND = (() => {
    const [u, f] = HANG_ARM;
    const ex = UPPER * Math.sin(u), ey = -SHOULDER + UPPER * Math.cos(u);
    return [ex + FORE * Math.sin(u + f), ey + FORE * Math.cos(u + f)];
  })();
  const HANG_L = Math.hypot(...HAND);
  const hangRest = () => Math.atan((s.dir * HAND[0]) / HAND[1]); // tilt that puts the hip under the hand
  // The hand's offset from the hip in page space at tilt rot
  function handOffset(rot = s.rot) {
    const vx = s.dir * HAND[0], vy = HAND[1], c = Math.cos(rot), sn = Math.sin(rot);
    return [vx * c - vy * sn, vx * sn + vy * c];
  }

  // Cursor hovering just above his head: sometimes jump up and grab it
  function tryGrabCursor() {
    if (reduce || !ptr.mouse || ptr.sx == null || !s.plat) return false;
    if (s.t - s.lastGrab < 4 || s.t - s.lastMove > 2) return false;
    const cx = ptr.sx + scrollX, cy = ptr.sy + scrollY;
    const dx = cx - s.x, up = s.y - SHOULDER - cy;
    if (Math.abs(dx) > 45 || up < 12 || up > 85) return false;
    s.lastGrab = s.t;
    if (!chance(0.4)) return false;
    s.lastGrab = s.t + 6; // longer rest after a real try
    if (s.mode === "sit") stand(s.plat);
    s.dir = dx >= 0 ? 1 : -1;
    s.sleep = false;
    say("!", 0.4);
    crouchThen(() => {
      const [hx, hy] = handOffset(0);
      jumpTo(cx - hx, cy - hy, 0.3, "cursor");
    }, 0.2);
    return true;
  }

  function startHang() {
    const v = s.vx;
    setMode("hang");
    s.target = null;
    s.plat = null;
    s.rot = hangRest();
    s.w = clamp(-v / HANG_L, -5, 5) || s.dir * 2.5;
    s.vx = s.vy = 0;
    s.hangT = rand(1.8, 3.4);
    s.px = ptr.sx + scrollX;
    s.py = ptr.sy + scrollY;
    s.pvx = s.pvy = 0;
    say(pick(["gotcha!", "hehe", "mine!"]), 0.8);
  }

  function hang(dt) {
    s.hangT -= dt;
    const px = ptr.sx + scrollX, py = ptr.sy + scrollY;
    // The cursor's motion swings him: when it speeds up, he lags behind
    const pvx = (px - s.px) / dt, pvy = (py - s.py) / dt;
    const ax = clamp((pvx - s.pvx) / dt, -30000, 30000);
    s.px = px; s.py = py; s.pvx = pvx; s.pvy = pvy;
    const phi = s.rot - hangRest();
    let acc = -70 * Math.sin(phi) + (ax / HANG_L) * 0.35 * Math.cos(phi) - s.w * 0.7;
    if (Math.abs(phi) < 0.8) acc += Math.sign(s.w) * 4; // pumps his legs to keep swinging
    s.w += acc * dt;
    s.rot += s.w * dt;
    const [hx, hy] = handOffset();
    s.x = px - hx;
    s.y = py - hy;
    if (Math.hypot(pvx, pvy) > 2600) { letGo(pick(["whoa!", "AAA!"])); return; }
    // Let go at the bottom of a swing, when he's moving fastest
    if (s.hangT <= 0 && ((Math.abs(phi) < 0.2 && Math.abs(s.w) > 1.5) || s.hangT < -1.5)) letGo("wheee!");
  }

  function letGo(text) {
    const [hx, hy] = handOffset();
    // Hip velocity: the cursor's plus the swing's
    const vx = s.pvx + s.w * hy, vy = s.pvy - s.w * hx;
    fallFree();
    s.vx = clamp(vx, -900, 900);
    s.vx += (Math.sign(s.vx) || s.dir) * rand(50, 110);
    s.vy = clamp(vy, -900, 900) - rand(380, 480);
    s.spin = Math.PI * 2;
    s.spinDir = Math.sign(s.vx) || s.dir;
    s.dir = s.spinDir;
    say(text, 0.9);
  }
  addEventListener("blur", () => { if (s.mode === "hang") letGo("whoa!"); });
  document.addEventListener("mouseleave", () => { ptr.mouse = false; if (s.mode === "hang") letGo("whoa!"); });

  // ---- Box ----
  function letOut() {
    measure();
    const home = homePlat();
    if (!home) return;
    busy = true;
    openLid();
    const g = boxGeom();
    Object.assign(s, { x: g.cx, y: g.top + 22, vx: 0, vy: 0, rot: 0, w: 0, dir: 1, sleep: false, bubble: null, impact: 0, plat: null });
    parts = [];
    const tx = clamp(homeLink.getBoundingClientRect().left + scrollX + 12, home.l + 6, home.r - 30);
    if (reduce) { s.x = tx; stand(home); sitAtEdge(); if (seeCode) seeCode.hidden = false; return; }
    spring.L = 0;
    spring.v = 0;
    spring.target = 0;
    spring.hold = 0;
    s.launch = { tx, home };
    setMode("spring");
    s.timer = 0.34; // let the lid swing open first
  }

  // Going home: jump onto the rim of the open box, wave, hop and drop in
  function putBack() {
    escape = null;
    startled = s.loose = false;
    s.bubble = null;
    if (reduce) { enterBox(); return; }
    busy = true;
    openLid();
    const g = boxGeom();
    s.sleep = false;
    s.intent = null;
    s.spin = 0;
    s.goingHome = true;
    if (!hiding && offscreen()) { teleportHome(); return; }
    s.dir = g.cx >= s.x ? 1 : -1;
    const go = () => {
      // Aim for an arc that peaks a little above the rim (or above where he
      // is, if that's higher), and comes down onto it
      const g = boxGeom(), ty = g.top - LEG;
      s.rot = Math.atan2(Math.sin(s.rot), Math.cos(s.rot));
      // Beyond a normal leap the arc would look like a slingshot.
      if (Math.hypot((g.cx - s.x) / 210, (ty - s.y) / 155) > 1) {
        launchJet(g.cx - s.x, ty - s.y);
        return;
      }
      const apex = Math.max(24, Math.min(s.y, ty) - clamp(Math.abs(g.cx - s.x) * 0.15, 18, 40));
      const T = (Math.sqrt(2 * G * Math.max(0, s.y - apex)) + Math.sqrt(2 * G * Math.max(0, ty - apex))) / G;
      jumpTo(g.cx, ty, Math.max(0.35, T), "rim");
    };
    if (s.mode === "air" || s.mode === "hang" || !s.plat) go();
    else {
      if (s.mode === "sit") stand(s.plat);
      if (!hiding) say("!", 0.4);
      crouchThen(go, hiding ? .11 : .2);
    }
  }

  // Pop out the pack, lift before banking, then brake just over the lid.
  function launchJet(dx, dy) {
    setMode("jet");
    s.plat = s.target = null;
    s.vx = s.vy = s.w = 0;
    s.jet = {
      x: s.x, y: s.y, rot: s.rot, bank: clamp(Math.abs(dx) / 280, .22, .82),
      duration: clamp(.48 + Math.hypot(dx, dy) / 800, .75, 1.85),
      open: 0, power: 0, puff: 0,
    };
  }

  function flyJet(dt) {
    const j = s.jet, g = boxGeom(), t = s.modeT;
    const k = clamp((t - .15) / j.duration, 0, 1);
    j.open = smooth(clamp(t / .12, 0, 1)) * smooth(clamp((1 - k) / .12, 0, 1));
    j.power = smooth(clamp((t - .08) / .12, 0, 1)) * smooth(clamp((.94 - k) / .15, 0, 1));
    const climb = smooth(clamp(k / .84, 0, 1));
    const glide = smooth(clamp((k - .09) / .8, 0, 1));
    const brake = Math.sin(Math.PI * clamp((k - .62) / .32, 0, 1));
    const bank = Math.sin(Math.PI * clamp(k / .72, 0, 1)) * j.bank;
    s.rot = j.rot * (1 - smooth(clamp(t / .22, 0, 1))) + s.dir * (bank - .28 * brake);
    s.x = j.x + (g.cx - j.x) * glide;
    const rim = g.top - LEG, hover = Math.max(31, rim - 9);
    s.y = j.y + (hover - j.y) * climb + (rim - hover) * smooth(clamp((k - .84) / .16, 0, 1));
    if (j.power > .35 && (j.puff -= dt) <= 0) {
      j.puff = .048;
      const sn = Math.sin(s.rot), cs = Math.cos(s.rot);
      parts.push({ kind: "smoke", x: s.x - 6 * s.dir * cs - 13 * sn, y: s.y - 6 * s.dir * sn + 13 * cs,
        vx: -45 * sn + rand(-9, 9), vy: 45 * cs, life: .26, max: .26 });
    }
    if (k >= 1) reachRim();
  }

  function reachRim() {
    s.vx = s.vy = s.w = s.rot = 0;
    s.target = null;
    if (hiding) { s.target = "box"; setMode("air"); return; }
    setMode("perch");
    s.timer = .55;
    say(pick(["bye!", "night!", "later!"]), .7);
  }

  function drawJet() {
    const j = s.jet;
    if (j.open <= 0) return;
    ctx.save();
    ctx.translate(-1, -5);
    ctx.scale(j.open, j.open);
    ctx.lineWidth = 1;
    // A little red tank with a pale band and a flared nozzle.
    ctx.fillStyle = "#e3342a";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-8, -6, 6, 12, 2);
    else ctx.rect(-8, -6, 6, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = paper;
    ctx.fillRect(-7.5, -2, 5, 2);
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(-7, 6); ctx.lineTo(-3, 6); ctx.lineTo(-2, 9); ctx.lineTo(-8, 9);
    ctx.fill();
    if (j.power > 0) {
      const plume = (12 + 2 * Math.sin(s.t * 63) + Math.sin(s.t * 37)) * j.power;
      for (const [width, length, color] of [[2.6, plume, "#f65a18"], [1.5, plume * .62, "#ffda52"]]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(-5 - width, 9);
        ctx.lineTo(-5 + Math.sin(s.t * 48), 9 + length);
        ctx.lineTo(-5 + width, 9);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Out of sight when called home: blink onto the rim of the box instead
  function offscreen() {
    const top = s.y - HEAD_Y - HEAD_R - scrollY, bottom = s.y + LEG - scrollY, x = s.x - scrollX;
    return bottom < 0 || top > innerHeight || x < -10 || x > innerWidth + 10;
  }
  const TELE = 0.3; // seconds to materialize
  function teleportHome() {
    const g = boxGeom();
    setMode("tele");
    Object.assign(s, { x: g.cx, y: g.top - LEG, vx: 0, vy: 0, w: 0, rot: 0, dir: 1, spin: 0, plat: null, target: null, intent: null, follow: false, bubble: null });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rand(-0.2, 0.2), v = rand(70, 140);
      parts.push({ kind: "spark", x: g.cx + Math.cos(a) * 3, y: g.top - 11 + Math.sin(a) * 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8, life: 0.55, max: 0.55 });
    }
  }

  function perch(dt) {
    const g = boxGeom(), k = Math.min(1, dt * 30);
    s.x += (g.cx - s.x) * k;
    s.y += (g.top - LEG - s.y) * k;
    if ((s.timer -= dt) > 0) return;
    setMode("air"); // little hop, then straight down
    s.vx = 0;
    s.vy = -230;
    s.target = "box";
  }

  function enterBox() {
    s.goingHome = false;
    setMode("boxed");
    s.plat = null;
    s.target = null;
    s.spin = 0;
    throws = [];
    busy = hiding;
    setTimeout(() => {
      closeLid();
      if (hiding) {
        hiding = false;
        box.classList.add("sulking");
        box.setAttribute("aria-disabled", "true");
        setTimeout(() => {
          box.classList.remove("sulking");
          box.removeAttribute("aria-disabled");
          busy = false;
        }, 2800);
      }
      if (reduce) return;
      box.classList.remove("thump");
      void box.offsetWidth; // restart the animation
      box.classList.add("thump");
    }, 90);
  }

  // Spin once, then wiggle three times unless the visitor already clicked.
  if (!reduce) {
    let hintTimer;
    const scheduleHint = () => {
      hintTimer = setTimeout(() => {
        if (s.mode === "boxed" && !busy) box.classList.add("hint");
      }, 1000);
    };
    if (document.readyState === "complete") scheduleHint();
    else window.addEventListener("load", scheduleHint, { once: true });
    box.addEventListener("click", () => {
      window.removeEventListener("load", scheduleHint);
      clearTimeout(hintTimer);
    }, { once: true });
    box.addEventListener("animationend", ({ animationName }) => {
      if (animationName === "hint" || animationName === "thump") box.classList.remove(animationName);
    });
  }

  const seeCode = document.querySelector(".seecode");
  box.addEventListener("click", () => {
    box.classList.remove("hint");
    wake();
    if (busy || s.mode === "loaded") return;
    if (s.mode === "boxed") letOut();
    else if (s.mode !== "held") putBack();
  });

  // ---- Mortar: bottom right of the page. If he ends up down there it aims
  // at the toy box and fires him back into it. It free-falls with the floor.
  const REST_TILT = -0.7; // leaning up and left, toward the page
  const mortar = { recoil: 0, tilt: REST_TILT, y: null, vy: 0 };
  let toggledAt = -Infinity;
  document.addEventListener("toggle", () => { toggledAt = performance.now(); }, true);
  function mortarGeom(a = mortar.tilt) {
    const x = root.clientWidth + scrollX - 44, y = mortar.y ?? floor.y;
    if (s.mode === "loaded" && s.modeT < 0.3) a += Math.sin(s.t * 60) * 0.04; // rattle as he drops in
    const len = 18 - mortar.recoil, bx = x, by = y - 5;
    return { x, y, a, bx, by, len, mx: bx + Math.sin(a) * len, my: by - Math.cos(a) * len };
  }
  function stepMortar(dt) {
    mortar.recoil = Math.max(0, mortar.recoil - dt * 18);
    if (s.mode !== "loaded" && s.mortarT <= 0) {
      mortar.tilt += (REST_TILT - mortar.tilt) * Math.min(1, dt * 0.8);
      if (Math.abs(mortar.tilt - REST_TILT) < 0.002) mortar.tilt = REST_TILT;
    }
    if (mortar.y == null || mortar.y > floor.y) { mortar.y = floor.y; mortar.vy = 0; return; }
    // It only falls when Latest reads opens; other layout shifts (fonts
    // loading, resizing) just put it on the new floor.
    if (mortar.y < floor.y && mortar.vy === 0 && performance.now() - toggledAt > 1500) { mortar.y = floor.y; mortar.vy = 0; return; }
    if (mortar.y < floor.y) {
      mortar.vy += G * dt;
      mortar.y = Math.min(floor.y, mortar.y + mortar.vy * dt);
      if (mortar.y >= floor.y) mortar.vy = 0;
    }
  }
  function toMortar() {
    const m = mortarGeom();
    s.ax = s.x < m.x ? m.x - 16 : m.x + 16;
    s.intent = "mortar";
    walkOn(s.ax >= s.x ? 1 : -1, Infinity);
    s.intent = "mortar";
  }
  function climbIn() {
    s.intent = null;
    const m = mortarGeom();
    s.dir = m.mx >= s.x ? 1 : -1;
    crouchThen(() => jumpTo(m.mx, m.my + 20, 0.42, "mortar"), 0.18);
  }

  // Where to land and the launch it takes, from the muzzle at tilt a
  // The shot goes back into the toy box: up past the top of the page and
  // straight down into the opening.
  function solve(a) {
    const m = mortarGeom(a), g = boxGeom();
    const x0 = m.mx, y0 = m.my + 10;
    const tx = g.cx, ty = g.top - 6; // hips just over the opening
    const peak = ty - 120; // a little above the top of the page
    const T = Math.sqrt((2 * Math.max(0, y0 - peak)) / G) + Math.sqrt((2 * (ty - peak)) / G);
    const vx = (tx - x0) / T, vy = (ty - y0) / T - 0.5 * G * T;
    return { x0, y0, tx, ty, T, angle: clamp(Math.atan2(vx, -vy), -1.2, 1.2) };
  }

  // Inside the mortar: settle, swing the barrel round to the right angle, fire
  function loaded(dt) {
    if (s.modeT < 0.35) return;
    let sol = solve(mortar.tilt);
    if (!sol) { fire(null); return; }
    sol = solve(sol.angle); // the muzzle moves as it turns; refine once
    // Ratchet round in small clicks
    const d = sol.angle - mortar.tilt;
    if (Math.abs(d) > 0.004) {
      s.aimedT = 0;
      if ((s.clickT += dt) >= 0.07) { s.clickT = 0; mortar.tilt += Math.sign(d) * Math.min(Math.abs(d), 0.06); }
      return;
    }
    if ((s.aimedT += dt) > 0.3) fire(solve(mortar.tilt));
  }

  function fire(sol) {
    const m = mortarGeom();
    mortar.recoil = 6;
    for (let i = 0; i < 3; i++) {
      parts.push({ kind: "smoke", x: m.mx, y: m.my - 2, vx: rand(-30, 30) + Math.sin(m.a) * 60, vy: -rand(40, 90), life: 0.6, max: 0.6 });
    }
    s.x = m.mx;
    s.y = m.my + 10;
    s.mortarT = 0.4;
    if (!sol) { fallFree(); s.vy = -1400; return; }
    jumpTo(sol.tx, sol.ty, sol.T, "basket");
    busy = true;
    s.goingHome = true;
    say("wheee!", 1.2);
    if (reduce) scrollTo(scrollX, Math.max(0, sol.ty - HEAD_Y - innerHeight * 0.4));
    else s.follow = true;
  }

  // After a mortar shot, scroll up with him until he's home (any scroll,
  // key or touch from the visitor hands control back)
  function followCam(dt) {
    const want = Math.max(0, s.y - HEAD_Y - innerHeight * 0.4);
    if (want >= scrollY - 0.5) { if (s.mode !== "air") s.follow = false; return; }
    scrollTo(scrollX, scrollY + (want - scrollY) * Math.min(1, dt * 10));
  }
  for (const ev of ["wheel", "touchstart", "keydown"]) addEventListener(ev, () => { s.follow = false; }, { passive: true });

  function drawMortar() {
    const m = mortarGeom();
    if (m.y - VY > CH + 30 || m.y - VY < -30) return;
    const ca = Math.cos(m.a), sa = Math.sin(m.a);
    // Point on the tube: u across (right wall = +4), v along (0 = base, len = muzzle)
    const at = (u, v) => [m.bx + ca * u + sa * v, m.by + sa * u - ca * v];
    ctx.save();
    ctx.translate(-VX, -VY);
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = ctx.lineJoin = "round";
    // Base plate and bipod (leg from the front of the tube down to the ground)
    const side = m.a < 0 ? -1 : 1;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(m.x - 8 * side, m.y);
    ctx.lineTo(m.x + 5 * side, m.y);
    const [lx, ly] = at(4 * side, m.len * 0.65);
    ctx.moveTo(lx, ly);
    ctx.lineTo(m.x + 17 * side, m.y);
    ctx.moveTo(m.x + 14 * side, m.y);
    ctx.lineTo(m.x + 20 * side, m.y);
    ctx.stroke();
    // Solid tube
    ctx.beginPath();
    for (const [u, v] of [[-4, 0], [4, 0], [4, m.len], [-4, m.len]]) ctx.lineTo(...at(u, v));
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Muzzle opening
    const [mx, my] = at(0, m.len);
    ctx.beginPath();
    ctx.ellipse(mx, my, 3.6, 1.3, m.a, 0, Math.PI * 2);
    ctx.fillStyle = getComputedStyle(root).getPropertyValue("--bg").trim() || "#fff";
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ---- Simulation ----
  function step(dt) {
    act(dt);
    gaitStep(dt);
  }
  function act(dt) {
    s.t += dt;
    s.modeT += dt;
    if (s.bubble && (s.bubbleT -= dt) <= 0) s.bubble = null;
    if ((s.blinkT -= dt) < -0.13) s.blinkT = rand(2, 6);
    gaze(dt);
    stepSpring(dt);
    stepParts(dt);
    maybeCloseLid();
    stepMortar(dt);
    if (s.mortarT > 0) s.mortarT -= dt;
    if (s.follow) followCam(dt);
    mood(dt);
    s.hoverT = hovering && dragging == null ? s.hoverT + dt : 0;
    if (escape && (s.mode === "walk" || s.mode === "idle")) {
      ground(dt);
      evade(dt);
      return;
    }
    if (!escape && !startled && !hiding && react()) return;

    switch (s.mode) {
      case "boxed": return;
      case "spring": return riding(dt);
      case "held": return held(dt);
      case "hang": return hang(dt);
      case "jet": return flyJet(dt);
      case "perch": return perch(dt);
      case "cartwheel": return cartwheel(dt);
      case "climb": return climb();
      case "hook": return hooking(dt);
      case "tele":
        if (s.modeT >= TELE + 0.12) { setMode("perch"); s.timer = 0.5; say(pick(["bye!", "night!", "later!"]), 0.7); }
        return;
      case "air": return air(dt);
      case "sit": return sit(dt);
      case "loaded": return loaded(dt);
      case "tumble": return tumble(dt);
    }
    // Everything else stands on a line of text
    ground(dt);
    switch (s.mode) {
      case "crouch":
        if ((s.timer -= dt) <= 0) s.after();
        return;
      case "land":
        if ((s.timer -= dt) <= 0) {
          if (startled) startEscape();
          else if (escape) { s.impact = 0; idle("look", Infinity); }
          else if (s.impact > 1500 && !reduce) { setMode("dizzy"); s.timer = 2.2; say("@#!", 0.8); }
          else afterLanding();
        }
        return;
      case "dizzy":
        if ((s.timer -= dt) <= 0) afterLanding();
        return;
      case "walk": return walk(dt);
      case "skid": return skid(dt);
      case "slide": return slide(dt);
      case "stumble": return stumble(dt);
      case "idle":
        s.timer -= dt;
        if (s.kind === "sneeze") {
          if (s.modeT < 1.05) { if (!s.bubble) say("ah...", 1.05 - s.modeT); }
          else if (!s.sneezed) { s.sneezed = true; say("choo!", 0.6); }
        }
        if ((s.kind === "stand" || s.kind === "look") && s.modeT > 0.3 && remark()) return;
        if (s.kind === "detect") detecting(dt);
        if (!["wave", "look", "teeter", "sneeze", "dance", "peek", "present", "shell", "detect", "point", "pet", "brace", "yawn"].includes(s.kind) && notice()) return;
        if (s.timer <= 0) s.kind === "teeter" ? endTeeter() : choose();
        return;
    }
  }

  // Follow the letter tops
  function ground(dt) {
    const ty = surface(s.plat, s.x) - LEG;
    s.y += (ty - s.y) * Math.min(1, dt * 30);
  }
  const roomy = (p, x) => p.floor || headroom(p, x) >= TIGHT;

  function stepSpring(dt) {
    if (spring.hold > 0 && (spring.hold -= dt) <= 0) { spring.target = 0; spring.k = 220; spring.damp = 12; }
    const a = spring.k * (spring.target - spring.L) - spring.damp * spring.v;
    spring.v += a * dt;
    spring.L += spring.v * dt;
    if (spring.L < 0) { spring.L = 0; spring.v = -spring.v * 0.35; }
  }

  // Close the lid once he's out and the spring has settled back down
  function maybeCloseLid() {
    if (!busy || s.goingHome || s.mode === "spring" || s.mode === "boxed" || s.target === "box") return;
    if (spring.target !== 0 || spring.L > 0.5 || Math.abs(spring.v) > 20) return;
    const g = boxGeom();
    if (Math.abs(s.x - g.cx) < 20 && s.y + LEG > g.top - 4) return;
    busy = false;
    closeLid();
  }

  // Standing on the spring as it shoots up out of the box
  function riding(dt) {
    const g = boxGeom();
    s.timer -= dt;
    if (s.timer <= 0 && spring.target === 0) { spring.target = 46; spring.k = 380; spring.damp = 7; }
    s.x = g.cx;
    s.y = g.top + 36 - spring.L - LEG;
    // He leaves partway up; the spring keeps going, sticks up and wobbles, then slides back in
    if (spring.target > 0 && spring.L >= 36) {
      const { tx, home } = s.launch;
      jumpTo(tx, surface(home, tx) - LEG, 0.45, home, "sit");
      if (seeCode) seeCode.hidden = false; // he's out: now say where he comes from
      spring.damp = 3.5;
      spring.hold = 0.9;
      say("ta-da!", 0.8);
    }
  }

  function afterLanding() {
    s.impact = 0;
    if (s.plat.floor) {
      // Down at the bottom: look around, potter about, then the mortar
      s.intent = null;
      s.mortarAt = s.t + rand(5, 12);
      idle("look", rand(0.8, 1.4));
      if (chance(0.4)) say(pick(["huh", "where am i", "hm"]), 0.9);
      return;
    }
    if (s.intent === "sit") {
      walkOn(1, Infinity); // walk to the right-hand end of the line
      s.intent = "sit";
      return;
    }
    if (s.intent === "fish") { walkOn(s.dir, Infinity); s.intent = "fish"; return; }
    if (s.intent === "via") { s.intent = null; idle("stand", 0.5); return; } // on his way somewhere
    s.intent = null;
    idle(chance(0.5) ? "look" : "stand", rand(0.6, 1.4));
  }

  function walk(dt) {
    const p = s.plat;
    const speed = gaitSpeed(); // jogs to the mortar; slower when tired
    s.x += s.dir * speed * dt;
    s.p += (Math.PI * speed * dt) / (s.run ? 20 : 12);
    s.timer -= dt;
    if (s.intent === "mortar" && (s.dir > 0 ? s.x >= s.ax : s.x <= s.ax)) { s.x = s.ax; climbIn(); return; }
    if (s.intent === "climb" && (s.dir > 0 ? s.x >= s.ax : s.x <= s.ax)) { s.x = s.ax; startClimb(); return; }
    if (s.intent === "go" && (s.dir > 0 ? s.x >= s.ax : s.x <= s.ax)) { s.x = s.ax; s.intent = null; idle("stand", 0.5); return; }
    const [lo, hi] = bounds(p);
    if (s.run) {
      if ((s.dashT -= dt) <= 0) {
        s.dashT = 0.06;
        parts.push({ kind: "dash", dir: s.dir, x: s.x - s.dir * 9, y: s.y - rand(-4, 16), vx: -s.dir * 30, vy: 0, life: 0.22, max: 0.22 });
      }
      const left = s.dir > 0 ? hi - s.x : s.x - lo;
      if (left < 34) { startSkid(left); return; }
    }
    if (s.dir > 0 ? s.x >= hi : s.x <= lo) { s.x = clamp(s.x, lo, hi); atEdge(); return; }
    // Text right above his head: drop through to the next line with room
    if (!roomy(p, s.x)) { fallFree(); s.vx = s.dir * speed; return; }
    if (!s.intent && !reduce && chance(dt * (s.run ? 0.08 : 0.025))) { setMode("stumble"); say(pick(["whoa", "oops", "!"]), 0.6); return; }
    if (!s.intent && !s.run && remark()) return;
    if (!s.intent && notice()) return;
    if (s.timer <= 0) choose();
  }

  function sit(dt) {
    s.timer -= dt;
    const quiet = s.t - s.lastMove;
    // (No dozing off: his face is a photo, eyes open, so zzz reads wrong)
    if (s.sleep) {
      if (quiet < 0.2 && cursorNear(150)) { s.sleep = false; s.modeT = 0; say("!", 0.6); }
      return;
    }
    if (tryGrabCursor() || s.timer > 0 || reduce) return;
    if (chance(s.plat.el === nowEl ? 0.2 : 0.45)) {
      s.dir *= -1;
      s.x += s.dir * 4;
      stand(s.plat);
      walkOn(s.dir, rand(1.5, 4));
    } else s.timer = rand(6, 14);
  }

  function held(dt) {
    s.heldT += dt;
    const panic = s.heldT < 2.6;
    const { vx } = pointerVelocity();
    const target = clamp(vx * 0.0022, -1.3, 1.3);
    s.w += ((target - s.rot) * 120 - s.w * (panic ? 4.5 : 7)) * dt;
    s.rot += s.w * dt;
    if (panic && !reduce) s.rot += (Math.random() - 0.5) * 0.05; // trembling
    const hx = ptr.sx + scrollX, hy = ptr.sy + scrollY;
    s.x = hx - HEAD_Y * Math.sin(s.rot);
    s.y = hy + HEAD_Y * Math.cos(s.rot);
    // Dangling over the box: open up so he can be dropped in
    const g = boxGeom(), feet = s.y + LEG;
    const over = Math.abs(s.x - g.cx) < 22 && feet > g.top - 70 && feet < g.top + 14;
    if (over !== s.overBox && !busy) {
      s.overBox = over;
      over ? openLid() : closeLid();
    }
    if (panic) {
      if ((s.sweatT -= dt) <= 0 && !reduce) {
        s.sweatT = rand(0.1, 0.22);
        const side = chance(0.5) ? -1 : 1;
        parts.push({ kind: "sweat", x: hx + side * 4, y: hy - 3, vx: side * rand(40, 100), vy: -rand(60, 140), life: 0.6, max: 0.6 });
      }
      if (Math.abs(vx) > 1000 && !s.bubble) say(pick(["AAAA!", "whoa!!", "nooo", "help!"]), 0.6);
    } else if (!s.limp) {
      s.limp = true;
      say("...", 1.4);
    }
  }

  function air(dt) {
    const prevFeet = s.y + (s.loose ? lowest(s.rag, s.rot)[0] : LEG);
    s.x += s.vx * dt;
    s.y += s.vy * dt + 0.5 * G * dt * dt; // exact for constant gravity, so jumps land where aimed
    s.vy += G * dt;
    if (s.loose) {
      // A thrown body carries its angular momentum until contact.
      s.rot += s.w * dt;
      s.w *= Math.exp(-.72 * dt);
    } else if (s.spin > 0) {
      // Flip after letting go of the cursor
      const d = Math.min(s.spin, 14 * dt);
      s.rot += d * s.spinDir;
      if ((s.spin -= d) <= 0) { s.rot = Math.atan2(Math.sin(s.rot), Math.cos(s.rot)); s.w = 0; }
    } else {
      s.w += (-s.rot * 80 - s.w * 6) * dt;
      s.rot += s.w * dt;
    }
    if (s.target !== "box" && s.target !== "rim" && s.target !== "basket") {
      if (s.loose && (s.x < floor.l + 2 || s.x > floor.r - 2)) s.w *= -.68;
      if (s.x < floor.l + 2) { s.x = floor.l + 2; s.vx = Math.abs(s.vx) * 0.5; }
      if (s.x > floor.r - 2) { s.x = floor.r - 2; s.vx = -Math.abs(s.vx) * 0.5; }
    }
    if (s.y < 22 && s.vy < 0 && s.target !== "basket" && s.target !== "rim") { s.y = 22; s.vy = -s.vy * 0.4; }

    if (s.target === "box") {
      s.x += (boxGeom().cx - s.x) * Math.min(1, dt * 20);
      if (s.vy > 0 && s.y >= boxGeom().top + 21) enterBox();
      return;
    }
    if (s.target === "basket") {
      // Flying home from the mortar: the lid pops open as he comes in
      const g = boxGeom();
      if (!lidOpen() && s.vy > -500 && Math.abs(s.x - g.cx) < 260) openLid();
      if (s.vy > 0 && (Math.abs(s.x - g.cx) < 6 || s.y >= g.top - 8)) {
        if (Math.abs(s.x - g.cx) < 30) { s.target = "box"; s.vx = 0; }
        else { s.target = null; s.goingHome = false; say("oops", 0.8); } // missed (the page moved)
      }
      return;
    }
    if (s.target === "rim") {
      const g = boxGeom();
      if (s.vy > 0 && s.y >= g.top - LEG) {
        reachRim();
      }
      return;
    }
    if (s.target === "cursor") {
      const [hx, hy] = handOffset();
      const cx = ptr.sx + scrollX, cy = ptr.sy + scrollY;
      if (Math.hypot(s.x + hx - cx, s.y + hy - cy) < 16) { startHang(); return; }
      if (s.vy > 0 && s.y + hy > cy + 14) { s.target = null; say(pick(["aw", "so close"]), 0.8); }
    }
    if (s.target === "mortar") {
      if (s.vy > 0 && s.y >= mortarGeom().my + 16) { setMode("loaded"); s.aimedT = 0; s.target = null; }
      return;
    }
    if (s.loose) swingBody(dt, s.vx, s.vy, s.w);
    if (s.vy <= 0) return;
    const feet = s.y + (s.loose ? lowest(s.rag, s.rot)[0] : LEG);
    if (feet > floor.y + 2) { s.y = floor.y - LEG; land(floor); return; }
    const cands = s.target && s.target !== "cursor" ? [s.target, floor] : [...plats, floor];
    for (const p of cands) {
      if (!p.floor && (s.x < p.l || s.x > p.r)) continue;
      if (!roomy(p, s.x)) continue; // no room to stand: fall through
      const top = surface(p, s.x);
      if (prevFeet <= top + 0.5 && feet >= top) { land(p); return; }
    }
    if (s.target && s.target.y != null && s.y > s.target.y + 80) s.target = null; // missed: land anywhere
  }

  function land(p) {
    s.impact = Math.max(s.impact, s.vy);
    s.spin = 0;
    if (s.loose) {
      s.plat = p;
      s.y = surface(p, s.x) - lowest(s.rag, s.rot)[0];
      startTumble(s.vx, s.vy);
      return;
    }
    stand(p);
    if (s.vy > 1100) { s.vy *= -0.3; s.vx *= 0.5; s.plat = null; return; } // bounce
    const free = !s.target, vx = s.vx;
    s.vx = s.vy = s.rot = s.w = 0;
    s.target = null;
    // Thrown (not a jump he aimed): he keeps his sideways speed. Too fast to
    // keep his feet, he tumbles; otherwise he skids it off.
    if (free && Math.abs(vx) > TUMBLE_MIN && !reduce) { startTumble(vx); return; }
    if (free && Math.abs(vx) > SLIDE_MIN && !reduce) { startSlide(vx); return; }
    setMode("land");
    s.timer = s.landT = clamp(0.16 + s.impact / 3500, 0.2, 0.42);
  }

  // ---- Ragdoll flop after a really hard throw ----
  // Too fast to keep his feet: he goes floppy and bounces end over end along
  // the line, his big head bonking, each bounce lower and slower. Then he lies
  // there in a heap for a moment before picking himself up.
  const TUMBLE_MIN = 560;
  // Floppy and splayed in the air; flat out on the ground. From his hip, in his own frame.
  const RAG = { legs: [[0.7, 0.5], [-0.6, 0.9]], arms: [[2.1, 0.7], [-1.9, 0.5]], lean: 0 };
  const SPLAT = { legs: [[0.15, 0.1], [-0.2, 0.25]], arms: [[2.7, 0.2], [-2.6, -0.2]], lean: 0 };
  const STAND = { legs: [[0.95, 1.7], [0.75, 1.5]], arms: [[0.7, 0.5], [-0.3, 0.5]], lean: 0.25 }; // the crouch he gets up into
  // The lower spine follows the pelvis. The chest swings about the waist.
  // Use the same two segments for painting and for contact with the letters.
  const WAIST = 5;
  function spine(Q) {
    const a = Q.lean - (Q.bend || 0);
    const wx = WAIST * Math.sin(a), wy = -WAIST * Math.cos(a);
    const sl = Math.sin(Q.lean), cl = Math.cos(Q.lean);
    return { wx, wy, sl, cl, ox: wx - WAIST * sl, oy: wy + WAIST * cl };
  }

  function resetWaist() {
    s.waist = { angle: 0, rate: -s.w * s.dir, spin: s.w };
    s.rag = RAG;
  }

  function swingBody(dt, vx, vy, spin) {
    const b = s.waist;
    // The hips change direction immediately on impact. The chest lags,
    // then overshoots, with a soft limit so he can't fold through himself.
    b.rate -= (spin - b.spin) * s.dir * .72;
    b.spin = spin;
    const drag = clamp((vx * Math.cos(s.rot) + vy * Math.sin(s.rot)) * s.dir / 950, -1, 1);
    const lag = spin * s.dir * .035;
    const target = -.62 * drag - .52 * lag;
    const n = Math.max(1, Math.ceil(dt * 120));
    for (let i = 0; i < n; i++) {
      b.rate += ((target - b.angle) * 155 - b.rate * 9) * dt / n;
      b.angle += b.rate * dt / n;
      if (Math.abs(b.angle) > 1.22) { b.angle = Math.sign(b.angle) * 1.22; b.rate *= -.22; }
    }
    const bend = b.angle, t = s.t;
    s.rag = {
      bend, lean: .78 * bend,
      arms: RAG.arms.map(([a, f], i) => [a - drag * .5 + lag - bend * .55, f + .65 * Math.sin(t * 14 + i * 3)]),
      legs: RAG.legs.map(([a, k], i) => [a - drag * .45 + lag * .6 + bend * .36, Math.max(0, k + .48 * Math.sin(t * 11 + i * 3))]),
    };
  }

  // Hip, knees, feet, elbows, hands, and the head with its radius
  function posePts(Q) {
    const { wx, wy, sl, cl, ox, oy } = spine(Q);
    const pts = [[0, 0, 1], [wx, wy, 1]], sh = [ox + sl * SHOULDER, oy - cl * SHOULDER];
    for (const [th, b] of Q.legs) {
      const k = [THIGH * Math.sin(th), THIGH * Math.cos(th)];
      pts.push([k[0], k[1], 1], [k[0] + SHIN * Math.sin(th - b), k[1] + SHIN * Math.cos(th - b), 1]);
    }
    for (const [u, f] of Q.arms) {
      const e = [sh[0] + UPPER * Math.sin(u), sh[1] + UPPER * Math.cos(u)];
      pts.push([e[0], e[1], 1], [e[0] + FORE * Math.sin(u + f), e[1] + FORE * Math.cos(u + f), 1]);
    }
    pts.push([ox + sl * HEAD_Y, oy - cl * HEAD_Y, HEAD_R]);
    return pts;
  }
  const mixPose = (A, B, k) => ({ legs: mix(A.legs, B.legs, k), arms: mix(A.arms, B.arms, k), lean: A.lean + (B.lean - A.lean) * k, bend: (A.bend || 0) * (1 - k) });
  // How far below his hip his lowest point is, turned by rot; and whether it's his head
  function lowest(Q, rot) {
    const c = Math.cos(rot), sn = Math.sin(rot), pts = posePts(Q);
    let low = -Infinity, head = false;
    pts.forEach(([x, y, r], i) => {
      const v = s.dir * x * sn + y * c + r;
      if (v > low) { low = v; head = i === pts.length - 1; }
    });
    return [low, head];
  }
  function startTumble(vx, vy = 0) {
    setMode("tumble");
    const d = Math.sign(vx) || Math.sign(s.w) || s.dir;
    const sp = Math.min(Math.hypot(vx, vy), 1450);
    // Glancing hits roll; vertical hits fold up almost where they landed.
    if (!s.loose) { s.loose = true; resetWaist(); }
    const rebound = clamp(Math.hypot(vx * .34, vy * .32), 190, 435);
    const spin = clamp(s.w * .65 + d * sp / 96, -22, 22);
    const head = lowest(s.rag, s.rot)[1];
    s.waist.rate += (head ? 1 : -1) * d * s.dir * clamp(sp / 72, 8, 19);
    s.tb = {
      phase: "flop", vx: clamp(vx * .75, -840, 840), vy: -rebound,
      w: spin, hops: 0, max: sp > 900 ? 3 : 2,
      Q: s.rag, T: 0, r0: 0, r1: 0,
    };
    s.vx = s.vy = s.w = 0;
  }
  function tumble(dt) {
    const T = s.tb, p = s.plat;
    if (T.phase === "flop") {
      s.x += T.vx * dt;
      s.y += T.vy * dt + .5 * G * dt * dt;
      T.vy += G * dt;
      s.rot += T.w * dt;
      const [lo, hi] = p.floor ? bounds(p) : [p.l - 3, p.r + 3];
      if (p.floor && (s.x < lo || s.x > hi)) { s.x = clamp(s.x, lo, hi); T.vx *= -0.4; T.w *= -.65; }
      else if (!p.floor && (s.x < lo || s.x > hi)) {
        // Flopped off the end of the line
        s.rot = Math.atan2(Math.sin(s.rot), Math.cos(s.rot));
        fallFree();
        s.vx = T.vx; s.vy = T.vy; s.w = T.w * 0.5;
        return;
      }
      swingBody(dt, T.vx, T.vy, T.w);
      T.Q = s.rag;
      const gy = surface(p, s.x, 6);
      const [low, head] = lowest(s.rag, s.rot);
      if (s.y + low >= gy) {
        s.y = gy - low;
        if (T.vy > 0) {
          // Bounce: lower, slower, and the spin knocked about
          T.hops++;
          s.waist.rate += (head ? 1 : -1) * Math.sign(T.w) * s.dir * Math.min(16, T.vy / 24);
          if (head) T.w *= -.65;
          for (let i = 0; i < 4; i++) parts.push({ kind: "dirt", x: s.x, y: gy, vx: rand(-60, 60), vy: -rand(40, 120), life: 0.35, max: 0.35 });
          T.vx *= .78;
          T.vy *= head ? -.58 : -.48;
          T.w = T.w * .72 + T.vx / 105;
          if (Math.abs(T.vy) < 75 || T.hops >= T.max) {
            s.loose = false;
            // Down for the count: settles onto his back or front, whichever is nearer
            const r = Math.atan2(Math.sin(s.rot), Math.cos(s.rot));
            T.phase = "settle"; T.T = 0; T.r0 = r; T.r1 = r >= 0 ? Math.PI / 2 : -Math.PI / 2;
            T.slideTime = clamp(Math.abs(T.vx) / 520, .34, .74);
            T.from = T.Q;
          }
        }
      }
      return;
    }
    T.T += dt;
    let Q;
    if (T.phase === "settle") {
      // Flatten first, then coast on his belly until friction wins.
      const k = smooth(clamp(T.T / .34, 0, 1));
      s.rot = T.r0 + (T.r1 - T.r0) * k;
      const v = T.vx * Math.max(0, 1 - T.T / T.slideTime);
      const x = s.x + v * dt;
      const [lo, hi] = bounds(p);
      s.x = clamp(x, lo, hi);
      Q = T.Q = mixPose(T.from, SPLAT, k);
      if (x !== s.x) {
        if (!p.floor && Math.abs(v) > 105) {
          fallFree();
          s.vx = v; s.vy = 0; s.w = Math.sign(v) * 7;
          s.loose = true;
          resetWaist();
          s.rag = Q;
          return;
        }
        T.vx = 0;
      }
      if (T.T >= T.slideTime) { T.phase = "lie"; T.T = 0; T.lieFor = clamp(s.impact / 1700, .38, .85); }
    } else if (T.phase === "lie") {
      Q = T.Q = SPLAT;
      if (T.T >= T.lieFor) { T.phase = "up"; T.T = 0; }
    } else {
      // Picks himself up into a crouch
      const k = smooth(clamp(T.T / 0.45, 0, 1));
      s.rot = T.r1 * (1 - k);
      Q = T.Q = mixPose(SPLAT, STAND, k);
      if (T.T >= 0.45) {
        s.rot = 0;
        s.tb = null;
        setMode("land");
        s.timer = s.landT = 0.3;
        return;
      }
    }
    s.y = surface(p, s.x, 6) - lowest(Q, s.rot)[0];
  }

  // ---- Skidding to a stop after being thrown onto a line ----
  // Sliding friction slows him at a steady rate, so faster throws skid further.
  // He lands in a deep crouch that eases up as he slows, kicking up dust.
  const SLIDE_MIN = 70, SLIDE_DECEL = 540, SLIDE_MAX = 700;
  function startSlide(vx) {
    setMode("slide");
    s.vx = clamp(vx, -SLIDE_MAX, SLIDE_MAX);
    s.slideV0 = Math.abs(s.vx);
    s.slideFace = Math.sign(s.vx * s.dir) || 1; // 1 sliding forward, -1 sliding backwards
    if (s.slideV0 > 400) say(pick(["whoa", "wheee", "skrrt"]), 0.6);
  }
  function slide(dt) {
    const v = Math.max(0, Math.abs(s.vx) - SLIDE_DECEL * dt), d = Math.sign(s.vx);
    const [lo, hi] = bounds(s.plat);
    const nx = s.x + (s.vx + d * v) * .5 * Math.min(dt, Math.abs(s.vx) / SLIDE_DECEL);
    // Ran out of line while still moving
    if (!s.plat.floor && (nx < lo || nx > hi)) {
      if (v > 220) { s.x = clamp(nx, lo - 4, hi + 4); fallFree(); s.vx = d * v * 0.8; s.vy = -60; say(pick(["nooo", "aaa!"]), 0.7); return; }
      s.x = clamp(nx, lo, hi);
      s.vx = 0;
      s.dir = d; // turns to face the drop
      idle("teeter", rand(1.1, 1.6));
      say(pick(["whoa!", "eep"]), 0.8);
      return;
    }
    s.x = clamp(nx, lo, hi);
    s.vx = d * v;
    if (v > 120 && chance(dt * 40)) {
      parts.push({ kind: "dirt", x: s.x - d * 3, y: s.y + LEG, vx: -d * rand(10, 50) + s.vx * 0.15, vy: -rand(30, 90), life: 0.35, max: 0.35 });
    }
    if (v <= 0 || (s.plat.floor && (nx <= lo || nx >= hi))) {
      s.vx = 0;
      setMode("land"); // a short settle, then on with his day
      s.timer = s.landT = 0.22;
    }
  }

  function stepParts(dt) {
    for (const q of parts) {
      if (q.kind === "sweat" || q.kind === "dirt" || q.kind === "coin") q.vy += 900 * dt;
      else if (q.kind === "heart") { q.vx *= 1 - 2 * dt; q.x += Math.sin(q.life * 9) * 6 * dt; } // drifts up, swaying
      else { q.vx *= 1 - 6 * dt; q.vy *= 1 - 6 * dt; }
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.life -= dt;
    }
    parts = parts.filter((q) => q.life > 0);
  }

  // ---- Poses ----
  // Waving: hand up beside his head at the highest spot it can reach that's
  // still clear of his big head, elbow out, the hand going side to side
  function waveArm(P, t) {
    const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
    const L = (UPPER + FORE) * 0.93, hx = P.head[0] - 0.4, hy = -HEAD_Y, clear = HEAD_R + 3;
    let a = 2.7;
    for (; a > 1.3; a -= 0.05) if (Math.hypot(sx + L * Math.sin(a) - hx, sy + L * Math.cos(a) - hy) > clear) break;
    a += 0.22 * Math.sin(t * 13) - 0.1;
    P.arms = [reach(sx, sy, sx + L * Math.sin(a), sy + L * Math.cos(a), UPPER, FORE, false), [-0.12, 0.15]];
    P.head = [P.head[0] - 0.4, P.head[1]];
  }
  const smooth = (k) => k * k * (3 - 2 * k);
  const mix = (a, b, k) => a.map(([x, y], i) => [x + (b[i][0] - x) * k, y + (b[i][1] - y) * k]);
  // The same, the short way round for each angle
  const wrap = (d) => d - 2 * Math.PI * Math.round(d / (2 * Math.PI));
  const mixAngles = (a, b, k) => a.map(([x, y], i) => [x + wrap(b[i][0] - x) * k, y + wrap(b[i][1] - y) * k]);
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
        if (s.run) {
          // Sprinting: long strides, pumping bent arms, leaning in
          const a = Math.sin(s.p) * 0.8, c = Math.cos(s.p);
          P.legs = [[a + 0.15, 1.5 * Math.max(0, c) + 0.15], [-a + 0.15, 1.5 * Math.max(0, -c) + 0.15]];
          P.arms = [[-a * 1.1, 1.5], [a * 1.1, 1.5]];
          P.lean = 0.32;
          P.head = [0.6, 0.4];
          break;
        }
        const a = Math.sin(s.p) * 0.45, c = Math.cos(s.p);
        P.legs = [[a, 0.9 * Math.max(0, c) + 0.05], [-a, 0.9 * Math.max(0, -c) + 0.05]];
        P.arms = [[-a * 0.8, 0.35], [a * 0.8, 0.35]];
        P.lean = 0.07;
        P.head = [0, 0];
        break;
      }
      case "skid":
        // Heels dug in, leaning back
        P.legs = [[0.75, 0.05], [-0.15, 0.9]];
        P.arms = [[-0.9, 0.4], [-1.3, 0.4]];
        P.lean = -0.3;
        P.head = [-0.6, 0];
        break;
      case "stumble": {
        const k = clamp(s.modeT / 0.7, 0, 1), e = Math.sin(Math.PI * k);
        P.lean = 0.55 * e;
        P.legs = [[0.6 * e, 0.4], [-0.5 * e, 0.2 + 0.6 * e]];
        P.arms = [[1.6 * e + 0.2 * Math.sin(t * 25), 0.4], [1.2 * e - 0.2 * Math.sin(t * 23), 0.4]];
        P.head = [0, 0];
        break;
      }
      case "cartwheel": {
        const T = s.modeT, star = { legs: CART_LEGS, arms: CART_ARMS };
        P.head = [0, 1];
        P.lean = 0;
        if (T < CART_IN) {
          // Arms swing up first, then a step out into the star
          const k = T / CART_IN, ka = smooth(clamp(k * 1.6, 0, 1)), kl = smooth(clamp(k * 1.6 - 0.6, 0, 1));
          P.arms = mix(P.arms, star.arms, ka);
          P.legs = mix(P.legs, star.legs, kl);
          P.legs[0][1] += 0.5 * Math.sin(Math.PI * kl); // front knee bends as it steps
          P.lean = -0.12 * ka;
          P.head = [0, ka];
        } else if (T < CART_IN + CART_ROLL) {
          P.ground = false;
          P.dy = 0;
          P.legs = star.legs;
          P.arms = star.arms;
          // Chin tucks to his chest as he goes over, so the big head stays
          // on his neck but clear of the letters between his hands
          P.head = [0, 1];
          P.tuck = cartTuck(s.rot);
        } else {
          // Lands in the star, holds it a beat, then feet together
          const k = smooth(clamp(((T - CART_IN - CART_ROLL) / CART_OUT - 0.35) / 0.65, 0, 1));
          P.arms = mix(star.arms, P.arms, k);
          P.legs = mix(star.legs, P.legs, k);
          P.legs[1][1] += 0.4 * Math.sin(Math.PI * k);
          P.head = [0, 1 - k];
        }
        break;
      }
      case "climb": {
        const c = s.cl, k = c.k, ph = c.ph, stand = { legs: P.legs, arms: P.arms };
        P.ground = false;
        P.dy = 0;
        P.lean = c.lean;
        P.head = ph === "hang" || ph === "hop" ? [-1.5, 1] : [0.5, 0.2]; // head back, looking up at his hands
        // Hands on the corner of the last letter; they move in as he gets over
        const gx = c.edge - c.e * (ph === "mantle" ? 1.5 + 5.5 * smooth(k) : ph === "stand" ? 7 : 1.5);
        const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
        const tx = (gx - s.x) * s.dir, ty = c.hy - s.y;
        // Hanging, elbows forward, his arms in front of his leaned-back face;
        // pressing up over the letters, elbows back
        const arm = (o, back) => handTo(P.lean, sx, sy, tx + o, ty, back, false);
        const two = (back) => { const a = arm(0, back), b = arm(-2.5, back); P.lift = [a[1], b[1]]; return [a[0], b[0]]; };
        if (ph === "mantle" || ph === "stand") P.arms = two(true);
        else if (ph === "pull") P.arms = mixAngles(two(false), two(true), smooth(k));
        else P.arms = two(false);
        const swing = Math.sin(s.t * 8);
        if (ph === "crouch") {
          P.legs = mix(stand.legs, [[0.6, 1.2], [0.45, 1.0]], smooth(k));
          P.arms = mix(stand.arms, [[-0.7, 0.4], [-0.9, 0.4]], smooth(k));
          P.lift = null;
        } else if (ph === "reach") {
          P.lift = P.lift.map((l) => l * smooth(k));
          P.legs = mix(stand.legs, [[0.25, 0.5], [-0.05, 0.1]], smooth(k));
          P.arms = mix(stand.arms, P.arms, smooth(k));
        } else if (ph === "hop") {
          P.legs = [[0.1, 0.15], [-0.2, 0.25]];
          P.arms = mix([[-0.6, 0.3], [-0.8, 0.3]], P.arms, smooth(clamp(k * 1.5, 0, 1)));
          P.lift = P.lift.map((l) => l * smooth(clamp(k * 1.5, 0, 1)));
        } else if (ph === "hang") {
          P.legs = [[0.15 + 0.15 * swing, 0.25], [-0.05 + 0.12 * Math.sin(s.t * 8 + 1), 0.35]];
        } else if (ph === "pull") {
          // Front knee comes up, the other foot scrabbles at the text
          const sc = Math.sin(s.t * 22);
          P.legs = [[0.15 + 1.2 * smooth(k), 0.25 + 1.9 * smooth(k)], [0.15 + 0.25 * sc, 0.6 + 0.35 * sc]];
        } else if (ph === "mantle") {
          // Knee onto the letters, then the hips come up over it
          P.legs = mix([[1.35, 2.15], [0.15, 0.6]], [[0.46, 2.4], [-0.35, 0.3]], smooth(k));
        } else {
          // Stands up and lets go
          const e = smooth(k);
          P.legs = mix([[0.46, 2.4], [-0.35, 0.3]], stand.legs, e);
          P.arms = mix(P.arms, [[0.5, 0.6], [0.2, 0.6]], e);
          P.head = [0.5 * (1 - e), 0.2 * (1 - e)];
        }
        break;
      }
      case "hook": {
        const h = s.hk;
        if (!h) break;
        if (h.ph === "rope") {
          // Hands on the rope above him, one over the other; legs hooked round it
          P.ground = false;
          P.lean = 0;
          P.head = [0.6, 0.2];
          // Hand over hand: one reaches up past his head as the other pulls down to his jaw
          const sy = -SHOULDER, k = Math.sin(h.c), [gx, gy] = GRIP;
          const a = handTo(0, 0, sy, gx, gy - 6 * k, false), b = handTo(0, 0, sy, gx, gy + 6 * k, false);
          P.arms = [a[0], b[0]];
          P.lift = [a[1], b[1]];
          // Knees up in front of the rope, feet clamped on it below him; the
          // knees come up further as he pulls, like an inchworm
          const q = 0.5 + 0.5 * k;
          P.legs = [[0.6 + 0.2 * q, 1.5 + 0.3 * q], [0.3 + 0.15 * q, 1.0 + 0.3 * q]];
          break;
        }
        P.legs = [[0.28, 0.2], [-0.22, 0.12]];
        const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
        const u = Math.atan2((h.A.x - s.x) * s.dir, h.A.y - (s.y + sy)); // toward the hook's target
        if (h.ph === "spin") {
          // Whirling it out in front, beside his head
          P.arms = [[2.0 + 0.25 * Math.sin(h.th), 0.15 * Math.cos(h.th)], [-0.35, 0.4]];
        } else if (h.ph === "throw") {
          const k = smooth(clamp((s.modeT - h.t0) / 0.15, 0, 1));
          P.arms = [[2.0 + (u - 2.0) * k, 0.05], [-0.5, 0.5]];
          P.lean = 0.02 + 0.12 * k;
        } else {
          // Two sharp tugs, leaning back on it
          const j = s.modeT - h.t0, jerk = j < 0.45 ? Math.max(0, Math.sin(j * Math.PI * 2 * 3.2)) : 0;
          P.lean = -0.1 - 0.14 * jerk;
          const sx2 = Math.sin(P.lean) * SHOULDER, sy2 = -Math.cos(P.lean) * SHOULDER;
          const at = (d) => reach(sx2, sy2, sx2 + d * Math.sin(u), sy2 + d * Math.cos(u), UPPER, FORE, true);
          P.arms = [at(12.5), at(8)];
          P.legs = [[0.4, 0.35], [-0.25, 0.2]];
          P.head = [0.4, -0.3];
        }
        break;
      }
      case "idle":
        if (s.kind === "stretch") {
          const e = Math.sin(Math.PI * clamp(s.modeT / 1.6, 0, 1));
          P.arms = [[0.12 + 1.8 * e, 0.15], [-0.12 - 1.8 * e, 0.15]]; // a wide V, clear of his head
          P.lean = 0.02 - 0.14 * e;
          P.head = [-0.6 * e, -0.4 * e];
        } else if (s.kind === "wave") {
          waveArm(P, t);
        } else if (s.kind === "read") {
          // Head down over the letters, hand on chin
          P.head = [0.9, 1.1];
          P.lean = 0.12;
          const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
          P.arms = [reach(sx, sy, sx + 3.5, -(NECK - 1) + P.head[1] + 1, UPPER, FORE, false), [-0.15, 0.15]];
        } else if (s.kind === "dance") {
          const b = Math.sin(t * 9);
          P.legs = [[0.15 + 0.2 * b, 0.25 + 0.35 * Math.max(0, b)], [-0.15 + 0.2 * b, 0.25 + 0.35 * Math.max(0, -b)]];
          P.arms = [[1.75 + 0.25 * b, 0.9 + 0.35 * b], [-1.75 + 0.25 * b, -0.9 + 0.35 * b]]; // raise the roof
          P.lean = 0.1 * b;
          P.head = [1.2 * b, 0];
        } else if (s.kind === "tap") {
          // Hands on hips, front foot tapping
          P.arms = [[1.1, -1.6], [-1.1, 1.6]];
          P.legs = [[0.3, 0.1 + 0.35 * Math.max(0, Math.sin(t * 14))], [-0.1, 0.05]];
        } else if (s.kind === "sneeze") {
          const k = s.modeT;
          P.lean = k < 1.05 ? -0.25 * (k / 1.05) : 0.35 * Math.exp(-(k - 1.05) * 6);
          P.head = k < 1.05 ? [-0.8 * (k / 1.05), -0.5] : [1.2 * Math.exp(-(k - 1.05) * 6), 0.8];
          // Hand up over his mouth
          const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
          const mx = Math.sin(P.lean) * HEAD_Y + P.head[0] + 1, my = -Math.cos(P.lean) * HEAD_Y + P.head[1] + HEAD_R * 0.45;
          P.arms = [reach(sx, sy, mx, my, UPPER, FORE, false), [-0.12, 0.15]];
        } else if (s.kind === "teeter") {
          // Windmilling his arms at the very edge
          const w = t * 16;
          P.arms = [[1.8 + 1.2 * Math.sin(w), 0.2], [-1.8 - 1.2 * Math.sin(w + 1.4), -0.2]];
          P.lean = 0.25 + 0.12 * Math.sin(t * 7);
          P.legs = [[-0.05, 0.05], [-0.25, 0.1]];
          P.head = [0.8, 0.6];
        } else if (s.kind === "peek") {
          P.lean = 0.3;
          P.head = [1.4, 1.4];
          P.arms = [[0.4, 0.3], [-0.5, 0.3]];
        } else if (s.kind === "dust") {
          // Brushing his hands off after a climb
          const b = Math.sin(t * 20);
          P.arms = [[1.25 + 0.2 * b, 1.1], [1.0 - 0.2 * b, 1.3]];
          P.head = [0.4, 0.5];
        } else if (s.kind === "present") {
          // Pointing up at the next slide, other hand on his hip
          const b = Math.sin(s.modeT * 5) * Math.exp(-s.modeT);
          P.arms = [[2.3 + 0.15 * b, 0.05], [-1.1, 1.6]];
          P.lean = -0.05;
          P.head = [0.5, -0.4];
        } else if (s.kind === "shell") {
          // Holding up a tiny shell to show you
          const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
          P.arms = [reach(sx, sy, 9.5, -HEAD_Y + 4 + 0.6 * Math.sin(s.modeT * 3), UPPER, FORE, false), [-0.15, 0.15]];
          P.head = [-0.4, 0];
        } else if (s.kind === "detect") {
          // Sweeping a metal detector over the letters ahead
          const dug = s.modeT > 3.2, e = smooth(clamp((s.modeT - 3.2) * 3, 0, 1));
          P.lean = 0.14 - 0.2 * e;
          const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
          P.head = [0.6 - 0.8 * e, 0.9 - 1.4 * e];
          P.arms = [reach(sx, sy, 7.5, -2.5, UPPER, FORE, false), dug ? [-1.6 * e, 0.4] : [-0.2, 0.25]];
        } else if (s.kind === "yawn") {
          // A big stretch-yawn: head back, one arm up, then sags
          const e = Math.sin(Math.PI * clamp(s.modeT / 1.8, 0, 1));
          P.arms = [[0.3 + 2.1 * e, 0.4 - 0.3 * e], [-0.2 - 0.5 * e, 0.6]];
          P.head = [-0.7 * e, -0.6 * e];
          P.lean = 0.02 - 0.12 * e;
        } else if (s.kind === "brace") {
          // Knees bent, arms out wide, wobbling
          const w = Math.sin(t * 18) * Math.exp(-s.modeT * 2.5);
          P.legs = [[0.55, 1.0], [-0.35, 0.9]];
          P.arms = [[1.5 + 0.4 * w, 0.3], [-1.5 + 0.4 * w, -0.3]];
          P.lean = -0.05 + 0.18 * w;
          P.head = [0.5 * w, 0.6];
        } else if (s.kind === "point") {
          // Arm straight out at the link
          const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
          const q = s.pointAt || { x: s.x + s.dir * 50, y: s.y - 20 };
          const dx = (q.x - s.x) * s.dir - sx, dy = q.y - (s.y + P.dy) - sy;
          const e = smooth(clamp(s.modeT / 0.25, 0, 1));
          P.arms = [[Math.atan2(dx, dy) * e + 0.12 * (1 - e), 0.05], [-0.15, 0.2]];
          P.lean = 0.06;
          P.head = [0.4, -0.2];
        } else if (s.kind === "pet") {
          // Shoulders up, leaning into it, a happy little sway
          const w = Math.sin(s.modeT * 6);
          P.arms = [[0.25, 1.2], [-0.05, 1.2]];
          P.lean = -0.08 + 0.05 * w;
          P.head = [0.6 * w, 0.9];
        } else if (s.kind === "scratch") {
          P.head = [0.4, 0.3];
          // Hand at the side of his head, fingers going
          const sx = Math.sin(P.lean) * SHOULDER, sy = -Math.cos(P.lean) * SHOULDER;
          P.arms = [reach(sx, sy, HEAD_R * 0.6 + P.head[0], -HEAD_Y - 2 + 0.8 * Math.sin(t * 22), UPPER, FORE, false), [-0.12, 0.15]];
        }
        break;
      case "crouch":
        P.legs = [[0.95, 1.7], [0.75, 1.5]];
        P.arms = [[0.7, 0.5], [-0.3, 0.5]];
        P.lean = 0.25;
        P.head = [0, 0];
        break;
      case "land": {
        // Squashes down on impact, then straightens up as the timer runs out
        const k = clamp(s.modeT / (s.landT || 0.28), 0, 1);
        const e = 1 - smooth(clamp((k - 0.25) / 0.75, 0, 1));
        P.legs = mix([[0.12, 0.15], [-0.12, 0.15]], [[0.95, 1.7], [0.75, 1.5]], e);
        P.arms = mix([[0.15, 0.2], [-0.15, 0.2]], [[0.7, 0.5], [-0.3, 0.5]], e);
        P.lean = 0.25 * e;
        P.head = [0, 0];
        break;
      }
      case "tumble": {
        P.ground = false;
        P.head = [0, 0];
        const T = s.tb;
        Object.assign(P, T.Q);
        if (T.phase === "lie") {
          P.legs = T.Q.legs.map(l => [...l]);
          P.legs[1][1] += .25 * Math.max(0, Math.sin(s.t * 9));
        }
        break;
      }
      case "slide": {
        // Crouched low, feet planted in front, arms out for balance; rises as he slows
        const sp = Math.abs(s.vx) / (s.slideV0 || 1), e = 0.35 + 0.65 * sp, f = s.slideFace;
        const fwd = [[0.9 * e, 1.4 * e], [0.35 * e, 1.2 * e]];
        const back = [[-0.2 * e, 1.3 * e], [-0.7 * e, 1.1 * e]];
        P.legs = f > 0 ? fwd : back;
        P.arms = [[1.3 * e + 0.15 * Math.sin(t * 19), 0.4], [-1.0 * e + 0.15 * Math.sin(t * 17), 0.4]];
        P.lean = (f > 0 ? -0.25 : 0.3) * e;
        P.head = [f > 0 ? -0.3 * e : 0.3 * e, 0];
        break;
      }
      case "dizzy":
        P.lean = 0.12 * Math.sin(t * 5);
        P.arms = [[0.3 + 0.1 * Math.sin(t * 5), 0.2], [-0.3, 0.2]];
        P.legs = [[0.12, 0.15], [-0.12, 0.15]];
        break;
      case "spring":
        P.ground = false;
        P.legs = [[0.35, 0.7], [-0.2, 0.5]];
        P.arms = [[2.5, 0.3], [-2.5, 0.3]];
        P.head = [0, 0];
        break;
      case "air":
        P.ground = false;
        P.head = [0, 0];
        if (s.loose) {
          Object.assign(P, s.rag);
        } else if (s.target === "box") {
          // Hands up, feet together, straight down into the box
          P.legs = [[0.04, 0], [-0.04, 0]];
          P.arms = [[2.2, 0.2], [-2.2, -0.2]];
        } else if (s.target === "basket") {
          // Cannonball
          P.legs = [[1.25, 2.1], [1.05, 2.0]];
          P.arms = [[1.1, 1.3], [0.9, 1.3]];
        } else if (s.target === "cursor") {
          P.legs = [[0.5, 1.0], [0.1, 0.7]];
          P.arms = [HANG_ARM, [-0.6, 0.4]];
        } else if (s.spin > 0) {
          P.legs = [[1.2, 2.0], [1.0, 1.9]]; // tucked
          P.arms = [[1.0, 1.2], [0.8, 1.2]];
        } else if (s.vy < 0) {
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
        if (s.heldT < 2.6) {
          // Kicking and flailing
          const k = Math.sin(t * 22);
          P.legs = [[0.15 + 0.6 * k, 0.3 + 0.9 * Math.max(0, k)], [0.15 - 0.6 * k, 0.3 + 0.9 * Math.max(0, -k)]];
          P.arms = [
            [1.95 + 0.5 * Math.sin(t * 19), 0.5 + 0.5 * Math.sin(t * 23)],
            [-1.95 - 0.5 * Math.sin(t * 17 + 1), -0.5 - 0.5 * Math.sin(t * 21)],
          ];
        } else {
          // Given up
          P.legs = [[0.05 + 0.08 * Math.sin(t * 2), 0.1], [-0.05, 0.12]];
          P.arms = [[0.15, 0.1], [-0.15, 0.1]];
        }
        break;
      }
      case "hang": {
        P.ground = false;
        P.lean = 0;
        const sw = clamp(-s.w * 0.07, -0.6, 0.6) * s.dir;
        P.legs = [[0.1 + sw + 0.35 * Math.max(0, Math.sin(s.t * 6)), 0.35], [-0.1 + sw, 0.45]];
        P.arms = [HANG_ARM, [0.9 + 0.5 * Math.sin(s.t * 9), 0.6]];
        P.head = [0.8, 0.6];
        break;
      }
      case "tele":
        P.arms = [[1.7, 0.3], [-1.7, -0.3]];
        P.head = [0, 0];
        break;
      case "jet": {
        P.ground = false;
        const power = s.jet.power, flutter = .11 * Math.sin(t * 16);
        P.legs = [[.42 * power, (.92 + flutter) * power], [-.32 * power, (.54 - flutter) * power]];
        P.arms = [[.65, 1.42], [.36, 1.6]];
        P.head = [-.6 * power, .45 * power];
        break;
      }
      case "perch": {
        // Standing on the rim, waving goodbye
        P.head = [0, 0];
        waveArm(P, t);
        break;
      }
      case "sit": {
        P.ground = false;
        P.dy = 0.5;
        const th = Math.PI / 2 - 0.05;
        if (s.sleep) {
          P.legs = [[th, th - 0.08], [th, th - 0.02]];
          P.arms = [[0.4, 0.5], [0.2, 0.5]];
          P.lean = 0.22;
          P.head = [1, 1.3];
        } else {
          const kick = reduce ? 0 : 0.35;
          P.legs = [[th, th - 0.1 - kick * Math.sin(t * 3)], [th, th - 0.1 - kick * Math.sin(t * 3 + Math.PI)]];
          P.arms = s.fishing ? [[1.0, 0.7], [0.75, 0.9]] : [[-0.55, -0.2], [-0.75, -0.2]];
          P.lean = s.fishing ? 0.08 : -0.06;
          P.head = [0, 0.25 * Math.sin(t * 1.7)];
        }
        break;
      }
    }
    if (escape && s.run && s.gaze < -.12) {
      // The shoulders unwind a fraction before the head looks back.
      P.lean += s.gaze * .65;
      P.head[0] += s.gaze * 4;
    }
    // Tired: shoulders forward, head hangs a little
    const slump = clamp((0.4 - s.energy) / 0.4, 0, 1);
    if (slump && (s.mode === "walk" || (s.mode === "idle" && ["stand", "look", "tap"].includes(s.kind)))) {
      P.lean += 0.1 * slump;
      P.head = [P.head[0] + 0.5 * slump, P.head[1] + 0.9 * slump];
    }
    if (P.ground) {
      // Lowest of feet, knees and hands touches the ground
      let low = 0;
      for (const [th, b] of P.legs) {
        const ky = THIGH * Math.cos(th);
        low = Math.max(low, ky, ky + SHIN * Math.cos(th - b));
      }
      const shy = -Math.cos(P.lean) * SHOULDER;
      for (const [u, f] of P.arms) low = Math.max(low, shy + UPPER * Math.cos(u) + FORE * Math.cos(u + f));
      P.dy = LEG - low;
      if (gaitPose(P)) s.ikG = null;
      else footIK(P, low);
    }
    blendPose(P);
    if (P.ground) headClear(P);
    return P;
  }

  // Is there text (other than line p) inside the head's box at (x, y)?
  // ---- Where his words go ----
  // Above his head if that's clear. Standing on a line with no room above it,
  // his head is in the line above, so look nearby (higher up, or off to a
  // side past the end of a line) for a spot with no text, keeping it close.
  // Once a spot works it stays put until text gets in the way.
  function textIn(l, r, t, b) {
    let hit = 0;
    for (const q of plats) {
      if (q.y > b || q.base + 1 < t || q.l > r || q.r < l) continue;
      for (const g of q.segs) {
        if (g.l > r || g.r < l || g.top > b || q.base + 1 < t) continue;
        hit += (Math.min(r, g.r) - Math.max(l, g.l)) * (Math.min(b, q.base + 1) - Math.max(t, g.top));
      }
    }
    return hit;
  }
  // Nearby spots, nearest first: straight up, then off to either side
  const BUB_TRIES = (() => {
    const o = [];
    for (let dy = 12; dy >= -40; dy -= 2) for (let k = -6; k <= 6; k++) o.push([k, dy]);
    return o.sort((a, b) => Math.abs(a[0]) * 14 + Math.abs(a[1]) * (a[1] > 0 ? 3 : 1) - (Math.abs(b[0]) * 14 + Math.abs(b[1]) * (b[1] > 0 ? 3 : 1)));
  })();
  function bubbleSpot(hx, hy, w) {
    const y0 = hy - HEAD_R - 5;
    const lim = [VX + w / 2 + 4, VX + W - w / 2 - 4];
    // k counts steps sideways; past +-1 it clears his head
    const at = ([k, dy]) => {
      const dx = k === 0 ? 0 : Math.sign(k) * (Math.abs(k) === 1 ? w / 4 : w / 2 + HEAD_W + 3 + (Math.abs(k) - 2) * 10);
      return [clamp(hx + dx * s.dir, lim[0], lim[1]), y0 + dy];
    };
    const cost = (o) => {
      const [x, y] = at(o);
      // Beside his head is only clear if it misses the head too
      if (o[1] > 0 && Math.abs(x - hx) < w / 2 + HEAD_W + 2) return Infinity;
      return textIn(x - w / 2 - 2, x + w / 2 + 2, y - 9, y + 2);
    };
    if (s.bubOff && (s.t < s.bubNext || cost(s.bubOff) === 0)) return at(s.bubOff);
    s.bubNext = s.t + 0.2; // nowhere clear: look again shortly, not every frame
    let best = BUB_TRIES[0], bc = Infinity;
    for (const o of BUB_TRIES) {
      const c = cost(o);
      if (c === 0) { best = o; bc = 0; break; }
      if (c < bc - 1) { best = o; bc = c; }
    }
    s.bubOff = best;
    return at(best);
  }

  function textAt(x, y, p) {
    const hw = HEAD_W - 0.5, hh = HEAD_R - 0.5;
    for (const q of plats) {
      if (q === p || q.base < y - hh || q.l > x + hw || q.r < x - hw) continue;
      for (const g of q.segs) if (g.l < x + hw && g.r > x - hw && g.top < y + hh) return true;
    }
    return false;
  }
  // Standing or walking, a lean or a head tilt mustn't put his big head into
  // the line above: he straightens up as far as he needs to instead
  function headClear(P) {
    const p = s.plat;
    if (!p || p.floor || s.rot) return;
    const lean = P.lean, h0 = P.head[0];
    for (const k of [1, 0.6, 0.3, 0]) {
      P.lean = lean * k;
      P.head[0] = h0 * k;
      const x = s.x + s.dir * (Math.sin(P.lean) * HEAD_Y + P.head[0]);
      const y = s.y + P.dy - Math.cos(P.lean) * HEAD_Y + P.head[1];
      if (!textAt(x, y, p)) return;
    }
  }

  // ---- Feet on the letters ----
  // The body follows the tallest letter near his middle. When he's walking
  // or standing, each foot finds the letter under it instead: the hips sit
  // over the lower one and the other knee bends to reach the taller letter,
  // so he doesn't hop up and down as tall letters pass under him.
  const IK_MODES = ["walk", "idle", "skid", "slide", "crouch", "stumble"];
  function footIK(P, low) {
    const p = s.plat, dt = clamp(s.t - s.ikT, 0, 0.1);
    s.ikT = s.t;
    if (!p || p.floor || !IK_MODES.includes(s.mode) || s.rot) { s.ikG = null; return; }
    const G = s.y + LEG, feet = []; // where the old pose puts his lowest point
    // Letter tops step up and down at their edges. Each foot's ground height
    // follows the letter under it on a critically damped spring, starting
    // from rest, or the knee snaps as a foot crosses an edge.
    const fresh = !s.ikG, W = 22;
    if (fresh) { s.ikG = [0, 0]; s.ikV = [0, 0]; }
    let H = -Infinity;
    P.legs.forEach(([th, b], i) => {
      const kx = THIGH * Math.sin(th), ky = THIGH * Math.cos(th);
      const fx = kx + SHIN * Math.sin(th - b), fy = ky + SHIN * Math.cos(th - b);
      const g = surface(p, s.x + s.dir * fx, 2);
      if (fresh) s.ikG[i] = g;
      else {
        for (let n = Math.ceil(dt * 120), h = dt / n; n--; ) { // small steps stay stable at low frame rates
          s.ikV[i] += (W * W * (g - s.ikG[i]) - 2 * W * s.ikV[i]) * h;
          s.ikG[i] += s.ikV[i] * h;
        }
      }
      // How much lower (+) or higher (-) the letter under this foot is. Only a
      // little lower: he shouldn't sink into a period or the gap between words.
      const d = clamp(s.ikG[i] - G, -6, 2);
      // 1 when the foot is on the ground, 0 when it's up, blended in between
      const w = clamp((fy - (low - 2.5)) / 1.5, 0, 1);
      H = Math.max(H, d - (1 - w) * 8); // the hips follow the feet on the ground
      feet.push([fx, fy, d, w]);
    });
    // Kept as a height on the page, so the hips glide even when the letter
    // under his middle (which the body follows) steps up or down
    const A = G + clamp(H, -6, 2);
    s.ikH = fresh ? A : s.ikH + (A - s.ikH) * Math.min(1, dt * 14);
    const h = clamp(s.ikH - G, -8, 8);
    P.dy += h;
    feet.forEach(([fx, fy, d, w], i) => {
      const gy = low + d - h; // that letter's top, in his hip frame
      const up = Math.min(fy, gy - 0.5); // swinging feet clear the letters
      const ty = up + (fy + d - h - up) * w;
      if (Math.abs(ty - fy) < 0.05) return;
      const [a, f] = reach(0, 0, fx, ty, THIGH, SHIN, false);
      P.legs[i] = [a, -f];
    });
  }

  // ---- Gait: feet that stay put on the letters ----
  // Walking, each foot plants on a letter and stays exactly there while the
  // body passes over it, then lifts, arcs over the letters and comes down a
  // stride ahead. The hips ride as high as the planted feet allow, so they
  // dip as the legs spread and rise as he passes over a foot, and climb over
  // capitals and ascenders on their own. Standing after a walk, both feet
  // stay where they landed.
  const GAIT = {
    // Short steps for his short legs, so he walks tall rather than in a crouch
    // slack: how far a planted leg's tip may sit above the letter (a heel
    // lifting). The 2px round-capped line still meets the letter, and a leg
    // that straight reads as walking tall; without it, the hips riding even
    // half a pixel low shows as a deeply bent knee on legs this short.
    walk: { len: 19, duty: 0.6, lift: 2.9, reach: 0.998, slack: 0.6, dip: 0.6 },
    run: { len: 34, duty: 0.38, lift: 3.5, reach: 0.996, slack: 0.8, dip: 0.95 },
  };
  const PLANTED = ["stand", "look", "wave", "scratch", "shell", "present", "read", "sneeze", "peek", "point", "yawn", "pet"];
  const gaitOn = () => s.plat && !s.rot && (s.mode === "walk" || (s.mode === "idle" && PLANTED.includes(s.kind)));
  // A spot for a foot near x: on a letter rather than in the gap between
  // words, and at the line's usual letter height rather than on top of an
  // ascender or capital. His legs are short, so even a 3px step bends a knee
  // a long way; with both feet at one height he walks tall.
  function footing(p, x, ref, match) {
    if (p.floor) return [x, p.y];
    let best = null;
    // Walking: the line's usual height. Settling: level with the other foot.
    const lvl = match && ref != null ? ref : p.xh ?? ref, reachX = match ? 7 : 4; // walking: stay near the stride
    for (const g of p.segs) {
      if (g.r < x - reachX || g.l > x + reachX) continue;
      // Where it's nearest, or the middle of the letter (clear of a taller neighbour)
      for (const cx of g.r - g.l < 1.6 ? [(g.l + g.r) / 2] : [clamp(x, g.l + 0.8, g.r - 0.8), (g.l + g.r) / 2]) {
        const cost = Math.abs(cx - x) + (lvl == null ? 0 : Math.abs(surface(p, cx, 1) - lvl) * 2.5);
        if (!best || cost < best[1]) best = [cx, cost];
      }
    }
    const fx = best ? best[0] : x;
    return [fx, surface(p, fx, 1)];
  }
  function gaitSpeed() { return escape && s.run ? RUN * 1.45 : (s.intent === "mortar" ? WALK * 1.8 : s.run ? RUN : WALK) * (0.72 + 0.4 * s.energy); }
  function gaitStart() {
    const P = s.lastP && s.t - s.lastPT < 0.2 ? s.lastP : null;
    const feet = [0, 1].map((i) => {
      let x = s.x + s.dir * (i ? -1.2 : 1.2);
      if (P && P.ground !== false) {
        const [th, b] = P.legs[i];
        x = s.x + s.dir * (THIGH * Math.sin(th) + SHIN * Math.sin(th - b));
      }
      return { x, y: surface(s.plat, x, 1), up: false };
    });
    s.gt = { feet, ph: 0, dir: s.dir, plat: s.plat, walking: false, hy: s.y + (P ? P.dy : 0), hv: 0 };
  }
  // Out fast, in fast: no hanging in the air before the heel comes down. The
  // foot comes up early, as the knee bends to swing it through, and reaches
  // forward on the way down.
  const swingEase = (k) => 0.45 * k + 0.55 * smooth(k);
  const swingUp = (k) => Math.sin(Math.PI * k) * (1.25 - 0.5 * k); // peaks a little before halfway
  function liftFoot(f, ph, len, duty, ref) {
    // Lands as this foot's phase comes round to 0, half a stance ahead of the hips
    const tx = s.x + s.dir * ((1 - ph) * len + (duty * len) / 2);
    let [x, y] = footing(s.plat, clamp(tx, s.plat.l + 1, s.plat.r - 1), ref);
    // Not just past the edge of a taller letter: the foot would have to hover
    // over it and then drop. Land on it, or a little further on, instead.
    const tall = (x, y) => surface(s.plat, x - s.dir * 1.6, 1.4) < y - 1.6;
    if (tall(x, y)) {
      let best = null;
      for (const d of [-3, -2.2, -1.4, -0.6, 0.6, 1.4, 2.2, 3]) {
        const cx = clamp(tx + d, s.plat.l + 1, s.plat.r - 1), c = [cx, surface(s.plat, cx, 1)];
        if (!tall(c[0], c[1]) && (!best || Math.abs(c[0] - tx) + Math.abs(c[1] - y) < Math.abs(best[0] - tx) + Math.abs(best[1] - y))) best = c;
      }
      if (best) [x, y] = best;
    }
    // High enough to step over the tallest letter on the way, planned now so
    // the foot rises smoothly rather than jumping as it meets a capital
    let lift = s.run ? GAIT.run.lift : GAIT.walk.lift;
    for (let i = 1; i < 12; i++) {
      const k = i / 12, e = swingEase(k), up = swingUp(k);
      const top = surface(s.plat, f.x + (x - f.x) * e, 1.2) - 0.8, base = f.y + (y - f.y) * e;
      if (base > top && up > 0.6) lift = Math.max(lift, (base - top) / up); // mid-swing only; near the ends the clamp below eases it over
    }
    Object.assign(f, { up: true, fx: f.x, fy: f.y, tx: x, ty: y, s0: ph, k: 0, lift: Math.min(lift, 5), py: f.y });
  }
  function gaitStep(dt) {
    if (!gaitOn()) { s.gt = null; return; }
    if (!s.gt || s.gt.plat !== s.plat) gaitStart();
    const g = s.gt, p = s.plat, walking = s.mode === "walk";
    const cfg = s.run ? GAIT.run : GAIT.walk, speed = gaitSpeed();
    const len = cfg.len * Math.sqrt(speed / (s.run ? RUN : WALK)), duty = cfg.duty;
    if (walking) {
      if (!g.walking || g.dir !== s.dir) {
        // First step: the foot further back swings through to land ahead,
        // while the other one takes his weight from under the hips
        g.walking = true;
        g.dir = s.dir;
        const back = (g.feet[0].x - g.feet[1].x) * s.dir < 0 ? 0 : 1;
        g.ph = (0.8 - back * 0.5 + 1) % 1;
        g.feet.forEach((f) => { f.up = false; });
        liftFoot(g.feet[back], 0.8, len, duty, g.feet[1 - back].y);
      }
      const prev = g.ph;
      g.ph = (g.ph + (speed * dt) / len) % 1;
      g.feet.forEach((f, i) => {
        const a = (prev + i * 0.5) % 1, b = (g.ph + i * 0.5) % 1;
        const other = g.feet[1 - i];
        if (f.up) {
          if (b < a) { Object.assign(f, { up: false, x: f.tx, y: f.ty }); g.landT = 0; return; } // came round: down
          f.k = clamp((b - f.s0) / (1 - f.s0), 0, 1);
        } else if (a < duty && b >= duty) liftFoot(f, b, len, duty, other.y);
      });
    } else {
      // Stopped: a foot still in the air comes down beside the other one,
      // then a foot left out wide shuffles in under him, so he stands up
      // straight instead of on bent knees
      if (g.walking) { g.restT = 0; g.shuffles = 0; }
      g.walking = false;
      g.restT = (g.restT || 0) + dt;
      if (g.restT > 0.12 && (g.shuffles || 0) < 2 && !g.feet[0].up && !g.feet[1].up) {
        const far = Math.abs(g.feet[0].x - s.x) > Math.abs(g.feet[1].x - s.x) ? 0 : 1;
        const f = g.feet[far], o = g.feet[1 - far];
        if (Math.abs(f.x - s.x) > 3.2 || Math.abs(f.y - o.y) > 1.5) {
          g.shuffles = (g.shuffles || 0) + 1;
          const side = -Math.sign(o.x - s.x) || Math.sign(f.x - s.x) || 1;
          const [x, y] = footing(p, clamp(s.x + side * 1.8, p.l + 1, p.r - 1), o.y, true);
          Object.assign(f, { up: true, settle: true, fx: f.x, fy: f.y, tx: x, ty: y, s0: 0, k: 0, py: f.y });
          g.restT = 0;
        }
      }
      g.feet.forEach((f, i) => {
        if (!f.up) return;
        if (!f.settle) {
          const o = g.feet[1 - i], side = Math.sign((f.x - o.x) * s.dir) || -1;
          const [x, y] = footing(p, clamp(s.x + s.dir * side * 2, p.l + 1, p.r - 1), o.y, true);
          Object.assign(f, { settle: true, fx: f.x, fy: f.y, tx: x, ty: y, s0: 0, k: 0, py: f.y });
        }
        f.k = Math.min(1, f.k + dt / 0.16);
        if (f.k >= 1) Object.assign(f, { up: false, settle: false, x: f.tx, y: f.ty });
      });
    }
    // Swinging feet: an arc that always clears the letters under it
    for (const f of g.feet) {
      if (!f.up) continue;
      const e = f.settle ? smooth(f.k) : swingEase(f.k);
      f.x = f.fx + (f.tx - f.fx) * e;
      const up = f.settle ? Math.sin(Math.PI * f.k) : swingUp(f.k);
      let y = Math.min(f.fy + (f.ty - f.fy) * e - (f.settle ? 1.5 : f.lift ?? cfg.lift) * up, surface(p, f.x, 1) - 0.8);
      // Once past a tall letter, come down off it smoothly rather than drop
      if (f.py != null && y > f.py + 80 * dt && f.k < 0.98) y = f.py + 80 * dt;
      // and rise to clear one smoothly too, unless it would mean going through it
      const floorY = surface(p, f.x, 1) - 0.8;
      if (f.py != null && y < f.py - 90 * dt && f.py - 90 * dt <= floorY) y = f.py - 90 * dt;
      f.y = f.py = y;
    }
    // Hips: as high as the planted feet let them, on a spring so they glide,
    // but never so high that a planted foot leaves the letter
    const sl = walking ? cfg.slack : 0.4;
    const R = LEG * (walking ? cfg.reach : 0.999) + sl, Rmax = LEG * 0.9992 + sl;
    let want = -Infinity, need = -Infinity;
    for (const f of g.feet) {
      if (f.up) {
        // Settling toward where a swinging foot will land, before it lands:
        // from where the hips will be then, eased in over the second half
        if (f.k > 0.6) {
          const dx = f.settle ? f.tx - s.x : f.tx - (s.x + s.dir * len * (1 - f.s0) * (1 - f.k));
          const h = f.ty - Math.sqrt(Math.max(0, R * R - dx * dx));
          const w = smooth(clamp((f.k - 0.6) / 0.3, 0, 1));
          want = Math.max(want, h > g.hy ? g.hy + (h - g.hy) * w : h);
        }
        continue;
      }
      const dx = f.x - s.x;
      want = Math.max(want, f.y - Math.sqrt(Math.max(0, R * R - dx * dx)));
      need = Math.max(need, f.y - Math.sqrt(Math.max(0, Rmax * Rmax - dx * dx)));
    }
    if (want === -Infinity) want = g.hy - (s.run ? 1.2 : 0); // both feet up mid-stride
    // Just after each heel strike the body sinks a little onto the new leg,
    // its knee giving, then rises over it
    if (walking) {
      g.landT = (g.landT ?? 1) + dt;
      // On a sprint, finish absorbing the impact before the toe pushes off.
      const dipTime = s.run ? duty * len / speed : 0.24;
      want += cfg.dip * Math.sin(Math.PI * clamp(g.landT / dipTime, 0, 1));
    }
    const W = s.run ? 65 : 45;
    for (let n = Math.ceil(dt * 120), h = dt / Math.max(1, n); n-- > 0; ) {
      g.hv += (W * W * (want - g.hy) - 2 * W * g.hv) * h;
      g.hy += g.hv * h;
    }
    if (g.hy < need) { g.hy = need; g.hv = Math.max(0, g.hv); }
  }
  // Legs (and walking arms) from the gait, in his hip frame
  function gaitPose(P) {
    const g = s.gt;
    if (!g || !gaitOn() || g.plat !== s.plat) return false;
    P.dy = g.hy - s.y;
    const lx = g.feet.map((f) => (f.x - s.x) * s.dir);
    const Lm = THIGH + SHIN - 0.02;
    g.feet.forEach((f, i) => {
      // Out of reach by a hair (the heel lifting): the tip rises straight up
      // rather than sliding along the letter
      const ly = Math.min(f.y - g.hy, Math.sqrt(Math.max(0, Lm * Lm - lx[i] * lx[i])));
      const [a, b] = reach(0, 0, lx[i], ly, THIGH, SHIN, false);
      P.legs[i] = [a, -b];
    });
    if (s.mode === "walk") {
      // Each arm swings with the opposite leg
      const sw = (i) => clamp(lx[1 - i] / LEG, -1, 1);
      P.arms = s.run
        ? [[sw(0) * 1.3, 1.5], [sw(1) * 1.3, 1.5]]
        : [[sw(0) * 1.3, 0.2 + 0.45 * Math.max(0, sw(0))], [sw(1) * 1.3, 0.2 + 0.45 * Math.max(0, sw(1))]];
    }
    return true;
  }

  // ---- Easing between poses ----
  // A new mode starts from the pose he was just in rather than snapping
  const BLEND = 0.14;
  function blendPose(P) {
    const B = s.blend;
    if (!B || s.modeT >= BLEND || s.rot || ["tele", "boxed", "spring", "cartwheel"].includes(s.mode)) return;
    const k = smooth(s.modeT / BLEND);
    P.legs = mix(B.legs, P.legs, k);
    P.arms = mix(B.arms, P.arms, k);
    P.lean = B.lean + (P.lean - B.lean) * k;
    P.head = [B.head[0] + (P.head[0] - B.head[0]) * k, B.head[1] + (P.head[1] - B.head[1]) * k];
    P.dy = B.dy + (P.dy - B.dy) * k;
    const bl = B.lift || [0, 0], pl = P.lift || [0, 0];
    P.lift = pl.map((l, i) => bl[i] + (l - bl[i]) * k);
  }

  // ---- Face photos ----
  // Cut-out photos of Matthew's head, made with faces.py at the exact pixel
  // size the head is drawn at on 1x, 1.5x, 2x and 3x screens. A mood without
  // its own photo uses the neutral one; until that loads he has the drawn face.
  const FACE_MOODS = ["neutral"]; // add "panic", "closed", "worried", "down" as photos arrive
  const FACE_D = [1, 1.5, 2, 3];
  const faceCache = {};
  function faceFor(m) {
    const d = FACE_D.find((x) => x >= dpr - 0.01) || 3; // the next size up for this screen
    const key = m + "@" + d;
    let im = faceCache[key];
    if (!im) {
      im = faceCache[key] = new Image();
      im.decoding = "async";
      im.d = d;
      im.src = `faces/${m}@${d}x.webp?v=3`;
    }
    return im;
  }
  faceFor("neutral"); // start loading now
  const ready = (im) => im && im.complete && im.naturalWidth > 0;
  function faceImg() {
    let m = "neutral";
    if (s.mode === "held" && s.heldT < 2.6) m = "panic";
    else if (s.sleep || s.blinkT < 0 || s.mode === "dizzy" || s.mode === "held" || (s.mode === "idle" && s.kind === "sneeze" && s.modeT > 0.9)) m = "closed";
    else if (s.mode === "stumble" || s.mode === "tumble" || (s.mode === "idle" && s.kind === "teeter")) m = "worried";
    else if (s.mode === "idle" && (s.kind === "read" || s.kind === "peek")) m = "down";
    const im = FACE_MOODS.includes(m) ? faceFor(m) : null, n = faceFor("neutral");
    return ready(im) ? im : ready(n) ? n : null;
  }

  // The head photo, centred on (hx, hy) in his own frame. Upright, with an
  // image made for this screen, it goes down pixel for pixel on the screen's
  // own grid, so nothing resamples (and softens) it. Tilted, it's scaled
  // with the browser's best smoothing.
  function drawFace(im, hx, hy) {
    const w = im.naturalWidth, h = im.naturalHeight;
    if (!s.rot && !s.gaze && s.mode !== "tele" && Math.abs(im.d - dpr) < 0.01) {
      const c = ctx.getTransform().transformPoint(new DOMPoint(hx, hy));
      const left = Math.round(c.x - w / 2), top = Math.round(c.y - h / 2);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (s.dir < 0) { ctx.translate(left + w, top); ctx.scale(-1, 1); ctx.drawImage(im, 0, 0); }
      else ctx.drawImage(im, left, top);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im, hx - w / im.d / 2, hy - h / im.d / 2, w / im.d, h / im.d);
    ctx.restore();
  }

  // A little yellow hard hat: drops on, sits a while, lifts off
  function drawHat(hx, hy) {
    if (s.t < s.hatT || s.t > s.hatEnd + 0.45) return;
    const on = clamp((s.t - s.hatT) / 0.3, 0, 1), off = clamp((s.t - s.hatEnd) / 0.45, 0, 1);
    const y = hy - HEAD_R + 2.5 - 12 * (1 - on) ** 2 - 12 * off * off;
    ctx.save();
    ctx.globalAlpha = Math.min(on * 2, 1 - off);
    ctx.lineWidth = 1;
    ctx.fillStyle = "#f6c90e";
    ctx.beginPath();
    ctx.ellipse(hx + 0.3, y, 6.2, 5.2, 0, Math.PI, 0); // dome
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(hx + 0.3, y - 5.2); // ridge
    ctx.lineTo(hx + 0.3, y - 1);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(hx - 7.5, y - 0.6, 16.5, 2, 1); // brim, longer at the front
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Things in his hands, drawn in his own frame (feet at y = foot)
  function drawProps(P, shx, shy, foot) {
    const [u, f] = P.arms[0];
    const hx = shx + UPPER * Math.sin(u) + FORE * Math.sin(u + f), hy = shy + UPPER * Math.cos(u) + FORE * Math.cos(u + f);
    if (s.mode === "idle" && s.kind === "shell") {
      // A cowrie: a pale oval with a toothy slit
      ctx.save();
      ctx.lineWidth = 0.8;
      ctx.fillStyle = "#f4ead8";
      ctx.beginPath();
      ctx.ellipse(hx + 0.5, hy - 2.2, 2.6, 1.9, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(hx - 1.4, hy - 1.6);
      ctx.lineTo(hx + 2.2, hy - 2.6);
      ctx.stroke();
      ctx.restore();
    } else if (s.mode === "idle" && s.kind === "detect" && s.modeT < 3.25) {
      // Shaft from his hand down to a coil skimming the letters
      const dx = 15 + 3.5 * Math.sin(s.modeT * 3.4), dy = foot - 1.5;
      ctx.save();
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(hx - 2, hy - 1.5);
      ctx.lineTo(dx, dy);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.fillStyle = "#9aa3ad";
      ctx.beginPath();
      ctx.ellipse(dx + 0.5, dy, 3.4, 1.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (s.mode === "sit" && s.fishing) {
      // Rod out over the edge, line down to a bobber
      const tx = hx + 15, ty = hy - 11, by = ty + 26 + 1.2 * Math.sin(s.t * 2.3);
      ctx.save();
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(hx - 3, hy + 2);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + 0.4 * Math.sin(s.t * 1.3), by - 1.5);
      ctx.stroke();
      ctx.lineWidth = 0.8;
      ctx.fillStyle = "#e3342a";
      ctx.beginPath();
      ctx.arc(tx + 0.4 * Math.sin(s.t * 1.3), by, 1.6, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(tx + 0.4 * Math.sin(s.t * 1.3), by, 1.6, 0, Math.PI);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tx + 0.4 * Math.sin(s.t * 1.3), by, 1.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---- Drawing ----
  function clipToBox() {
    if (!lidOpen()) return;
    const g = boxGeom();
    ctx.beginPath();
    ctx.rect(0, 0, W, g.top - VY);
    ctx.clip();
  }

  function drawSpring() {
    if (spring.L < 0.5 && s.mode !== "spring") return;
    const g = boxGeom();
    const x = g.cx - VX, base = g.top + 36 - VY, top = base - spring.L;
    const sway = s.mode === "spring" ? 0 : Math.sin(s.t * 24) * Math.min(4, Math.abs(spring.v) * 0.02 + (spring.hold > 0 ? 1.5 : 0));
    ctx.save();
    clipToBox();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.25;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    const N = 14;
    for (let i = 0; i <= N; i++) {
      const k = i / N;
      const zig = i === 0 || i === N ? 0 : i % 2 ? 2.5 : -2.5;
      const px = x + zig + sway * k, py = base - spring.L * k;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.moveTo(x + sway - 3.5, top);
    ctx.lineTo(x + sway + 3.5, top);
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    place();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, CH);
    drawSpring();
    drawMortar();
    if (s.mode !== "boxed" && s.mode !== "loaded") { drawHookBehind(); drawGuy(); drawHookFront(); }
    drawParts();
  }

  function drawGuy() {
    const P = pose();
    s.lastP = P;
    s.lastPT = s.t;
    const ox = s.x - VX, oy = s.y - VY + P.dy;

    ctx.save();
    // Hide whatever part of him is still inside the box
    const g = boxGeom();
    if (Math.abs(s.x - g.cx) < 18 && s.y + LEG > g.top) clipToBox();
    if (s.target === "mortar" || s.mortarT > 0) {
      const mg = mortarGeom();
      if (Math.abs(s.x - mg.mx) < 14) {
        ctx.beginPath();
        ctx.rect(0, 0, W, mg.my - VY);
        ctx.clip();
      }
    }
    ctx.translate(ox, oy);
    if (s.mode === "tele") {
      const k = clamp(s.modeT / TELE, 0, 1), f = LEG - P.dy; // f: his feet
      // A thin beam that fades as he appears
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, f - 60 * (1 - k * 0.5));
      ctx.lineTo(0, f);
      ctx.stroke();
      ctx.restore();
      const e = 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // overshoots a touch, then settles
      ctx.translate(0, f);
      ctx.scale(0.25 + 0.75 * k, Math.max(0.01, e));
      ctx.translate(0, -f);
    }
    ctx.rotate(s.rot);
    ctx.scale(s.dir, 1);
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 2;
    ctx.lineCap = ctx.lineJoin = "round";

    if (s.mode === "jet") drawJet();
    const { wx, wy, sl, cl, ox: spineX, oy: spineY } = spine(P);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    if (P.bend) ctx.lineTo(wx, wy);
    ctx.lineTo(spineX + sl * NECK, spineY - cl * NECK);
    for (const [th, b] of P.legs) {
      const kx = THIGH * Math.sin(th), ky = THIGH * Math.cos(th);
      ctx.moveTo(0, 0);
      ctx.lineTo(kx, ky);
      ctx.lineTo(kx + SHIN * Math.sin(th - b), ky + SHIN * Math.cos(th - b));
    }
    ctx.stroke();

    // Arms go behind the big head, except when his hands are meant to be at
    // it (scratching, chin in hand), swinging from the cursor, or working the
    // hook. Climbing, a high hand's arm starts higher up, out of sight.
    const shx = spineX + sl * SHOULDER, shy = spineY - cl * SHOULDER;
    const root = (i) => { const l = (P.lift && P.lift[i]) || 0; return [shx + sl * l, shy - cl * l]; };
    const arms = () => {
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [i, [u, f]] of P.arms.entries()) {
        const [rx, ry] = root(i), ex = rx + UPPER * Math.sin(u), ey = ry + UPPER * Math.cos(u);
        ctx.moveTo(rx, ry);
        ctx.lineTo(ex, ey);
        ctx.lineTo(ex + FORE * Math.sin(u + f), ey + FORE * Math.cos(u + f));
      }
      ctx.stroke();
    };
    const gripping = s.mode === "hang" || (s.mode === "hook" && s.hk && s.hk.ph !== "rope") || (s.mode === "idle" && ["scratch", "read", "sneeze"].includes(s.kind));
    if (!gripping) arms();

    const hx = spineX + sl * HEAD_Y + P.head[0], hy = spineY - cl * HEAD_Y + P.head[1];
    const photo = faceImg();
    // The head tips a little toward whatever he's watching, about the chin
    ctx.save();
    if (P.tuck) {
      const nx = sl * NECK, ny = -cl * NECK;
      ctx.translate(nx, ny);
      ctx.rotate(P.tuck);
      ctx.translate(-nx, -ny);
    }
    if (s.gaze) {
      const cy = hy + HEAD_R * 0.8;
      ctx.translate(hx, cy);
      ctx.rotate(s.gaze);
      ctx.translate(-hx, -cy);
    }
    if (photo) drawFace(photo, hx, hy);
    else {
      ctx.beginPath();
      ctx.arc(hx, hy + 2, HEAD_R - 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawHat(hx, hy);
    ctx.restore();

    if (gripping) arms();
    drawProps(P, shx, shy, LEG - P.dy);
    // Where his hands are on the page (the hook's rope runs from them)
    const m0 = ctx.getTransform();
    s.hands = P.arms.map(([u, f], i) => {
      const [rx, ry] = root(i), ex = rx + UPPER * Math.sin(u), ey = ry + UPPER * Math.cos(u);
      const q = m0.transformPoint(new DOMPoint(ex + FORE * Math.sin(u + f), ey + FORE * Math.cos(u + f)));
      return [q.x / dpr + VX, q.y / dpr + VY];
    });

    const m = ctx.getTransform();
    const hs = m.transformPoint(new DOMPoint(hx, hy));
    const headX = hs.x / dpr, headY = hs.y / dpr;

    // Drawn face, until the photo has loaded
    if (!photo) {
      const panic = s.mode === "held" && s.heldT < 2.6;
      let ex = 1.6, ey = -0.2;
      if (panic) { ex = 1.1; ey = -0.8; }
      else if (s.mode === "held") { ex = 0.8; ey = 0.6; }
      else if (s.mode === "idle" && (s.kind === "read" || s.kind === "peek")) { ex = 1.3; ey = 1.2; }
      else if (s.mode === "stumble" || (s.mode === "idle" && s.kind === "teeter")) { ex = 1.1; ey = -0.8; }
      else if (ptr.sx != null && s.t - s.lastMove < 4) {
        const dx = ptr.sx + scrollX - (headX + VX), dy = ptr.sy + scrollY - (headY + VY), d = Math.hypot(dx, dy);
        if (d < 260 && d > 1) {
          const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
          ex = ((dx * c - dy * sn) / d) * 1.7 * s.dir;
          ey = ((dx * sn + dy * c) / d) * 1.7;
        }
      } else if (s.mode === "idle" && s.kind === "look") {
        ex = 1.7 * Math.sin(s.modeT * 2.2);
      }
      // Two eyes, shifted together toward where he's looking
      const gx = hx + ex * 0.7, gy = hy + ey * 0.7;
      if (panic) {
        ctx.lineWidth = 0.9;
        for (const o of [-1.6, 1.6]) {
          ctx.beginPath();
          ctx.arc(gx + o, gy, 1.2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(gx + o, gy, 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(hx + ex * 0.4, hy + 2.5, 0.9, 1.1 + 0.3 * Math.sin(s.t * 30), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.sleep || s.blinkT < 0 || s.mode === "dizzy" || s.mode === "held" || (s.mode === "idle" && s.kind === "sneeze" && s.modeT > 0.9)) {
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const o of [-1.5, 1.5]) {
          ctx.moveTo(gx + o - 0.8, gy);
          ctx.lineTo(gx + o + 0.8, gy);
        }
        ctx.stroke();
      } else {
        for (const o of [-1.5, 1.5]) {
          ctx.beginPath();
          ctx.arc(gx + o, gy, 0.85, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.textAlign = "center";
    if (s.bubble) {
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      const w = ctx.measureText(s.bubble).width;
      const [bx, by] = bubbleSpot(headX + VX, headY + VY, w);
      // On paper-coloured ground, so it reads even if it has to sit over text
      ctx.fillStyle = paper;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(bx - VX - w / 2 - 3, by - VY - 10, w + 6, 14, 4);
      else ctx.rect(bx - VX - w / 2 - 3, by - VY - 10, w + 6, 14);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.fillText(s.bubble, bx - VX, by - VY);
    }
    if (s.sleep) {
      for (let i = 0; i < 3; i++) {
        const ph = (s.t * 0.5 + i / 3) % 1;
        ctx.globalAlpha = Math.sin(Math.PI * ph);
        ctx.font = `500 ${7 + ph * 4}px Inter, system-ui, sans-serif`;
        ctx.fillText("z", headX + HEAD_R + 2 + ph * 8, headY - HEAD_R - 1 - ph * 16);
      }
      ctx.globalAlpha = 1;
    }
    if (s.mode === "dizzy") {
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const a = s.t * 6 + (i * Math.PI * 2) / 3;
        const x = headX + Math.cos(a) * (HEAD_R + 3), y = headY - HEAD_R - 2 + Math.sin(a) * 2.5;
        ctx.beginPath();
        ctx.moveTo(x - 1.5, y); ctx.lineTo(x + 1.5, y);
        ctx.moveTo(x, y - 1.5); ctx.lineTo(x, y + 1.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawParts() {
    if (!parts.length) return;
    ctx.save();
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    for (const q of parts) {
      const k = q.life / q.max, x = q.x - VX, y = q.y - VY;
      ctx.globalAlpha = k;
      ctx.beginPath();
      if (q.kind === "sweat" || q.kind === "dirt") { ctx.arc(x, y, q.kind === "dirt" ? 0.9 : 1.2, 0, Math.PI * 2); ctx.fill(); }
      else if (q.kind === "coin") {
        ctx.globalAlpha = Math.min(1, k * 3);
        ctx.ellipse(x, y, 2.4 * Math.abs(Math.cos(q.life * 14)) + 0.4, 2.4, 0, 0, Math.PI * 2); // spinning
        ctx.fillStyle = "#e6b422";
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = ink;
      }
      else if (q.kind === "dash") {
        ctx.moveTo(x, y);
        ctx.lineTo(x - q.dir * 8 * k, y);
        ctx.stroke();
      }
      else if (q.kind === "heart") {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.font = "600 9px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#e0245e";
        ctx.fillText("\u2665", x, y);
        ctx.fillStyle = ink;
      }
      else if (q.kind === "spark") {
        const r = 1 + 1.6 * k;
        ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
        ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
        ctx.stroke();
      }
      else { ctx.arc(x, y, 1 + (1 - k) * 2.5, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.restore();
  }

  // ---- Frame loop that sleeps when nothing is moving ----
  // stop: he's in the box and the box, spring and mortar are at rest
  // slow: he's asleep (only the z's drift), ~9 fps
  // full: everything else, and briefly after any scroll, resize or input
  let last = performance.now(), running = false, wokeAt = 0;
  function wake() {
    wokeAt = performance.now();
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  function pace() {
    if (performance.now() - wokeAt < 600) return "full";
    if (
      s.mode === "boxed" && !busy && !lidOpen() && !parts.length &&
      spring.L < 0.5 && Math.abs(spring.v) < 1 &&
      mortar.recoil === 0 && mortar.tilt === REST_TILT && mortar.y === floor.y
    ) return "stop";
    if (s.mode === "sit" && s.sleep && !parts.length && !s.follow) return "slow";
    return "full";
  }
  function frame(now) {
    step(Math.min(s.mode === "sit" ? 0.15 : 0.05, (now - last) / 1000));
    last = now;
    draw();
    const p = pace();
    if (p === "stop") { running = false; return; }
    if (p === "slow") setTimeout(() => requestAnimationFrame(frame), 110);
    else requestAnimationFrame(frame);
  }
  wake();

  // ---- Layout tracking ----
  addEventListener("resize", () => { resize(); measure(); });
  addEventListener("scroll", () => {
    // How fast the page is being flung, for his balance
    const now = performance.now(), dt = Math.max(8, now - lastScrollT) / 1000;
    scrollV = scrollV * 0.5 + ((scrollY - lastScrollY) / dt) * 0.5;
    lastScrollY = scrollY;
    lastScrollT = now;
    wake();
  }, { passive: true }); // redraw at the new scroll position
  new ResizeObserver(() => measure()).observe(document.body);
  if (document.fonts) document.fonts.ready.then(measure);

  // ---- Input ----
  const ptr = { sx: null, sy: null, hist: [], downT: 0, downX: 0, downY: 0 };
  function pointerVelocity() {
    const now = performance.now();
    while (ptr.hist.length > 1 && now - ptr.hist[1].t >= 80) ptr.hist.shift();
    // Retain the sample just before the window, even after a long hold.
    const a = ptr.hist[0], last = ptr.hist[ptr.hist.length - 1];
    if (!a || now - last.t > 80) return { vx: 0, vy: 0 };
    const dt = clamp((now - a.t) / 1000, .012, .08);
    return { vx: (ptr.sx - a.x) / dt, vy: (ptr.sy - a.y) / dt };
  }

  function hit(cx, cy) {
    if (hiding || s.mode === "boxed" || s.mode === "loaded") return false;
    const dx = cx + scrollX - s.x, dy = cy + scrollY - s.y;
    const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
    const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
    // Keep the face grabbable even when the chest swings out past the hips.
    const q = s.mode === "tumble" ? s.tb.Q : s.loose ? s.rag : null;
    if (q) {
      const { ox, oy, sl, cl } = spine(q);
      if (Math.hypot(lx * s.dir - ox - sl * HEAD_Y, ly - oy + cl * HEAD_Y) < HEAD_R + 2) return true;
    }
    return Math.abs(lx) < 12 && ly > -23 && ly < 15;
  }

  let dragging = null, justDragged = false, hovering = false;
  const setCursor = (c) => { root.style.cursor = c; };
  function track(x, y) {
    ptr.sx = x;
    ptr.sy = y;
    s.lastMove = s.t;
    if (s.mode !== "boxed") wake(); // he watches the cursor and wakes up
  }

  function grab(x, y) {
    escape = null;
    startled = s.loose = false;
    s.impact = 0;
    s.tb = null;
    wake();
    track(x, y);
    setMode("held");
    s.plat = null;
    s.target = null;
    s.intent = null;
    s.goal = null;
    s.sleep = false;
    s.overBox = false;
    s.follow = false;
    s.w = 0;
    s.rot = Math.atan2(Math.sin(s.rot), Math.cos(s.rot));
    s.heldT = 0;
    s.sweatT = 0;
    s.limp = false;
    s.spin = 0;
    s.goingHome = false;
    if (spring.target > 0 && !spring.hold) spring.hold = 0.3;
    ptr.hist = [{ x, y, t: performance.now() }];
    ptr.downT = performance.now();
    ptr.downX = x;
    ptr.downY = y;
    say(pick(["AAAH!", "hey!!", "whoa!", "put me down!"]), 0.9);
    setCursor("grabbing");
  }
  function drag(x, y) {
    track(x, y);
    ptr.hist.push({ x, y, t: performance.now() });
  }
  function release() {
    const tap = performance.now() - ptr.downT < 200 && Math.hypot(ptr.sx - ptr.downX, ptr.sy - ptr.downY) < 5;
    fallFree();
    if (s.overBox) {
      // Dropped over the open box: straight in
      s.overBox = false;
      busy = true;
      s.x = boxGeom().cx;
      s.vx = s.vy = 0;
      s.target = "box";
    } else if (tap) { s.vx = 0; s.vy = -330; say(pick(["hey!", "!", "?"]), 0.7); }
    else {
      const { vx, vy } = pointerVelocity();
      s.vx = clamp(vx, -2500, 2500);
      s.vy = clamp(vy, -2500, 2500);
      const speed = Math.hypot(s.vx, s.vy);
      if (!reduce && speed >= HARD_THROW) thrown(speed);
      else if (s.limp) say("finally", 0.9);
    }
    dragging = null;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 0);
    setCursor(hovering ? "grab" : "");
  }

  addEventListener("pointerdown", (e) => {
    if (e.button === 0 && !hit(e.clientX, e.clientY) && s.mode !== "boxed") { clickAt = { x: e.clientX + scrollX, y: e.clientY + scrollY }; wake(); }
    if (e.pointerType === "touch" || e.button !== 0 || !hit(e.clientX, e.clientY)) return;
    e.preventDefault();
    e.stopPropagation();
    dragging = e.pointerId;
    grab(e.clientX, e.clientY);
  }, true);

  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    ptr.mouse = true;
    if (dragging === e.pointerId) { drag(e.clientX, e.clientY); return; }
    track(e.clientX, e.clientY);
    const h = hit(e.clientX, e.clientY);
    if (h !== hovering) { hovering = h; setCursor(h ? "grab" : ""); }
    ptr.link = e.target.closest && e.target.closest("main a, .now a, .links a");
  }, true);

  const end = (e) => {
    if (dragging !== e.pointerId) return;
    if (e.type === "pointerup" && (e.clientX !== ptr.sx || e.clientY !== ptr.sy)) drag(e.clientX, e.clientY);
    else if (e.type === "pointercancel") ptr.hist = [];
    release();
  };
  addEventListener("pointerup", end, true);
  addEventListener("pointercancel", end, true);

  // A drag that ends over a link shouldn't click it
  addEventListener("click", (e) => {
    if (justDragged) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // Click (or tap) a line of text to send him there
  addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || reduce || hit(e.clientX, e.clientY)) return;
    if (e.target.closest && e.target.closest("a, button, input, textarea, select, summary, label, .toybox")) return;
    if (String(getSelection())) return;
    const at = clickedLine(e.clientX + scrollX, e.clientY + scrollY);
    if (!at) return;
    if (at.x == null) return; // no room to stand there
    s.goal = { p: at.p, x: at.x, until: s.t + 40, steps: 0 };
    if (s.plat && chance(0.3)) say(pick(["on it", "ok!", "coming"]), 0.7);
    wake();
  });

  // Touch: only block scrolling while holding him
  addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (e.touches.length !== 1) return;
    ptr.mouse = false;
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
