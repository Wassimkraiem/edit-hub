// The voice of a film with only vo.wav beside its mix: found in the mix, turned down per clip, cleaned of noise.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { applySound, clipLevels, denoise, fitVoice, soundInfo } from './sound.js';
import { readWav, writeWav } from './vhsound.mjs';
import { TOOLS } from './util.js';

const SR = 48000, N = SR * 4, rms = (a, f, t) => { let s = 0; for (let i = Math.round(f * SR); i < t * SR; i++) s += a[i] ** 2; return Math.sqrt(s / ((t - f) * SR)); };
// speech-like: bursts of a gliding tone; music: a steady low tone
const voice = Float32Array.from({ length: N }, (_, i) => { const t = i / SR; return 0.3 * Math.sin(2 * Math.PI * (300 * t + 60 * Math.sin(5 * t))) * Math.max(0, Math.sin(2 * Math.PI * 1.3 * t)); });
const music = Float32Array.from({ length: N }, (_, i) => 0.05 * Math.sin(2 * Math.PI * 110 * i / SR));

test('fitVoice finds how late and how loud the voice is in the mix', () => {
  const mix = music.map((m, i) => m + 1.3 * (voice[i - 143] || 0)), f = fitVoice(mix, voice, SR);
  assert.equal(f.lag, 143); assert.ok(Math.abs(f.k - 1.3) < 0.02); assert.ok(f.corr > 0.9);
});

test('a muted voice clip goes silent in the mix, the music stays, and unmuting brings the untouched mix back', async () => {
  const dir = path.resolve('.test-tmp', 'voice-film'), au = path.join(dir, 'audio'); fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(au, { recursive: true }); fs.mkdirSync(path.join(dir, '.videohub'));
  writeWav(path.join(au, 'mix.wav'), { sr: SR, ch: [music.map((m, i) => m + voice[i])] }); writeWav(path.join(au, 'vo.wav'), { sr: SR, ch: [voice] });
  const before = fs.readFileSync(path.join(au, 'mix.wav')), tl = m => fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({ tracks: { A1: [{ id: 'a', at: 0, in: 5, out: 7 }, { id: 'b', at: 2, in: 9, out: 11, ...m }] } }));
  const p = { id: 'voice-film', path: dir, outputs: [] }; assert.equal(soundInfo(p).mode, 'voice');
  tl({ mute: true }); assert.equal((await applySound(p)).warning, undefined);
  const out = readWav(path.join(au, 'mix.wav')).ch[0], m = rms(music, 2.1, 3.9);
  assert.ok(Math.abs(rms(out, 2.1, 3.9) - m) < m * 0.1, 'only the music is left'); assert.ok(rms(out, 0.1, 1.9) > m * 2, 'the other clip still speaks');
  tl({}); await applySound(p); assert.ok(before.equals(fs.readFileSync(path.join(au, 'mix.wav'))));
});

test('clip levels: only clips whose volume changed', () => {
  assert.deepEqual(clipLevels({ tracks: { V1: [{ mute: true }], T1: 'auto', A1: [{ id: 'a', at: 1, in: 0, out: 2, gain: 0.5 }, { id: 'b', at: 3, in: 0, out: 1 }] } }), [{ shot: 'duck:clip a', t0: 1, t1: 3, vo: 0.5, fade: 0.015 }]);
});

test('noise reduction lowers the hiss and keeps the voice in time', { skip: spawnSync(TOOLS.ffmpeg, ['-version']).status !== 0 }, async () => {
  let x = 1; const hiss = () => { x = (x * 16807) % 2147483647; return (x / 2147483647 - 0.5) * 0.02; };
  const [o] = await denoise([voice.map(v => v + hiss())], SR, 2);
  assert.equal(o.length, N); assert.ok(Math.abs(fitVoice(o, voice, SR).lag) <= 2);
  const still = [0.45, 0.7]; assert.ok(rms(o, ...still) < 0.6 * (0.02 / Math.sqrt(12)), 'hiss in a pause ' + rms(o, ...still));
});
