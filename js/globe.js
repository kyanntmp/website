/* =========================================================
   Globe of the countries I have visited (About section, under Spotify)
   1. Settings (edit here)
   2. World data
   3. Drawing
   4. Turning and zooming the globe: drag, pinch, buttons, slow spin, jump to a country
   5. Country buttons and texts
   Needs js/globe-data.js (the map) and js/i18n.js (the texts).
   ========================================================= */
(function () {
  "use strict";

  const canvas = document.getElementById("globe");
  const data = window.siteGlobeData;
  if (!canvas || !data || !canvas.getContext || !window.siteI18n) return;
  const { t, onChange, locale } = window.siteI18n;

  /* 1. Settings */

  // Countries I have visited, as 2-letter ISO codes (US, TN, FR...).
  // To light up another country, add its code here. The buttons under the globe follow this list.
  const VISITED = ["US", "TN", "FR", "DE", "GB", "ES"];

  const START = { lon: -25, lat: 33 }; // what the globe shows first (center of the view)
  const SPIN_SPEED = 7;                // degrees per second while nobody touches the globe
  const IDLE_DELAY = 2500;             // milliseconds of calm before the slow spin starts again
  const JUMP_TIME = 1100;              // milliseconds to turn to a country after a click
  const ZOOM_MAX = 4;                  // biggest zoom (1 = the whole globe). The map is simplified, so very close views look rough
  const ZOOM_STEP = 1.6;               // each press of a zoom button multiplies the zoom by this
  const ZOOM_ON_PICK = 2.4;            // zoom used when a country is picked with its button

  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 2. World data
     Every outline is turned into points on a sphere once, so turning the globe stays cheap. */
  const DEG = Math.PI / 180;
  const visitedSet = new Set(VISITED);

  function toVectors(flat) {
    const n = flat.length / 2;
    const v = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const lon = flat[i * 2] * DEG;
      const lat = flat[i * 2 + 1] * DEG;
      v[i * 3] = Math.cos(lat) * Math.sin(lon);
      v[i * 3 + 1] = Math.sin(lat);
      v[i * 3 + 2] = Math.cos(lat) * Math.cos(lon);
    }
    return v;
  }

  const countries = data.countries.map((c) => ({
    code: c.c,
    name: c.n,
    ctr: c.ctr,
    visited: visitedSet.has(c.c),
    rings: c.p.reduce((all, poly) => all.concat(poly.map(toVectors)), [])
  }));
  const land = countries.filter((c) => !c.visited);
  const lit = countries.filter((c) => c.visited);

  // Lines of latitude and longitude, every 30 degrees
  const graticule = [];
  for (let lat = -60; lat <= 60; lat += 30) {
    const flat = [];
    for (let lon = -180; lon <= 180; lon += 3) flat.push(lon, lat);
    graticule.push(toVectors(flat));
  }
  for (let lon = 0; lon < 360; lon += 30) {
    const flat = [];
    for (let lat = -90; lat <= 90; lat += 3) flat.push(lon, lat);
    graticule.push(toVectors(flat));
  }

  // Work space reused by every frame (no new arrays while drawing)
  let maxRing = 0;
  countries.forEach((c) => c.rings.forEach((r) => { maxRing = Math.max(maxRing, r.length / 3); }));
  graticule.forEach((r) => { maxRing = Math.max(maxRing, r.length / 3); });
  const RX = new Float64Array(maxRing);
  const RY = new Float64Array(maxRing);
  const RZ = new Float64Array(maxRing);
  const OX = [], OY = [], OK = []; // clipped outline: x, y, kind (0 normal, 1 leaves the front, 2 comes back)

  /* 3. Drawing */
  const ctx = canvas.getContext("2d");
  const view = { lon: START.lon, lat: START.lat };
  const colors = {};
  let size = 0, radius = 0, baseRadius = 0, dpr = 1;
  let zoom = 1, zoomTarget = 1; // zoom on screen, and the zoom it is heading to
  let selected = null; // country code picked with a button
  let cl = 1, sl = 0, cp = 1, sp = 0; // sines and cosines of the current view

  // Colors come from the page theme, so the globe follows the theme switcher
  function readColors() {
    const style = getComputedStyle(document.documentElement);
    const get = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    colors.sea = get("--ink", "#0f1314");
    colors.land = get("--line", "#2a3436");
    colors.lit = get("--accent", "#f0b44c");
    colors.text = get("--text", "#e9eeea");
    colors.light = style.colorScheme === "light";
  }

  // Turns the points of one outline with the view, so that the center of the view faces the visitor
  function rotate(v, n) {
    let front = 0;
    for (let i = 0; i < n; i++) {
      const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
      const x1 = x * cl - z * sl;
      const z1 = x * sl + z * cl;
      RX[i] = x1;
      RY[i] = y * cp - z1 * sp;
      RZ[i] = y * sp + z1 * cp;
      if (RZ[i] >= 0) front++;
    }
    return front;
  }

  // Adds a closed outline to the current path. The part behind the globe is cut off exactly at the edge.
  function traceRing(v, cx, cy) {
    const n = v.length / 3;
    const front = rotate(v, n);
    if (front === 0) return;

    if (front === n) {
      ctx.moveTo(cx + radius * RX[0], cy - radius * RY[0]);
      for (let i = 1; i < n; i++) ctx.lineTo(cx + radius * RX[i], cy - radius * RY[i]);
      ctx.closePath();
      return;
    }

    OX.length = 0; OY.length = 0; OK.length = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const aIn = RZ[i] >= 0, bIn = RZ[j] >= 0;
      if (aIn && bIn) {
        OX.push(RX[j]); OY.push(RY[j]); OK.push(0);
      } else if (aIn !== bIn) {
        // The edge crosses the edge of the globe: find the exact point and put it on the circle
        const f = RZ[i] / (RZ[i] - RZ[j]);
        let x = RX[i] + (RX[j] - RX[i]) * f;
        let y = RY[i] + (RY[j] - RY[i]) * f;
        const len = Math.hypot(x, y) || 1;
        x /= len; y /= len;
        OX.push(x); OY.push(y); OK.push(aIn ? 1 : 2);
        if (bIn) { OX.push(RX[j]); OY.push(RY[j]); OK.push(0); }
      }
    }

    const m = OX.length;
    if (m < 3) return;
    for (let k = 0; k < m; k++) {
      const px = cx + radius * OX[k], py = cy - radius * OY[k];
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);

      // Where the outline leaves the front and comes back later, follow the edge of the globe
      const next = (k + 1) % m;
      if (OK[k] === 1 && OK[next] === 2) {
        const a1 = Math.atan2(OY[k], OX[k]);
        let d = Math.atan2(OY[next], OX[next]) - a1;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        const steps = Math.max(1, Math.ceil(Math.abs(d) / (6 * DEG)));
        for (let s = 1; s < steps; s++) {
          const a = a1 + (d * s) / steps;
          ctx.lineTo(cx + radius * Math.cos(a), cy - radius * Math.sin(a));
        }
      }
    }
    ctx.closePath();
  }

  // Adds an open line (the grid) to the current path, only the part on the front
  function traceLine(v, cx, cy) {
    const n = v.length / 3;
    if (rotate(v, n) === 0) return;
    let pen = false;
    for (let i = 0; i < n; i++) {
      if (RZ[i] >= 0) {
        if (!pen && i > 0) {
          const f = RZ[i - 1] / (RZ[i - 1] - RZ[i]);
          ctx.moveTo(cx + radius * (RX[i - 1] + (RX[i] - RX[i - 1]) * f), cy - radius * (RY[i - 1] + (RY[i] - RY[i - 1]) * f));
          pen = true;
        }
        if (pen) ctx.lineTo(cx + radius * RX[i], cy - radius * RY[i]);
        else { ctx.moveTo(cx + radius * RX[i], cy - radius * RY[i]); pen = true; }
      } else if (pen) {
        const f = RZ[i - 1] / (RZ[i - 1] - RZ[i]);
        ctx.lineTo(cx + radius * (RX[i - 1] + (RX[i] - RX[i - 1]) * f), cy - radius * (RY[i - 1] + (RY[i] - RY[i - 1]) * f));
        pen = false;
      }
    }
  }

  function render() {
    if (!size) return;
    const cx = size / 2, cy = size / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const lon0 = view.lon * DEG, lat0 = view.lat * DEG;
    cl = Math.cos(lon0); sl = Math.sin(lon0); cp = Math.cos(lat0); sp = Math.sin(lat0);

    // Sea
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = colors.sea;
    ctx.fill();

    // Grid
    ctx.beginPath();
    graticule.forEach((line) => traceLine(line, cx, cy));
    ctx.strokeStyle = colors.land;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Countries I have not visited
    ctx.beginPath();
    land.forEach((c) => c.rings.forEach((ring) => traceRing(ring, cx, cy)));
    ctx.fillStyle = colors.land;
    ctx.fill("evenodd");
    ctx.strokeStyle = colors.sea;
    ctx.lineWidth = 0.6;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Countries I have visited
    ctx.beginPath();
    lit.forEach((c) => c.rings.forEach((ring) => traceRing(ring, cx, cy)));
    ctx.fillStyle = colors.lit;
    ctx.fill("evenodd");
    ctx.strokeStyle = colors.sea;
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // The country picked with a button gets an outline
    if (selected) {
      const pick = lit.find((c) => c.code === selected);
      if (pick) {
        ctx.beginPath();
        pick.rings.forEach((ring) => traceRing(ring, cx, cy));
        ctx.strokeStyle = colors.text;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }

    // A little light and shade to make it look round
    const shade = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, radius * 0.1, cx, cy, radius);
    shade.addColorStop(0, "rgba(255,255,255," + (colors.light ? "0.18" : "0.07") + ")");
    shade.addColorStop(0.6, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0," + (colors.light ? "0.12" : "0.3") + ")");
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = shade;
    ctx.fill();

    // Edge of the globe
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = colors.land;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function resize() {
    const width = Math.round(canvas.clientWidth);
    if (!width) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    size = width;
    baseRadius = size / 2 - 2;
    radius = baseRadius * zoom;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    render();
  }

  /* Zoom: the globe grows around the center of the view. The round window of the canvas crops it. */
  const zoomIn = document.getElementById("globe-zoom-in");
  const zoomOut = document.getElementById("globe-zoom-out");
  const zoomReset = document.getElementById("globe-zoom-reset");
  const clampZoom = (z) => Math.max(1, Math.min(ZOOM_MAX, z));

  function applyZoom() {
    radius = baseRadius * zoom;
    const zoomed = zoomTarget > 1.02;
    canvas.classList.toggle("is-zoomed", zoomed); // a zoomed globe keeps the touch for itself (no page scroll)
    if (zoomIn) zoomIn.disabled = zoomTarget >= ZOOM_MAX - 0.01;
    if (zoomOut) zoomOut.disabled = !zoomed;
    if (zoomReset) zoomReset.disabled = !zoomed;
  }

  // immediate = true: follow the finger or the wheel at once. Otherwise it glides to the new zoom.
  function setZoom(z, immediate) {
    z = clampZoom(z);
    if (z < 1.05) z = 1; // close to the whole globe: snap to it
    zoomTarget = z;
    if (immediate || reduceMotion) zoom = z;
    applyZoom();
    if (immediate || reduceMotion) render();
    lastTime = performance.now();
    schedule();
  }

  /* 4. Turning and zooming the globe */
  let visible = false;
  let raf = 0;
  let lastTime = 0, lastDraw = 0;
  let dragging = false, lastX = 0, lastY = 0, lastMove = 0;
  let velLon = 0, velLat = 0;
  let idleUntil = 0;
  let jump = null;

  const clampLat = (lat) => Math.max(-70, Math.min(70, lat));
  const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  const pointers = new Map(); // fingers (or the mouse) touching the globe, for pinch zoom
  let pinchDist = 0;
  let wasBusy = false;
  const zooming = () => Math.abs(zoom - zoomTarget) > 0.001;
  const spinning = () => !reduceMotion && zoomTarget <= 1.05; // no slow spin while zoomed in

  function busy() {
    return dragging || jump || zooming() || Math.abs(velLon) > 0.5 || Math.abs(velLat) > 0.5;
  }

  function step(now, dt) {
    // Glide to the wanted zoom
    if (zooming()) {
      zoom += (zoomTarget - zoom) * (1 - Math.exp(-9 * dt));
      if (Math.abs(zoomTarget - zoom) < 0.002) zoom = zoomTarget;
      applyZoom();
    }
    if (jump) {
      const p = Math.min(1, (now - jump.start) / JUMP_TIME);
      const k = ease(p);
      view.lon = wrapLon(jump.fromLon + jump.dLon * k);
      view.lat = jump.fromLat + (jump.toLat - jump.fromLat) * k;
      if (p >= 1) { jump = null; idleUntil = now + IDLE_DELAY * 2; }
      return;
    }
    if (dragging) return;

    // Keep turning a little after a quick drag, then slow down
    if (Math.abs(velLon) > 0.5 || Math.abs(velLat) > 0.5) {
      view.lon = wrapLon(view.lon + velLon * dt);
      view.lat = clampLat(view.lat + velLat * dt);
      const slow = Math.exp(-3.5 * dt);
      velLon *= slow; velLat *= slow;
      if (Math.abs(velLon) <= 0.5 && Math.abs(velLat) <= 0.5) { velLon = 0; velLat = 0; idleUntil = now + IDLE_DELAY; }
      return;
    }

    // Slow spin when nobody touches the globe
    if (spinning() && now >= idleUntil) {
      const ramp = Math.min(1, (now - idleUntil) / 1200);
      view.lon = wrapLon(view.lon + SPIN_SPEED * ramp * dt);
    }
  }

  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0);
    lastTime = now;
    step(now, dt);
    // While it only spins slowly, about 30 pictures per second are plenty. Nothing is drawn when nothing moves.
    const moving = busy();
    if (moving || wasBusy || (spinning() && now - lastDraw >= 30)) { render(); lastDraw = now; }
    wasBusy = moving;
    if (moving || spinning()) schedule();
  }

  function schedule() {
    if (raf || !visible || document.hidden) return;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function pinchLength() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    jump = null;
    velLon = 0; velLat = 0;
    lastTime = performance.now();

    // Two fingers: pinch to zoom instead of turning
    if (pointers.size === 2) {
      dragging = false;
      canvas.classList.remove("is-dragging");
      pinchDist = pinchLength();
      schedule();
      return;
    }
    if (pointers.size > 2) return;

    dragging = true;
    lastX = e.clientX; lastY = e.clientY; lastMove = performance.now();
    canvas.classList.add("is-dragging");
    schedule();
  });

  canvas.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;

    if (pointers.size === 2) {
      const d = pinchLength();
      if (pinchDist > 0 && d > 0) setZoom(zoom * (d / pinchDist), true);
      pinchDist = d;
      return;
    }
    if (!dragging) return;

    const now = performance.now();
    const perPixel = (57.3 / Math.max(radius, 1)) * 0.9; // degrees turned for each pixel dragged (smaller when zoomed in)
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    view.lon = wrapLon(view.lon - dx * perPixel);
    view.lat = clampLat(view.lat + dy * perPixel);
    const dt = Math.max(0.008, (now - lastMove) / 1000);
    lastMove = now;
    // Remember the speed of the finger, to keep turning after a quick swipe
    velLon = velLon * 0.5 + ((-dx * perPixel) / dt) * 0.5;
    velLat = velLat * 0.5 + ((dy * perPixel) / dt) * 0.5;
    render();
  });

  function release(e) {
    if (!pointers.delete(e.pointerId)) return; // already released
    pinchDist = 0;
    if (pointers.size > 0) { // one finger of a pinch was lifted: wait for a new touch before turning again
      dragging = false;
      canvas.classList.remove("is-dragging");
      return;
    }
    const wasDragging = dragging;
    dragging = false;
    canvas.classList.remove("is-dragging");
    if (wasDragging) {
      if (performance.now() - lastMove > 90) { velLon = 0; velLat = 0; } // stopped before letting go
      velLon = Math.max(-240, Math.min(240, velLon));
      velLat = Math.max(-120, Math.min(120, velLat));
      if (reduceMotion) { velLon = 0; velLat = 0; }
    }
    idleUntil = performance.now() + IDLE_DELAY;
    lastTime = performance.now();
    schedule();
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", release);

  // Ctrl + wheel (also a pinch on a laptop trackpad) zooms. A plain wheel still scrolls the page.
  canvas.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 0.05 : 0.0025;
    setZoom(zoom * Math.exp(-e.deltaY * unit), true);
  }, { passive: false });

  // Double-click (or double-tap) zooms in; at the closest zoom it goes back to the whole globe
  canvas.addEventListener("dblclick", (e) => {
    e.preventDefault();
    setZoom(zoomTarget >= ZOOM_MAX - 0.01 ? 1 : zoomTarget * ZOOM_STEP);
  });

  // Zoom buttons under the globe
  if (zoomIn) zoomIn.addEventListener("click", () => setZoom(zoomTarget * ZOOM_STEP));
  if (zoomOut) zoomOut.addEventListener("click", () => setZoom(zoomTarget / ZOOM_STEP));
  if (zoomReset) zoomReset.addEventListener("click", () => setZoom(1));

  function turnTo(country) {
    const toLon = country.ctr[0];
    const toLat = clampLat(country.ctr[1]);
    velLon = 0; velLat = 0;
    setZoom(Math.max(zoomTarget, ZOOM_ON_PICK));
    if (reduceMotion) {
      view.lon = toLon; view.lat = toLat;
      render();
      return;
    }
    let dLon = toLon - view.lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    jump = { start: performance.now(), fromLon: view.lon, fromLat: view.lat, dLon, toLat };
    lastTime = performance.now();
    schedule();
  }

  // The globe only moves while it is on the screen
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) { lastTime = performance.now(); render(); schedule(); } else stop();
    }, { threshold: 0.05 }).observe(canvas);
  } else {
    visible = true;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop(); else schedule();
  });

  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);
  window.addEventListener("resize", resize);

  // Theme switcher: read the colors again when the theme changes
  new MutationObserver(() => { readColors(); render(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  /* 5. Country buttons and texts */
  const list = document.getElementById("globe-list");
  const count = document.getElementById("globe-count");
  const items = VISITED.map((code) => countries.find((c) => c.code === code)).filter(Boolean);

  // Small flags drawn here (same style as the language menu). A country without one gets a colored dot.
  function star(cx, cy, outer, inner) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outer : inner;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push((cx + r * Math.cos(a)).toFixed(3) + "," + (cy + r * Math.sin(a)).toFixed(3));
    }
    return pts.join(" ");
  }
  function usFlag() {
    const h = 10 / 13;
    let s = '<rect width="19" height="10" fill="#B22234"/>';
    for (let i = 1; i < 13; i += 2) s += '<rect y="' + (i * h).toFixed(3) + '" width="19" height="' + h.toFixed(3) + '" fill="#fff"/>';
    s += '<rect width="7.6" height="' + (7 * h).toFixed(3) + '" fill="#3C3B6E"/>';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) s += '<circle cx="' + (0.95 + c * 1.5) + '" cy="' + (0.85 + r * 1.2) + '" r="0.26" fill="#fff"/>';
    return '<svg class="flag" viewBox="0 0 19 10" aria-hidden="true" focusable="false">' + s + "</svg>";
  }
  const FLAGS = {
    FR: '<svg class="flag" viewBox="0 0 3 2" aria-hidden="true" focusable="false"><rect width="1" height="2" fill="#0055A4"/><rect x="1" width="1" height="2" fill="#fff"/><rect x="2" width="1" height="2" fill="#EF4135"/></svg>',
    DE: '<svg class="flag" viewBox="0 0 5 3" aria-hidden="true" focusable="false"><rect width="5" height="1" fill="#000"/><rect y="1" width="5" height="1" fill="#DD0000"/><rect y="2" width="5" height="1" fill="#FFCE00"/></svg>',
    ES: '<svg class="flag" viewBox="0 0 3 2" aria-hidden="true" focusable="false"><rect width="3" height="2" fill="#AA151B"/><rect y="0.5" width="3" height="1" fill="#F1BF00"/></svg>',
    GB: '<svg class="flag" viewBox="0 0 60 30" aria-hidden="true" focusable="false"><rect width="60" height="30" fill="#012169"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6"/><path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" stroke-width="2.4"/><path d="M30,0 v30 M0,15 h60" stroke="#fff" stroke-width="10"/><path d="M30,0 v30 M0,15 h60" stroke="#C8102E" stroke-width="6"/></svg>',
    US: usFlag(),
    TN: '<svg class="flag" viewBox="0 0 3 2" aria-hidden="true" focusable="false"><rect width="3" height="2" fill="#E70013"/><circle cx="1.5" cy="1" r="0.5" fill="#fff"/><circle cx="1.5" cy="1" r="0.38" fill="#E70013"/><circle cx="1.57" cy="1" r="0.31" fill="#fff"/><polygon points="' + star(1.56, 1, 0.19, 0.08) + '" fill="#E70013"/></svg>'
  };

  function countryName(c) {
    try {
      return new Intl.DisplayNames([locale()], { type: "region" }).of(c.code) || c.name;
    } catch (e) {
      return c.name;
    }
  }

  function buildList() {
    if (!list) return;
    list.innerHTML = "";
    items.forEach((c) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "chip globe-chip";
      button.dataset.country = c.code;
      button.setAttribute("aria-pressed", selected === c.code ? "true" : "false");
      if (selected === c.code) button.classList.add("is-active");

      const mark = document.createElement("span");
      mark.className = "globe-mark";
      if (FLAGS[c.code]) mark.innerHTML = FLAGS[c.code]; else mark.classList.add("globe-dot");
      mark.setAttribute("aria-hidden", "true");

      const name = document.createElement("span");
      name.textContent = countryName(c);

      button.append(mark, name);
      button.addEventListener("click", () => {
        selected = selected === c.code ? null : c.code;
        list.querySelectorAll(".globe-chip").forEach((b) => {
          const on = b.dataset.country === selected;
          b.setAttribute("aria-pressed", on ? "true" : "false");
          b.classList.toggle("is-active", on);
        });
        if (selected) turnTo(c); else { setZoom(1); render(); }
        schedule();
      });
      li.append(button);
      list.append(li);
    });
  }

  function updateTexts() {
    if (count) count.textContent = t("globe.count", { n: items.length });
  }

  onChange(() => { buildList(); updateTexts(); });

  readColors();
  buildList();
  updateTexts();
  applyZoom();
  resize();
  render();

  // For tests and for you in the browser console: siteGlobe.turnTo("FR"), siteGlobe.setZoom(2)
  window.siteGlobe = {
    view,
    setZoom: (z) => setZoom(z),
    turnTo: (code) => { const c = countries.find((x) => x.code === code); if (c) turnTo(c); },
    render
  };
})();
