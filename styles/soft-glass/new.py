"""Start a film in this style from a recording: python new.py <film folder> <recording> [words.json]

words.json is a transcript: {"words": [{"t", "s", "e"}]} or [[start, end, "word"], ...]. Without it there are no captions."""
import json, shutil, subprocess, sys
from pathlib import Path
import hdr as hdr_table

if len(sys.argv) < 3: sys.exit(__doc__)
sys.stdout.reconfigure(encoding='utf-8')
out, clip, words = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), Path(sys.argv[3]) if len(sys.argv) > 3 else None
here = Path(__file__).resolve().parent; hub = here.parent.parent
if out.exists(): sys.exit(f'{out} already exists: pick another name')
if not clip.is_file(): sys.exit(f'no recording: {clip}')
W = json.loads(words.read_text(encoding='utf-8-sig')) if words else []
W = [[w['s'], w['e'], w['t']] if isinstance(w, dict) else w for w in (W['words'] if isinstance(W, dict) else W)]
if any(len(w) != 3 or not str(w[2]).strip() for w in W): sys.exit('words.json must be [[start, end, "word"], ...] or {"words": [{"t", "s", "e"}]}')

info = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(clip)]))
video = next((s for s in info['streams'] if s['codec_type'] == 'video'), None)
if not video: sys.exit('the recording has no picture')
dur, sound = round(float(info['format']['duration']), 3), any(s['codec_type'] == 'audio' for s in info['streams'])
shutil.copytree(here / 'template', out, ignore=shutil.ignore_patterns('__pycache__'))
for d in ('raw', 'frames', 'audio', 'photos', '.videohub'): (out / d).mkdir()
shutil.copy2(clip, out / 'raw' / clip.name)
shutil.copy(hub / 'engine-hooks' / 'vhtimeline.js', out)
render = (hub / 'templates' / 'new-film' / 'render.js').read_text(encoding='utf-8')
assert 'VW = 1920, VH = 1080' in render, 'the film template changed: fix the size here'
(out / 'render.js').write_text(render.replace('VW = 1920, VH = 1080', 'VW = 1080, VH = 1920'), encoding='utf-8', newline='\n')
page = out / 'index.html'; page.write_text(page.read_text(encoding='utf-8').replace('__TITLE__', out.name), encoding='utf-8', newline='\n')

# frames fill 9:16. Colours: HD video is bt709 (read as bt601 it turns green); iPhone and Samsung HDR is brought to normal range
hdr = video.get('color_transfer') in ('arib-std-b67', 'smpte2084')
if hdr: hdr_table.cube(out / 'hdr.cube', video['color_transfer'])
tone = 'scale=in_color_matrix=bt2020,format=gbrp10le,lut3d=hdr.cube,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,' if hdr else ''  # ffmpeg runs in the film folder
matrix = ':in_color_matrix=bt709' if hdr or video.get('color_space', 'unknown') in ('bt709', 'unknown') and min(video['width'], video['height']) >= 720 else ''
vf = f'{tone}fps=30,scale=1080:1920:force_original_aspect_ratio=increase{matrix},crop=1080:1920'
if sound: subprocess.run(['ffmpeg', '-v', 'error', '-i', str(clip), '-vn', '-af', 'highpass=f=80,loudnorm=I=-16:TP=-2', '-ac', '1', '-ar', '44100', str(out / 'audio' / 'voice.wav')], check=True)

def save(name, data): (out / name).write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
save('words.json', W); save('footage.json', {'filter': vf})
whole = [{'src': 'cam', 'in': 0, 'out': dur}]
save('roughcut.json', {'version': 1, 'status': 'review', 'w': 1080, 'h': 1920, 'sources': {'cam': {'file': f'raw/{clip.name}', 'dur': dur, 'name': 'recording', 'words': 'words.json'}},
    'claude': {'v1': whole, 'v2': []}, 'v1': whole, 'v2': []})
save('.videohub/project.json', {'title': out.name, 'status': 'in-progress', 'render': {'workers': 2, 'env': {'DUR': str(dur)}}, 'sound': {'build': ['python', 'make_audio.py']}})
print(f'{out}: {dur} s, {len(W)} words, voice: {sound}, HDR: {hdr}.\nNext: write the cut in roughcut.json, have it approved, fill brand.json, then run make_timeline.py in the film folder.')
