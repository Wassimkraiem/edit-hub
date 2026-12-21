// Mum2Mum glass: a talking recording in the shop's soft colours, with Apple-like frosted glass.
// Pure function of t: no state between frames, no Date, no random.
// Where everything sits is timeline.json (drawn by vhtimeline.js): shots on V1, the end cards on V2, the voice on A1.
// What the cards say is brand.json. This file only says what the shots, cards, captions and transitions look like.
(function () {
  'use strict';
  const W = 1080, H = 1920, DUR = VH.dur;
  const B = window.BRAND, FEND = Math.min(DUR, ...VH.clips('V2').filter(c => c.anim).map(c => c.at)); // captions stop at the first end card
  const cv = document.getElementById('c'), main = cv.getContext('2d'); let g = main; // g is swapped to off-screen layers during transitions
  // the site's theme (frontend/app/globals.css, components/logo.tsx)
  const C = { bg: '#FBF8F4', ink: '#2E2A27', muted: '#6B635C', sage: '#6F8F6B', sageSoft: '#DCE6D9', blush: '#F2C9C0', butter: '#F6E3A1',
    heartG: '#5A7A57', heartP: '#EBB3A6', white: '#FFFFFF' };
  const AR = 'Plex', SERIF = 'Fraunces, Plex';
  window.VH_SCENES = [...VH.clips('V1').map((c, i) => ({ name: `Shot ${i + 1}`, t0: c.at })), ...VH.clips('V2').filter(c => c.anim).map(c => ({ name: c.anim === 'contact' ? 'Contact card' : 'Last card', t0: c.at }))]
    .filter(s => s.t0 < DUR).sort((a, b) => a.t0 - b.t0).map((s, i, all) => ({ ...s, t1: all[i + 1] ? all[i + 1].t0 : DUR })).filter(s => s.t1 > s.t0);
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const p = (t, a, b) => clamp((t - a) / (b - a));
  const HEART = new Path2D('M24 42C24 42 6 30 6 17C6 10.5 11 6 17 6C20.5 6 23 8 24 10.5C25 8 27.5 6 31 6C37 6 42 10.5 42 17C42 30 24 42 24 42Z');

  // ---- assets
  const FR = [], PH = []; let LOGO = null;
  const img = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });
  (async () => {
    // frames/00001.jpg… at 30 fps, only the parts in use (frames.js); no fetch: pages also open from disk
    await Promise.all(window.FRAMES.flatMap(([a, b]) => Array.from({ length: b - a }, async (_, k) => { FR[a + k] = await img('frames/' + String(a + k + 1).padStart(5, '0') + '.jpg'); })));
    for (const f of B.photos) PH.push(await img(f));
    if (B.logo) LOGO = await img(B.logo);
    for (const [n, f, w] of [[AR, 'IBMPlexSansArabic-Bold.ttf', '700'], ['Fraunces', 'Fraunces-600.ttf', '600']]) document.fonts.add(await new FontFace(n, `url(fonts/${f})`, { weight: w }).load());
    window.renderOut(0); window.READY = true;
  })();

  // ---- footage (V1 clips of the recording): full frame, a slow push-in per clip
  VH.source('cam', (ctx, s, clip, t) => {
    let i = clamp(Math.floor(s * 30 + 1e-4), 0, FR.length - 1); for (let d = 1; !FR[i] && d < FR.length; d++) i = FR[i - d] ? i - d : FR[i + d] ? i + d : i; // a missing picture: the nearest one
    g = ctx; const im = FR[i], z = 1 + .05 * p(t, 0, clip.out - clip.in);
    g.drawImage(im, W / 2 - W * z / 2, H * .45 - H * z * .45, W * z, H * z);
  });

  // ---- glass: the background redrawn blurred inside the shape, a milky tint, a bright rim and a soft shadow
  function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
  function glass(bgDraw, x, y, w, h, r, tint = 'rgba(255,255,255,.42)') {
    g.save(); g.shadowColor = 'rgba(46,42,39,.22)'; g.shadowBlur = 50; g.shadowOffsetY = 20; rr(x, y, w, h, r); g.fillStyle = 'rgba(255,255,255,.01)'; g.fill(); g.restore();
    g.save(); rr(x, y, w, h, r); g.clip();
    g.filter = 'blur(26px) saturate(1.35)'; bgDraw(); g.filter = 'none';
    g.fillStyle = tint; g.fillRect(x, y, w, h);
    const hi = g.createLinearGradient(0, y, 0, y + h); hi.addColorStop(0, 'rgba(255,255,255,.45)'); hi.addColorStop(.45, 'rgba(255,255,255,.06)'); hi.addColorStop(1, 'rgba(255,255,255,.12)');
    g.fillStyle = hi; g.fillRect(x, y, w, h); g.restore();
    const rim = g.createLinearGradient(x, y, x + w * .4, y + h); rim.addColorStop(0, 'rgba(255,255,255,.95)'); rim.addColorStop(.5, 'rgba(255,255,255,.35)'); rim.addColorStop(1, 'rgba(255,255,255,.7)');
    g.save(); rr(x + 1, y + 1, w - 2, h - 2, r); g.strokeStyle = rim; g.lineWidth = 2.5; g.stroke(); g.restore();
  }
  const arabic = s => /[\u0600-\u06FF]/.test(s); // a line with any Arabic runs right to left, any other left to right
  // a line in segments [[text, colour]], centred on cx; Latin and digits in Fraunces
  // brand.json writes a line as plain text, with *stars* round the words in sage
  const segs = s => s.split('*').map((x, i) => [x, i % 2 ? C.sage : C.ink]).filter(([x]) => x);
  const fit = (sg, size, max = 940) => Math.min(size, size * max / sg.reduce((a, [s]) => a + width(s, size), 0)); // long lines shrink, never leave the frame
  function line(segs, cx, y, size, wt = 700) {
    const fontOf = s => /[A-Za-z0-9@]/.test(s) ? `600 ${size * .92}px ${SERIF}` : `${wt} ${size}px ${AR}`;
    const rtl = segs.some(([s]) => arabic(s)), d = rtl ? -1 : 1;
    g.save(); g.textBaseline = 'alphabetic'; g.direction = rtl ? 'rtl' : 'ltr'; g.textAlign = rtl ? 'right' : 'left';
    const ws = segs.map(([s]) => { g.font = fontOf(s); return g.measureText(s).width; }), tot = ws.reduce((a, b) => a + b, 0);
    let x = cx - d * tot / 2; segs.forEach(([s, c], i) => { g.font = fontOf(s); g.direction = !rtl || /^[0-9 @A-Za-z]+$/.test(s.trim()) ? 'ltr' : 'rtl'; g.fillStyle = c; g.fillText(s, x, y); x += d * ws[i]; }); // numbers read left to right
    g.restore(); return tot;
  }
  const width = (s, size, wt = 700) => { g.save(); g.font = /[A-Za-z0-9@]/.test(s) ? `600 ${size * .92}px ${SERIF}` : `${wt} ${size}px ${AR}`; const w = g.measureText(s).width; g.restore(); return w; };
  const TINT = { butter: 'rgba(246,227,161,.62)', blush: 'rgba(242,201,192,.62)', sage: 'rgba(220,230,217,.66)', white: 'rgba(255,255,255,.45)' };
  function pill(bgDraw, txt, cx, cy, tint, size = 64, col = C.ink) {
    size = fit([[txt]], size, 850); const w = width(txt, size) + 90, h = size * 1.75; glass(bgDraw, cx - w / 2, cy - h / 2, w, h, h / 2, TINT[tint]);
    line([[txt, col]], cx, cy + size * .36, size); return w;
  }

  // ---- theme pieces for the end card
  function logo(x, y, k) { // logo.png when the film has one, else the shop's name
    if (LOGO) { const h = Math.min(190 * k, 900 * LOGO.height / LOGO.width), w = h * LOGO.width / LOGO.height; g.drawImage(LOGO, x - w / 2, y - h / 2, w, h); return; }
    line([[B.name, C.ink]], x, y + 40 * k, fit([[B.name]], 130 * k));
  }
  function themeBg() { // cream, with big soft circles bleeding off the corners (as in the posts)
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    for (const [x, y, r, c] of [[1010, 120, 330, 'rgba(246,227,161,.55)'], [-60, 820, 250, 'rgba(242,201,192,.45)'], [80, 1880, 330, 'rgba(220,230,217,.75)'], [1060, 1560, 200, 'rgba(242,201,192,.35)']]) {
      g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  }
  function arch(im, cx, cy, w, h) { // photo in an arch with a thick white border and a soft shadow
    const path = (x, y, ww, hh) => { const r = ww / 2; g.beginPath(); g.moveTo(x, y + hh); g.lineTo(x, y + r); g.arc(x + r, y + r, r, Math.PI, 0); g.lineTo(x + ww, y + hh); g.closePath(); };
    const b = 14, x = cx - w / 2, y = cy - h / 2;
    g.save(); g.shadowColor = 'rgba(46,42,39,.18)'; g.shadowBlur = 36; g.shadowOffsetY = 14; path(x - b, y - b, w + 2 * b, h + 2 * b); g.fillStyle = C.white; g.fill(); g.restore();
    g.save(); path(x, y, w, h); g.clip(); const k = Math.max(w / im.width, h / im.height); g.drawImage(im, cx - im.width * k / 2, cy - im.height * k / 2, im.width * k, im.height * k); g.restore();
  }
  function mini(cx, cy, s, c) { g.save(); g.translate(cx, cy); g.scale(s, s); g.translate(-24, -24); g.fillStyle = c; g.fill(HEART); g.restore(); }

  // ---- easing
  const ease = x => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const back = x => { x = clamp(x); const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  // an element springs in at t0: grows from 85 %, rises dy px, fades in
  function enter(t, t0, cx, cy, fn, dy = 40) {
    if (t < t0) return; const k = back(p(t, t0, t0 + .5)), s = .85 + .15 * k;
    g.save(); g.globalAlpha = p(t, t0, t0 + .18); g.translate(cx, cy + (1 - k) * dy); g.scale(s, s); g.translate(-cx, -cy); fn(); g.restore();
  }

  // ---- word-by-word captions: a glass pill low on the frame, each word blurs in on its spoken word
  const CAP = window.CAP, CS = 84, CY = 1650;
  const capFont = w => /[A-Za-z0-9]/.test(w) ? `600 ${CS * .92}px ${SERIF}` : `700 ${CS}px ${AR}`;
  function captions(T, bgDraw) {
    const end = j => Math.min(CAP[j + 1] ? CAP[j + 1][0][1] - .04 : FEND, CAP[j][CAP[j].length - 1][1] + 1.2);
    const i = CAP.findIndex((ph, j) => T >= ph[0][1] - .04 && T < end(j));
    if (i < 0) return; const ph = CAP[i], t0 = ph[0][1] - .04, t1 = end(i);
    const out = p(T, t1 - .14, t1), sp = 22;
    const ws = ph.map(([w]) => { g.font = capFont(w); return g.measureText(w).width; });
    const qs = ph.map(([, a]) => p(T, a - .04, a + .16)), tot = ws.reduce((a, w, j) => a + (w + sp) * ease(qs[j]), 0) - sp; // the line grows as words arrive, kept centred
    const pw = tot + 110, h = CS * 1.6, k = back(p(T, t0, t0 + .35));
    g.save(); g.globalAlpha = p(T, t0, t0 + .12) * (1 - out);
    const z = (.9 + .1 * k) * Math.min(1, 980 / (ws.reduce((a, w) => a + w + sp, -sp) + 110));
    g.translate(W / 2, CY); g.scale(z, z); g.translate(-W / 2, -CY);
    glass(bgDraw, W / 2 - pw / 2, CY - h / 2, pw, h, h / 2);
    const rtl = ph.some(([w]) => arabic(w)), d = rtl ? -1 : 1; let x = W / 2 - d * tot / 2;
    ph.forEach(([w, ws0, acc], j) => {
      const q = qs[j];
      if (q > 0) {
        g.save(); g.globalAlpha *= q; g.filter = `blur(${(1 - q) * 10}px)`; g.font = capFont(w); g.textBaseline = 'middle';
        g.direction = !rtl || /^[A-Za-z0-9]+$/.test(w) ? 'ltr' : 'rtl'; g.textAlign = rtl ? 'right' : 'left'; g.fillStyle = acc ? C.sage : C.ink;
        g.fillText(w, x, CY + 6 + (1 - ease(q)) * 22); g.restore();
      }
      x += d * (ws[j] + sp) * ease(q);
    });
    g.restore();
  }

  // ---- the end cards (V2 clips): t is the card's own time, 0 = where its clip starts
  // each row of the contact card: its middle, its height, when it arrives, how it is drawn; an empty row closes up
  const social = [['facebook', .867], ['instagram', 1.367]].filter(([k]) => B[k]);
  const ROWS = [
    [B.logo || B.name, 170, 160, .3, y => logo(W / 2, y, .62)],
    [B.ask, 330, 150, .45, y => line(segs(B.ask), W / 2, y + 30, fit(segs(B.ask), 104))],
    [B.sizes, 455, 130, .6, y => pill(themeBg, B.sizes, W / 2, y, 'butter', 46)],
    [B.photos.length, 892, Math.ceil(B.photos.length / 3) * 385, null],
    [social.length, 1355, 150, null],
    [B.phone, 1510, 160, 2.567, y => { const sg = segs(B.phone), s = fit(sg, 64, 780), w = Math.max(660, sg.reduce((a, [x]) => a + width(x, s), 0) + 90); glass(themeBg, W / 2 - w / 2, y - 60, w, 120, 60, TINT.sage); line(sg, W / 2, y + 20, s); }],
    [B.delivery, 1670, 150, 4.617, y => line(segs(B.delivery), W / 2, y + 20, fit(segs(B.delivery), 80))],
  ];
  const FULL = [160, 150, 130, 770, 150, 160, 150], gone = ROWS.map((r, i) => FULL[i] - (r[0] ? r[2] : 0)), GONE = gone.reduce((a, b) => a + b, 0);
  const rowY = i => ROWS[i][1] + GONE / 2 - gone.slice(0, i).reduce((a, b) => a + b, 0) - (ROWS[i][0] ? gone[i] / 2 : 0); // what is left stays centred
  VH.anim('contact', { len: 5.817 }, (ctx, t) => {
    g = ctx; themeBg();
    ROWS.forEach(([on, , , t0, draw], i) => { if (on && draw) enter(t, t0, W / 2, rowY(i), () => draw(rowY(i))); });
    const rows = Math.ceil(PH.length / 3);
    PH.forEach((im, i) => { const r = Math.floor(i / 3), inRow = Math.min(3, PH.length - r * 3), cx = W / 2 + (i % 3 - (inRow - 1) / 2) * 312, cy = rowY(3) + (r - (rows - 1) / 2) * 385; enter(t, .75 + i * .12, cx, cy, () => arch(im, cx, cy, 248, 318), 80); });
    social.forEach(([k, t0], i) => { const x = W / 2 + (social.length === 2 ? (i ? -230 : 230) : 0), y = rowY(4), s = Math.min(42, 42 * 245 / width(B[k], 42)); enter(t, t0, x, y, () => {
      glass(themeBg, x - 200, y - 55, 400, 110, 55, TINT.white);
      g.fillStyle = k === 'facebook' ? C.sage : C.heartP; g.beginPath(); g.arc(x - 135, y, 34, 0, 7); g.fill();
      g.fillStyle = C.white; g.font = `600 44px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k === 'facebook' ? 'f' : '◎', x - 135, y + 2);
      g.textAlign = 'left'; g.fillStyle = C.ink; g.font = `600 ${s}px ${SERIF}`; g.fillText(B[k], x - 85, y + 2); }); });
  });
  VH.anim('finale', { len: 2.92 }, (ctx, t) => {
    g = ctx; themeBg(); const a = .2;
    enter(t, a, W / 2, 760, () => logo(W / 2, 760, .95), 0);
    B.closing.forEach((s, i) => enter(t, a + .35 * (i + 1), W / 2, 1010 + i * 160, () => line(segs(s), W / 2, 1040 + i * 160, fit(segs(s), 120, 700))));
    enter(t, a + .95, W / 2 - 300, 1130, () => mini(W / 2 - 300, 1130 - 14 * Math.sin((t - a) * 2.4), 1.1, C.heartP), 60);
    enter(t, a + 1.05, W / 2 + 300, 1000, () => mini(W / 2 + 300, 1000 - 14 * Math.sin((t - a) * 2.4 + 1.5), .9, C.sage), 60);
    if (B.handle) enter(t, a + 1.25, W / 2, 1488, () => { const s = Math.min(50, 50 * 800 / width(B.handle, 50)); const w = Math.max(420, width(B.handle, s) + 110); rr(W / 2 - w / 2, 1440, w, 96, 48); g.fillStyle = C.sage; g.fill();
      g.fillStyle = C.white; g.font = `600 ${s}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(B.handle, W / 2, 1490); });
  });

  // ---- transitions: a clip's "tr" in the timeline names the move that brings it in (never twice in a row):
  // glass  a frosted glass band sweeps right to left and leaves the new shot behind it
  // zoom   the old shot pushes in and blurs, the new one settles out of the blur
  // light  a soft diagonal light sweep while the shots cross-fade
  for (const kind of ['glass', 'zoom', 'light']) VH.transition(kind, (ctx, A, B, k) => {
    g = ctx; const e = ease(k);
    if (kind === 'glass') {
      const bw = 300, bx = W + bw - (W + 2 * bw) * e;
      g.drawImage(A, 0, 0);
      g.save(); g.beginPath(); g.rect(bx, 0, W - bx + 1, H); g.clip(); g.drawImage(B, 0, 0); g.restore();
      g.save(); g.beginPath(); g.rect(bx - bw / 2, 0, bw, H); g.clip(); g.filter = 'blur(28px) saturate(1.3)'; g.drawImage(e > .5 ? B : A, 0, 0); g.filter = 'none';
      g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(bx - bw / 2, 0, bw, H); g.restore();
      g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(bx - bw / 2, 0, 3, H); g.fillStyle = 'rgba(255,255,255,.45)'; g.fillRect(bx + bw / 2 - 3, 0, 3, H);
    } else if (kind === 'zoom') {
      const draw = (im, z, b, al) => { g.save(); g.globalAlpha = al; g.filter = b > .3 ? `blur(${b}px)` : 'none'; g.translate(W / 2, H / 2); g.scale(z, z); g.translate(-W / 2, -H / 2); g.drawImage(im, 0, 0); g.restore(); };
      draw(A, 1 + .14 * e, 26 * Math.min(1, k * 2), 1);
      draw(B, 1.14 - .14 * e, 26 * Math.min(1, (1 - k) * 2), p(k, .3, .6));
    } else {
      g.drawImage(A, 0, 0); g.save(); g.globalAlpha = e; g.drawImage(B, 0, 0); g.restore();
      const x = -W + 3 * W * e, gr = g.createLinearGradient(x - 500, 0, x + 500, H * .35);
      gr.addColorStop(0, 'rgba(255,250,240,0)'); gr.addColorStop(.5, `rgba(255,250,240,${.55 * Math.sin(Math.PI * k)})`); gr.addColorStop(1, 'rgba(255,250,240,0)');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
  });
  const SNAP = document.createElement('canvas'); SNAP.width = W; SNAP.height = H;

  window.renderOut = T => {
    T = clamp(+T || 0, 0, DUR); g = main; g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'none'; g.globalAlpha = 1;
    if (!FR.length) return;
    VH.draw(T, main); g = main;
    if (T < FEND) { const s = SNAP.getContext('2d'); s.clearRect(0, 0, W, H); s.drawImage(cv, 0, 0); captions(T, () => g.drawImage(SNAP, 0, 0)); }
  };
})();
