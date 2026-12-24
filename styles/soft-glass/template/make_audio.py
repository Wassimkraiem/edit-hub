# Edit Hub runs this after every change on the Edit page. It writes timeline.js, captions.js and brand.js (the page's
# copies of timeline.json, captions.src.json and brand.json) and audio/music.wav, sfx.wav, vo.wav and mix.wav.
# Music: synthesized plucks at 100 BPM. Effects: sounds/ (made with earshot, MIT). Where things sit: timeline.json.
import json, os, subprocess, sys, wave
import numpy as np
import make_frames
TL = json.load(open('timeline.json', encoding='utf8'))
with open('timeline.js', 'w', encoding='utf8') as f:  # the page's copy (Edit Hub writes it too once it saves timelines)
    f.write('// GENERATED from timeline.json (edit that one)\nwindow.VH_TIMELINE = ' + json.dumps(TL, ensure_ascii=False, indent=1) + ';\n')
make_frames.make(TL)
# what the end cards say: an empty field is not drawn and makes no sound
BR = json.load(open('brand.json', encoding='utf8'))
TEXT = {k: str(BR.get(k) or '').strip() for k in ('name', 'ask', 'sizes', 'facebook', 'instagram', 'phone', 'delivery', 'handle')}
ODD = [f for f in os.listdir('photos') if not f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp'))] if os.path.isdir('photos') else []
if ODD: sys.exit('photos/ takes jpg, png or webp, convert or remove: ' + ', '.join(ODD))
PHOTOS = sorted('photos/' + f for f in os.listdir('photos') if f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')))[:6] if os.path.isdir('photos') else []
BR = {**TEXT, 'closing': [str(x).strip() for x in BR.get('closing') or [] if str(x).strip()][:2], 'photos': PHOTOS, 'logo': 'logo.png' if os.path.exists('logo.png') else ''}
with open('brand.js', 'w', encoding='utf8') as f: f.write('// GENERATED from brand.json, photos/ and logo.png\nwindow.BRAND = ' + json.dumps(BR, ensure_ascii=False, indent=1) + ';\n')
SR, DUR, B = 44100, TL['dur'], .6
N = int(SR * DUR)
rng = np.random.default_rng(3)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)

def add(bus, x, t, g=1., pan=0.):
    i = int(t * SR)
    if i < 0: x, i = x[-i:], 0
    x = x[:max(0, N - i)]
    bus[i:i + len(x), 0] += x * g * min(1, 1 - pan)
    bus[i:i + len(x), 1] += x * g * min(1, 1 + pan)

# ---- instruments
def pluck(m, d=1.4):  # kalimba: sine with a short inharmonic tine on top
    t = np.arange(int(d * SR)) / SR; f = hz(m)
    return (np.sin(2*np.pi*f*t) * np.exp(-3.6*t) + .28*np.sin(4*np.pi*f*t) * np.exp(-7*t) + .16*np.sin(2*np.pi*f*5.4*t) * np.exp(-30*t)) * np.minimum(1, t / .002)
def pizz(m, d=.5):
    t = np.arange(int(d * SR)) / SR; f = hz(m)
    return sum(np.sin(2*np.pi*f*k*t) / k**1.5 * np.exp(-(7 + 3*k)*t) for k in range(1, 6)) * np.minimum(1, t / .003)
def kick():
    t = np.arange(int(.28 * SR)) / SR
    return np.sin(2*np.pi*(48*t + 60/28*(1 - np.exp(-28*t)))) * np.exp(-13*t)
def shaker():
    n = np.diff(rng.standard_normal(int(.07 * SR)), prepend=0)
    return n * np.exp(-np.linspace(0, 6, len(n))) * .3
def clap():
    n = rng.standard_normal(int(.16 * SR)); n = np.convolve(n, np.ones(6) / 6, 'same'); n -= np.convolve(n, np.ones(60) / 60, 'same')
    return n * np.exp(-np.linspace(0, 7, len(n)))

# ---- music: a soft groove; put another one here if the film has its own
mus = np.zeros((N, 2))
CH = [(48, [60, 64, 67, 72]), (45, [57, 60, 64, 69]), (41, [57, 60, 65, 69]), (43, [59, 62, 67, 71])]
for i in range(int(DUR / B)):
    t = i * B; root, ch = CH[(i // 4) % 4]
    add(mus, kick(), t, .5 if i % 2 == 0 else .0); add(mus, pizz(root if i % 2 == 0 else root + 7), t, .34); add(mus, shaker(), t + B / 2, .1)
    if i % 2: add(mus, clap(), t, .25)
    for j in range(2): add(mus, pluck(ch[(i + j) % 4] + 12, .9), t + j * B / 2, .18, .2 * (-1) ** j)
# ---- effects
fx = np.zeros((N, 2)); cache = {}
def sfx(name):
    f = f'sounds/{name}.wav'
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).copy(); return x / max(1e-6, np.abs(x).max())
def hit(name, t, g, pan=0., end=False):  # the sound's peak lands on t (end: its tail ends on t)
    if name not in cache: cache[name] = sfx(name)
    x = cache[name]; add(fx, x, t - (len(x) if end else np.abs(x).argmax()) / SR, g, pan)
# ---- cues, from the timeline: every clip's transition ("tr") at its start, the end cards where their clips sit
V = [c for k in sorted((k for k in TL['tracks'] if k[0] == 'V'), key=lambda k: int(k[1:])) for c in TL['tracks'][k]]
TRANS = sorted((c['at'], c['tr']) for c in V if c.get('tr'))
CARD = {c['anim']: c['at'] for c in V if c.get('anim')}
for i, (c, kind) in enumerate(TRANS):  # the peak on the cut, panned the way the move goes
    pan = (-1) ** i * .2
    if kind == 'glass': hit('swipe/glide', c, .5, .3); hit('swipe/velvet', c + .05, .22, -.3)
    elif kind == 'zoom': hit('whoosh_fast/sleeve', c, .45, pan); hit('reverse_swell/breath', c, .18, end=True)
    else: hit('swish/soft', c, .38, pan); hit('pro_shimmer/m2', c + .05, .2, -pan)
# captions: times on the recording (captions.src.json) mapped through the A1 voice clips into captions.js; a word whose
# moment was cut out is dropped
A1 = sorted(TL['tracks'].get('A1', []), key=lambda c: c['at'])
FEND = min([DUR, *CARD.values()])  # captions stop at the first end card
def out_t(s):
    for c in A1:
        if c['in'] <= s < c['out']: return round(c['at'] + s - c['in'], 2)
CAP = [[[w[0], out_t(w[1])] + w[2:] for w in ph if out_t(w[1]) is not None] for ph in json.load(open('captions.src.json', encoding='utf8'))]
CAP = sorted((ph for ph in CAP if ph), key=lambda ph: ph[0][1])
with open('captions.js', 'w', encoding='utf8') as f:
    f.write('// GENERATED by make_audio.py from captions.src.json (times on the recording) and timeline.json A1. Edit those.\n'
            '// make_audio.py reads this file too (everything after "window.CAP =" is JSON).\nwindow.CAP =\n'
            + json.dumps(CAP, ensure_ascii=False).replace('], [[', '],\n [[') + '\n')
# a soft glass tick as each phrase opens, a tiny tick on each word, a tap on the accent words
for ph in CAP:
    if ph[0][1] >= FEND: continue
    for j, (w, t, *acc) in enumerate(ph):
        if j == 0: hit('pro_hover_tick/glass', t, .2, .15)
        elif acc: hit('pro_tap/glass', t, .16, -.15)
        else: hit('hover_tick/air', t, .09, (-1) ** j * .2)
# the end cards: one sound per thing that is really there, at the time film.js brings it in
if 'contact' in CARD:
    c = CARD['contact']; a = c + .3
    hit('pro_pop_in/round', a, .25)
    if BR['ask']: hit('pop/1', a + .15, .2)
    if BR['sizes']: hit('pro_tap/soft', a + .3, .25)
    for i in range(len(PHOTOS)): hit('pro_pop_in/round', a + .45 + i * .12 + .1, .2, (i % 3 - 1) * .4)
    if BR['facebook']: hit('pop/2', c + .917, .25, .3)
    if BR['instagram']: hit('pop/3', c + 1.417, .25, -.3)
    if BR['phone']: hit('tap/soft', c + 2.617, .35)
    if BR['delivery']: hit('pro_tap/soft', c + 4.667, .25)
if 'finale' in CARD:
    c = CARD['finale']; hit('logo_sting/soft_bloom', c + .25, .45)
    for i in range(len(BR['closing'])): hit(f'pop/{i + 1}', c + .6 + i * .35, .18)
    if BR['handle']: hit('drip/plink', c + 1.5, .45)
# ---- one small soft room for everything, then the mix
def verb(x):
    n = int(.45 * SR); L = len(x) + n; y = x.copy()
    for c in range(2):
        ir = np.convolve(rng.standard_normal(n) * np.exp(-np.linspace(0, 7, n)), np.ones(8) / 8, 'same'); ir /= np.sqrt((ir ** 2).sum())
        y[:, c] += .13 * np.fft.irfft(np.fft.rfft(x[:, c], L) * np.fft.rfft(ir, L), L)[:len(x)]
    return y
def save(name, x):
    with wave.open('audio/' + name, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
fade = np.minimum(1, (DUR - np.arange(N) / SR) / .6)[:, None]
mus, fx = verb(mus) * fade * .8, verb(fx) * fade
def box(x, k):  # np.convolve(x, ones(k) / k, 'same') with a running sum: same result, seconds instead of minutes
    c = np.concatenate([[0.], np.cumsum(np.pad(x, (k // 2, (k - 1) // 2)))]); return (c[k:] - c[:-k]) / k
vo = np.zeros((N, 2)); rec = np.zeros(0, np.float32)
if os.path.exists('audio/voice.wav'):  # talking head: the voice leads, music and effects sit under it
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'audio/voice.wav', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    rec = np.frombuffer(raw, np.float32); x = rec[:N]; vo[:len(x)] = x[:, None]; n = int(max((c['at'] + c['out'] - c['in'] for c in A1), default=0) * SR)  # music comes back up after the last word
    duck = np.where(np.arange(N) < n, .16, .7)[:, None]; duck = np.stack([box(duck[:, 0], SR // 4)] * 2, 1)
    mus, fx = mus * duck, fx * np.maximum(duck, .45); save('vo.wav', vo)
# the voice is the A1 track of timeline.json (pieces of the recording, each at its place in the film; the picture is
# V1, cut on its own), joined with 10 ms crossfades. audio/voice.wav is only read, never written.
XF = int(.01 * SR); r = np.linspace(0, 1, XF)[:, None]
src = np.zeros((max(N, len(rec)), 2)); src[:len(rec)] = rec[:, None]   # the whole recording, even past the film's end
out, end, end_s = np.zeros((N, 2)), None, None
for c in A1:
    a, b, i = int(c['in'] * SR), int(c['out'] * SR), int(round(c['at'] * SR))
    if end_s is not None and abs(c['at'] - end_s) < .001: i = end  # back to back: starts on the sample the last one ended
    end_s = c['at'] + c['out'] - c['in']
    if b - a <= 0 or i >= N: continue
    # shortcut: only back-to-back pieces get the crossfade; a piece after a gap starts hard (fine until gaps are used)
    if i == end and i >= XF and a >= XF and b - a > XF:  # crossfade with the XF samples just before this piece: no length lost
        out[i - XF:i] = out[i - XF:i] * (1 - r) + src[a - XF:a] * r
    n = min(b - a, N - i, len(src) - a); out[i:i + n] = src[a:a + n]; end = i + n
vo = out
if os.path.exists('audio/voice.wav'): save('vo.wav', vo)
mix = np.tanh(1.15 * (mus + fx + vo)); k = .84 / np.abs(mix).max(); mix *= k
assert len(mix) == N and .05 < np.sqrt((mix ** 2).mean()) < .35, 'mix level out of range'
save('mix.wav', mix); save('music.wav', mus * 1.1); save('sfx.wav', fx * 1.1)
