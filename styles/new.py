"""Start a film in a style that has a starter: python new.py <style> <film folder>   (mum2mum-glass has its own new.py)"""
import json, shutil, sys
from pathlib import Path

here = Path(__file__).resolve().parent
have = sorted(p.parent.name for p in here.glob('*/starter'))
if len(sys.argv) != 3 or sys.argv[1] not in have: sys.exit(f'{__doc__}\nStyles: {", ".join(have)}')
style, out = sys.argv[1], Path(sys.argv[2]).resolve()
if out.exists(): sys.exit(f'{out} already exists: pick another name')
shutil.copytree(here / style / 'starter', out)
(out / 'audio').mkdir(exist_ok=True); (out / '.videohub').mkdir(exist_ok=True)
s = (here.parent / 'templates' / 'new-film' / 'render.js').read_text(encoding='utf-8')
assert 'VW = 1920, VH = 1080' in s, 'the film template changed: fix the size here'
s = s.replace('VW = 1920, VH = 1080', 'VW = 1080, VH = 1920')
if (out / 'comp.html').exists(): s = s.replace("PAGE || 'index.html'", "PAGE || 'comp.html'")
(out / 'render.js').write_text(s, encoding='utf-8', newline='\n')
f = out / '.videohub' / 'project.json'
if (out / 'project.json').exists(): (out / 'project.json').rename(f)  # not kept as .videohub in the repo: GitHub's browser upload drops dot folders
p = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {'status': 'in-progress', 'render': {'workers': 2, 'env': {'DUR': '10'}}}
f.write_text(json.dumps({**p, 'title': out.name}, ensure_ascii=False, indent=1), encoding='utf-8')
print(f'{out}: started in the {style} style. Next: read {here / style / "STYLE.md"}')
