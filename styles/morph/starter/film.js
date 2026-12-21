// Morph: matte blue, one orange accent, every shape turns into the next. Rules: STYLE.md of this style.
// Picture is a pure function of t. Scenes: dot -> title card (morph), card -> tile + camera zoom -> counter, tile -> logo dot (morph) -> CTA.
(function () {
  'use strict';
  const W = 1080, H = 1920, DUR = 10;
  const BLUE1 = '#1E2A44', BLUE2 = '#2E4A7A', WHITE = '#F4F6FA', SOFT = '#A9B6CF', ORANGE = '#FF8A3D';
  const LAT = '"Space Grotesk"', AR = '"IBM Plex Sans Arabic"';
  const cv = document.getElementById('c'), g = cv.getContext('2d');

  window.VH_SCENES = [
    { name: 'Hook: dot morphs into title', t0: 0, t1: 3 },
    { name: 'Zoom into the counter', t0: 3, t1: 6.2 },
    { name: 'Morph into logo + CTA', t0: 6.2, t1: DUR },
  ];

  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = x => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const back = x => { x = clamp(x); const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const prog = (t, a, b) => clamp((t - a) / (b - a));

  function rrect(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.roundRect(x, y, Math.max(0, w), Math.max(0, h), r); }
  function text(s, x, y, font, color, alpha = 1, rtl = false) {
    if (alpha <= 0) return;
    g.save(); g.globalAlpha *= alpha; g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.direction = rtl ? 'rtl' : 'ltr'; g.fillText(s, x, y); g.restore();
  }

  // colour blend helper: hex or rgba strings -> rgba
  function parse(c) {
    if (c[0] === '#') return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 1];
    return c.match(/[\d.]+/g).map(Number);
  }
  function mix(a, b, k) {
    const A = parse(a), B = parse(b), o = A.map((v, i) => lerp(v, B[i], clamp(k)));
    return `rgba(${o[0] | 0},${o[1] | 0},${o[2] | 0},${o[3].toFixed(3)})`;
  }
  const CARD = 'rgba(244,246,250,0.10)';

  function background(t) {
    const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, BLUE1); gr.addColorStop(1, BLUE2);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(244,246,250,0.04)'; g.lineWidth = 2;
    const o = (t * 8) % 90;
    for (let x = -90 + o; x < W + 90; x += 90) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = -90 + o; y < H + 90; y += 90) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  }

  // placeholder for his cut-out (bottom ~45%); titles never go below y=1100
  function face() {
    g.save();
    g.fillStyle = 'rgba(14,20,34,0.85)'; g.strokeStyle = 'rgba(244,246,250,0.18)'; g.lineWidth = 3;
    g.beginPath(); g.ellipse(540, 1900, 400, 330, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath(); g.arc(540, 1430, 155, 0, Math.PI * 2); g.fill(); g.stroke();
    g.restore();
    text('your cut-out goes here', 540, 1225, `500 30px ${LAT}`, SOFT, 0.7);
  }

  function hookText(a1, a2) {
    text('Your title', 540, 530 + (1 - a1) * 30, `700 118px ${LAT}`, WHITE, a1);
    text('goes here', 540, 660 + (1 - a1) * 30, `700 118px ${LAT}`, ORANGE, a1);
    text('سطر صغير هنا', 540, 800 + (1 - a2) * 20, `600 62px ${AR}`, SOFT, a2, true);
  }

  function sceneHook(t) {
    // dot pops in, then morphs into the title card
    const pop = back(prog(t, 0.15, 0.5)), m = ease(prog(t, 0.55, 1.25));
    const w = lerp(70 * pop, 920, m), h = lerp(70 * pop, 540, m), r = lerp(35 * pop, 40, m);
    g.fillStyle = mix(ORANGE, CARD, m); rrect(540 - w / 2, 640 - h / 2, w, h, r); g.fill();
    hookText(ease(prog(t, 1.1, 1.45)), ease(prog(t, 1.55, 1.9)));
  }

  // grid tiles of the zoom scene; centre tile (540,650) is the orange one
  const TILE = 260, tiles = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) tiles.push({ x: 250 + i * 290, y: 360 + j * 290, c: i === 1 && j === 1 });

  function counter(s, alpha) {
    const a = ease(prog(s, 1.6, 1.9)) * alpha;
    if (a <= 0) return;
    const n = Math.round(87 * ease(prog(s, 1.7, 2.7)));
    text(n + '%', 540, 600, `700 250px ${LAT}`, BLUE1, a);
    text('example number', 540, 790, `700 64px ${LAT}`, BLUE1, a * ease(prog(s, 2.6, 2.9)));
  }

  function sceneZoom(t) {
    const s = t - 3;
    const m = ease(prog(s, 0, 0.6));            // card -> orange centre tile
    const z = ease(prog(s, 0.9, 1.7));          // camera push into the orange tile
    const sc = lerp(1, 3.3, z);
    g.save(); g.translate(540, 640); g.scale(sc, sc); g.translate(-540, -650);
    tiles.forEach((tl, k) => {
      if (tl.c) return;
      const a = ease(prog(s, 0.3 + k * 0.04, 0.7 + k * 0.04));
      g.fillStyle = `rgba(244,246,250,${(0.12 * a).toFixed(3)})`; rrect(tl.x - TILE / 2, tl.y - TILE / 2, TILE, TILE, 32); g.fill();
      g.fillStyle = `rgba(244,246,250,${(0.18 * a).toFixed(3)})`; rrect(tl.x - 90, tl.y - 70, 180, 22, 11); g.fill(); rrect(tl.x - 90, tl.y - 30, 120, 22, 11); g.fill();
    });
    const w = lerp(920, TILE, m), h = lerp(540, TILE, m), cy = lerp(640, 650, m);
    g.fillStyle = mix(CARD, ORANGE, m); rrect(540 - w / 2, cy - h / 2, w, h, lerp(40, 32, m)); g.fill();
    g.restore();
    const f = 1 - ease(prog(s, 0, 0.25));
    if (f > 0) hookText(f, f);
    counter(s, 1);
  }

  function sceneLogo(t) {
    const s = t - 6.2;
    g.font = `700 150px ${LAT}`; const tw = g.measureText('Your name').width;
    const shift = 25;                                     // wordmark nudged left so word + dot read centred
    const dx = 540 - shift + tw / 2 + 32, dy = 600 + 42;   // dot sits after the wordmark like a full stop
    const m = ease(prog(s, 0, 0.8));
    const size = lerp(858, 44, m), r = lerp(40, 22, m);
    g.fillStyle = ORANGE; rrect(lerp(540, dx, m) - size / 2, lerp(640, dy, m) - size / 2, size, size, r); g.fill();
    const ca = 1 - ease(prog(s, 0, 0.3));                 // counter fades as the tile starts to move
    counter(3.2, ca);
    const wipe = ease(prog(s, 0.85, 1.4));                // wordmark wipes in from the left
    if (wipe > 0) {
      g.save(); g.beginPath(); g.rect(540 - shift - tw / 2 - 10, 450, (tw + 20) * wipe, 300); g.clip();
      text('Your name', 540 - shift, 600, `700 150px ${LAT}`, WHITE); g.restore();
    }
    const c1 = ease(prog(s, 1.4, 1.75)), c2 = ease(prog(s, 1.8, 2.15));
    text('What you say last', 540, 790 + (1 - c1) * 24, `700 64px ${LAT}`, WHITE, c1);
    text('آخر جملة تقولها', 540, 885 + (1 - c2) * 24, `600 58px ${AR}`, SOFT, c2, true);
  }

  window.renderOut = function (t) {
    t = clamp(+t || 0, 0, DUR);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
    background(t);
    if (t < 3) sceneHook(t); else if (t < 6.2) sceneZoom(t); else sceneLogo(t);
    face();
  };

  (async () => {
    await Promise.all([
      document.fonts.load(`700 100px ${LAT}`, 'Your name'), document.fonts.load(`500 30px ${LAT}`, 'your'),
      document.fonts.load(`600 60px ${AR}`, 'هذا تابعني'),
    ]);
    await document.fonts.ready;
    window.renderOut(0);
    window.READY = true;
  })();
})();
