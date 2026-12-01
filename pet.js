// A tiny stick figure who wanders along the bottom of the window.
// Grab him by the head to drag, swing, and throw him.
(() => {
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
  addEventListener("resize", resize);

  const LEG = 13, ARM = 9, HEAD = 15.5, SPEED = 26, GRAVITY = 2200;
  const floorY = () => H - 2 - LEG; // hip height when standing
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const s = {
    x: 40 + Math.random() * Math.max(0, W - 80),
    y: reduce ? floorY() : -40,
    vx: 0, vy: 0,
    dir: Math.random() < 0.5 ? -1 : 1,
    mode: reduce ? "idle" : "fall", // walk | idle | held | fall | land
    idleKind: "stand",
    t: 0, p: 0, timer: reduce ? Infinity : 2,
    rot: 0, w: 0, // body tilt and its angular velocity
  };

  function choose() {
    if (reduce) { s.mode = "idle"; s.idleKind = "stand"; s.timer = Infinity; return; }
    if (s.mode !== "walk" && Math.random() < 0.7) {
      s.mode = "walk";
      s.timer = 2 + Math.random() * 5;
      if (Math.random() < 0.4) s.dir *= -1;
    } else {
      s.mode = "idle";
      s.idleKind = Math.random() < 0.25 ? "wave" : "stand";
      s.timer = 1.2 + Math.random() * 3;
    }
  }

  // Pointer tracking for drag and throw velocity
  const ptr = { x: 0, y: 0, hist: [] };
  function pointerVelocity() {
    const now = performance.now();
    while (ptr.hist.length > 1 && now - ptr.hist[0].t > 80) ptr.hist.shift();
    const a = ptr.hist[0];
    const dt = (now - (a ? a.t : now)) / 1000;
    if (!a || dt <= 0.008) return { vx: 0, vy: 0 };
    return { vx: (ptr.x - a.x) / dt, vy: (ptr.y - a.y) / dt };
  }

  function step(dt) {
    s.t += dt;
    const fy = floorY();

    if (s.mode === "held") {
      const { vx } = pointerVelocity();
      const target = clamp(vx * 0.0015, -0.9, 0.9);
      s.w += ((target - s.rot) * 140 - s.w * 9) * dt;
      s.rot += s.w * dt;
      s.x = ptr.x - HEAD * Math.sin(s.rot);
      s.y = ptr.y + HEAD * Math.cos(s.rot);
      return;
    }

    if (s.mode === "fall") {
      s.vy += GRAVITY * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.w += (-s.rot * 80 - s.w * 6) * dt;
      s.rot += s.w * dt;
      if (s.x < 8) { s.x = 8; s.vx = Math.abs(s.vx) * 0.5; }
      if (s.x > W - 8) { s.x = W - 8; s.vx = -Math.abs(s.vx) * 0.5; }
      if (s.y < 22 && s.vy < 0) { s.y = 22; s.vy = -s.vy * 0.4; }
      if (s.y >= fy) {
        s.y = fy;
        if (s.vy > 900) { s.vy *= -0.3; s.vx *= 0.6; }
        else { s.vx = s.vy = s.rot = s.w = 0; s.mode = "land"; s.timer = 0.35; }
      }
      return;
    }

    s.y = fy;
    s.x = clamp(s.x, 12, W - 12);
    s.timer -= dt;
    if (s.mode === "walk") {
      s.x += s.dir * SPEED * dt;
      s.p += (Math.PI * SPEED * dt) / 11.3; // matches stride so feet don't slide
      if (s.x <= 12) { s.x = 12; s.dir = 1; }
      if (s.x >= W - 12) { s.x = W - 12; s.dir = -1; }
    }
    if (s.timer <= 0) choose();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const t = s.t;
    let legs = [0.12, -0.12], arms = [0.15, -0.15], hipDy = 0;

    switch (s.mode) {
      case "walk": {
        const a = Math.sin(s.p) * 0.45;
        legs = [a, -a];
        arms = [-a * 0.9, a * 0.9];
        hipDy = LEG * (1 - Math.cos(a));
        break;
      }
      case "idle": {
        const b = 0.03 * Math.sin(t * 2);
        arms = s.idleKind === "wave"
          ? [0.15, -(2.5 + 0.35 * Math.sin(t * 14))]
          : [0.15 + b, -0.15 - b];
        break;
      }
      case "held":
        legs = [0.25 + 0.35 * Math.sin(t * 16), -0.25 + 0.35 * Math.sin(t * 16 + Math.PI)];
        arms = [2.15 + 0.25 * Math.sin(t * 18), -2.15 - 0.25 * Math.sin(t * 18 + 1)];
        break;
      case "fall":
        legs = [0.35, -0.35];
        arms = [2.1, -2.1];
        break;
      case "land":
        legs = [0.7, -0.7];
        arms = [1, -1];
        hipDy = LEG * (1 - Math.cos(0.7));
        break;
    }

    ctx.save();
    ctx.translate(s.x, s.y + hipDy);
    ctx.rotate(s.rot);
    ctx.scale(s.dir, 1);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -11);
    for (const a of legs) { ctx.moveTo(0, 0); ctx.lineTo(LEG * Math.sin(a), LEG * Math.cos(a)); }
    for (const a of arms) { ctx.moveTo(0, -9); ctx.lineTo(ARM * Math.sin(a), -9 + ARM * Math.cos(a)); }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -HEAD, 4.5, 0, Math.PI * 2);
    ctx.stroke();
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

  // ---- Input ----
  function hit(x, y) {
    const dx = x - s.x, dy = y - s.y;
    const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
    const lx = dx * c - dy * sn, ly = dx * sn + dy * c;
    return Math.abs(lx) < 11 && ly > -23 && ly < 15;
  }

  let dragging = null, justDragged = false, hovering = false;
  function setCursor(c) { root.style.cursor = c; }

  function grab(x, y) {
    s.mode = "held";
    s.w = 0;
    ptr.x = x; ptr.y = y;
    ptr.hist = [{ x, y, t: performance.now() }];
    setCursor("grabbing");
  }
  function drag(x, y) {
    ptr.x = x; ptr.y = y;
    ptr.hist.push({ x, y, t: performance.now() });
  }
  function release() {
    const { vx, vy } = pointerVelocity();
    s.vx = clamp(vx, -2500, 2500);
    s.vy = clamp(vy, -2500, 2500);
    s.mode = "fall";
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
    const h = hit(e.clientX, e.clientY);
    if (h !== hovering) { hovering = h; setCursor(h ? "grab" : ""); }
  }, true);

  const end = (e) => { if (dragging === e.pointerId) release(); };
  addEventListener("pointerup", end, true);
  addEventListener("pointercancel", end, true);

  // Don't let a drag that ends over a link count as a click
  addEventListener("click", (e) => {
    if (justDragged) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // Touch: block scrolling only while holding him
  addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    if (e.touches.length !== 1 || !hit(t.clientX, t.clientY)) return;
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
