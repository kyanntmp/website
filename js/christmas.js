/* =========================================================
   Christmas theme: snow and garlands
   - Only active when <html data-theme="christmas">.
   - The theme is the default from December 1 to January 1
     (see the small script at the top of index.html).
   - To change the look: settings below, colors in css/style.css (section 12).
   ========================================================= */
(function () {
  "use strict";

  /* Settings (edit here) */
  const SNOWFLAKES_DESKTOP = 70;
  const SNOWFLAKES_MOBILE = 36;
  const BULB_COLORS = ["#ff5d6c", "#f5c451", "#5fd08a", "#6ec1ff"];

  const root = document.documentElement;
  const NS = "http://www.w3.org/2000/svg";
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let snow = null;
  let garland = null;
  let builtWidth = 0;
  let resizeTimer = 0;

  const rand = (min, max) => min + Math.random() * (max - min);

  function svgEl(name, attrs) {
    const node = document.createElementNS(NS, name);
    Object.keys(attrs).forEach((key) => node.setAttribute(key, attrs[key]));
    return node;
  }

  /* Snow */
  function buildSnow() {
    removeSnow();
    snow = document.createElement("div");
    snow.className = "xmas-snow";
    snow.setAttribute("aria-hidden", "true");

    const small = window.innerWidth < 700;
    let count = small ? SNOWFLAKES_MOBILE : SNOWFLAKES_DESKTOP;
    if (reduceMotion) count = Math.round(count / 2); // still flakes, no movement

    for (let i = 0; i < count; i++) {
      const flake = document.createElement("span");
      const size = rand(2, 6);
      flake.className = "flake";
      flake.style.left = rand(0, 100).toFixed(2) + "%";
      flake.style.width = flake.style.height = size.toFixed(1) + "px";
      flake.style.opacity = rand(0.45, 0.95).toFixed(2);
      flake.style.setProperty("--sway", rand(-40, 40).toFixed(0) + "px");
      // Bigger flakes fall a little faster; a negative delay means the snow is already falling at load
      flake.style.animationDuration = (rand(10, 20) - size).toFixed(1) + "s";
      flake.style.animationDelay = (-rand(0, 20)).toFixed(1) + "s";
      if (reduceMotion) flake.style.top = rand(0, 100).toFixed(1) + "%";
      snow.appendChild(flake);
    }
    document.body.appendChild(snow);
  }

  function removeSnow() {
    if (snow && snow.parentNode) snow.parentNode.removeChild(snow);
    snow = null;
  }

  /* Garlands: a string of lights drawn as swags across the top of the page */
  function buildGarland() {
    removeGarland();
    const width = Math.max(320, window.innerWidth);
    builtWidth = window.innerWidth;

    const small = width < 600;
    const swagWidth = small ? 95 : 150;
    const sag = small ? 13 : 19;
    const top = 3;
    const height = small ? 44 : 52;
    const swags = Math.max(2, Math.round(width / swagWidth));
    const segment = width / swags;

    const svg = svgEl("svg", { viewBox: "0 0 " + width + " " + height, preserveAspectRatio: "xMidYMin slice", focusable: "false" });
    const wires = svgEl("g", {});
    const lights = svgEl("g", {});
    const knots = svgEl("g", {});
    svg.appendChild(wires);
    svg.appendChild(lights);
    svg.appendChild(knots);

    let colorIndex = 0;
    for (let i = 0; i < swags; i++) {
      const x0 = i * segment;
      const x1 = x0 + segment;
      const cx = (x0 + x1) / 2;
      const cy = top + sag * 2; // control point: the lowest point of the curve is sag below the top

      const d = "M" + x0.toFixed(1) + " " + top + " Q" + cx.toFixed(1) + " " + cy + " " + x1.toFixed(1) + " " + top;
      wires.appendChild(svgEl("path", { class: "wire", d: d }));
      wires.appendChild(svgEl("path", { class: "tinsel", d: d }));

      const bulbs = Math.max(3, Math.round(segment / 36));
      for (let k = 1; k <= bulbs; k++) {
        const tt = k / (bulbs + 1);
        const u = 1 - tt;
        const x = u * u * x0 + 2 * u * tt * cx + tt * tt * x1;
        const y = u * u * top + 2 * u * tt * cy + tt * tt * top;
        const color = BULB_COLORS[colorIndex++ % BULB_COLORS.length];
        const phase = "b" + (colorIndex % 3 + 1);

        const group = svgEl("g", { class: "bulb " + phase });
        group.appendChild(svgEl("circle", { class: "glow", cx: x.toFixed(1), cy: (y + 9).toFixed(1), r: 8, fill: color }));
        group.appendChild(svgEl("circle", { cx: x.toFixed(1), cy: (y + 8).toFixed(1), r: 3.6, fill: color }));
        lights.appendChild(group);
        lights.appendChild(svgEl("rect", { class: "socket", x: (x - 1.8).toFixed(1), y: (y + 1).toFixed(1), width: 3.6, height: 3.2, rx: 0.8 }));
      }

      // A red ornament with a gold cap where two swags meet
      knots.appendChild(svgEl("circle", { cx: x0.toFixed(1), cy: top + 3, r: 4.6, fill: "#e0344a" }));
      knots.appendChild(svgEl("rect", { x: (x0 - 1.8).toFixed(1), y: top - 2.2, width: 3.6, height: 2.6, rx: 0.8, fill: "#f5c451" }));
    }
    knots.appendChild(svgEl("circle", { cx: width.toFixed(1), cy: top + 3, r: 4.6, fill: "#e0344a" }));

    garland = document.createElement("div");
    garland.className = "xmas-garland";
    garland.setAttribute("aria-hidden", "true");
    garland.appendChild(svg);
    document.body.appendChild(garland);
  }

  function removeGarland() {
    if (garland && garland.parentNode) garland.parentNode.removeChild(garland);
    garland = null;
  }

  /* Switching on and off with the theme */
  function isChristmas() {
    return root.getAttribute("data-theme") === "christmas";
  }

  function sync() {
    if (isChristmas()) {
      if (!snow) buildSnow();
      if (!garland) buildGarland();
    } else {
      removeSnow();
      removeGarland();
    }
  }

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme"] });

  // Rebuild the garland (and the amount of snow) when the window width changes
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!isChristmas() || Math.abs(window.innerWidth - builtWidth) < 40) return;
      buildGarland();
      buildSnow();
    }, 250);
  });

  // For tests and for you in the browser console: siteTheme.setTheme("christmas")
  sync();
})();
