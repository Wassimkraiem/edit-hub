// Writes audio/mix.wav: synthesized sound effects placed on the picture's events (no music, per morph).
//   node make-audio.js
'use strict';
const fs = require('fs'), path = require('path');
const SR = 44100, DUR = 10, N = SR * DUR, buf = new Float32Array(N);
let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 * 2 - 1;
const add = (i, v) => { if (i >= 0 && i < N) buf[i] += v; };

function pop(t0, amp = 0.5) {           // title / card appears
  const i0 = Math.round(t0 * SR); let ph = 0;
  for (let i = 0; i < SR * 0.12; i++) { const t = i / SR, f = 300 + 700 * Math.exp(-t * 40); ph += 2 * Math.PI * f / SR; add(i0 + i, Math.sin(ph) * amp * Math.exp(-t * 35)); }
}
function blip(t0, amp = 0.22) {         // a title word lands
  const i0 = Math.round(t0 * SR);
  for (let i = 0; i < SR * 0.06; i++) { const t = i / SR; add(i0 + i, Math.sin(2 * Math.PI * 1500 * t) * amp * Math.exp(-t * 60)); }
}
function whoosh(tc, len = 0.7, amp = 0.55) { // morph / zoom, loudest at tc
  const i0 = Math.round((tc - len / 2) * SR), n = Math.round(len * SR); let lp = 0, lp2 = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n, env = Math.pow(Math.sin(Math.PI * k), 2), a = 0.02 + 0.25 * env;
    lp += a * (rnd() - lp); lp2 += a * (lp - lp2);
    add(i0 + i, lp2 * amp * 4 * env);
  }
}
function ticks(t0, t1, count, amp = 0.28) { // counter climbing
  for (let c = 0; c < count; c++) {
    const i0 = Math.round((t0 + (t1 - t0) * Math.pow(c / count, 0.8)) * SR);
    for (let i = 0; i < SR * 0.004; i++) add(i0 + i, rnd() * amp * (1 - i / (SR * 0.004)));
  }
}

// events, in step with film.js
pop(0.2); whoosh(0.9, 0.8); pop(1.15, 0.35); blip(1.6);
whoosh(3.3, 0.6); whoosh(4.3, 0.8, 0.65); ticks(4.7, 5.7, 20); pop(5.75, 0.3);
whoosh(6.6, 0.8); pop(7.1, 0.4); blip(7.6); blip(8.0);

let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v));
const gain = 0.8 / (peak || 1), data = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) { const s = Math.round(Math.max(-1, Math.min(1, buf[i] * gain)) * 32767); data.writeInt16LE(s, i * 4); data.writeInt16LE(s, i * 4 + 2); }
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
fs.mkdirSync(path.join(__dirname, 'audio'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'audio', 'mix.wav'), Buffer.concat([h, data]));
console.log('audio/mix.wav written, peak gain', gain.toFixed(2));
