"""Once the rough cut is approved: python make_timeline.py
Writes captions.src.json (words in short phrases) and timeline.json (shots, voice, transitions, end cards), then the sound."""
import json, os, subprocess, sys

def read(f): return json.load(open(f, encoding='utf8'))
if os.path.exists('timeline.json'): sys.exit('timeline.json is already there and may hold changes made by hand: edit it with hub_timeline instead')
RC, BR = read('roughcut.json'), read('brand.json')
if RC.get('status') != 'approved': sys.exit('the rough cut is not approved yet')
if RC.get('v2'): sys.exit('clips on top (V2) are not part of this style yet: put them on the timeline by hand afterwards')
cut = RC['v1']
if not cut: sys.exit('the rough cut is empty')
if any(p['src'] != 'cam' for p in cut): sys.exit('this style takes one recording: join the takes into one file first')
# shortcut: the page loads every picture it uses, fine up to 100 s; longer films need WebCodecs in film.js
if sum(p['out'] - p['in'] for p in cut) > 100: sys.exit('the cut is longer than 100 s: shorten it, or make two films')
W = read('words.json')
voice = os.path.exists('audio/voice.wav')

# captions: up to 3 words, a new phrase after a pause or at a cut. Times stay those of the recording.
caps = []
for p in cut:
    ph, end = [], None
    for s, e, w in W:
        if not p['in'] <= s < p['out']: continue
        if ph and (len(ph) == 3 or s - end > .35): caps.append(ph); ph = []
        ph.append([str(w).strip(), round(s, 2)]); end = e
    if ph: caps.append(ph)

# shots: a long piece changes shot where a phrase starts, about every 2.5 s; the moves take turns, never closer than 1.8 s
MOVES = ['glass', 'zoom', 'light']
v1, a1, at, last, k = [], [], 0, 0, 0
for p in cut:
    marks = [p['in']]
    for ph in caps:
        s = round(ph[0][1] - .04, 3)
        if p['in'] < s < p['out'] - 1.2 and s - marks[-1] >= 2.2: marks.append(s)
    for a, b in zip(marks, marks[1:] + [p['out']]):
        n = len(v1) + 1; c = {'id': f'c{n}', 'src': 'cam', 'in': round(a, 3), 'out': round(b, 3), 'at': round(at, 3)}
        if v1 and at - last >= 1.8: c['tr'] = MOVES[k % 3]; k += 1; last = at
        v1.append(c)
        if voice: a1.append({'id': f'a{n}', 'src': 'cam', 'in': c['in'], 'out': c['out'], 'at': c['at'], 'link': c['id']}); c['link'] = f'a{n}'
        at += c['out'] - c['in']
at = round(at, 3)

# end cards: contact (only when there is something to say on it), then the last card
v2, start = [], at
if any(BR.get(f) for f in ('ask', 'sizes', 'facebook', 'instagram', 'phone', 'delivery')) or os.path.isdir('photos') and os.listdir('photos'):
    if BR.get('contactAt') is not None:  # the second of the recording where the speaker starts saying how to order
        hit = next((c for c in v1 if c['in'] <= BR['contactAt'] < c['out']), None)
        if not hit: sys.exit('contactAt is not inside the approved cut')
        start = round(hit['at'] + BR['contactAt'] - hit['in'], 3)
    length = round(max(5.817 if BR.get('delivery') else 4.5, at - start + .3), 3)
    v2.append({'id': 'k1', 'anim': 'contact', 'at': start, 'len': length, 'in': 0, 'full': True, 'tr': 'glass'}); start = round(start + length, 3)
    # the card hides the shots under it: no move shows through it, or right before it
    for c in v1:
        if c['at'] > v2[0]['at'] - 1: c.pop('tr', None)
v2.append({'id': 'k2', 'anim': 'finale', 'at': start, 'len': 2.92, 'in': 0, 'full': True, 'tr': 'zoom'})
dur = round(start + 2.92, 2)

def save(f, d): open(f, 'w', encoding='utf8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=1))
save('captions.src.json', caps)
save('timeline.json', {'v': 1, 'fps': 30, 'w': 1080, 'h': 1920, 'dur': dur, 'sources': {'cam': {**RC['sources']['cam'], 'words': 'words.json', 'frames': 'frames/'}},
    'tracks': {'V1': v1, 'V2': v2, 'A1': a1, 'T1': 'auto'}, 'captions': {'words': 'captions.src.json'}})
P = read('.videohub/project.json'); P['render']['env']['DUR'] = str(dur); save('.videohub/project.json', P)
subprocess.run([sys.executable, 'make_audio.py'], check=True)
sys.stdout.reconfigure(encoding='utf-8')
print(f'{dur} s: {len(v1)} shots, {len(caps)} caption phrases, cards: {", ".join(c["anim"] for c in v2)}')
