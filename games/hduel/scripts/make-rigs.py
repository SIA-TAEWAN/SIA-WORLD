"""새 기사 6종의 뼈대 만들기: art/rigs/specs/<키>.json 대로 옆모습 그림을 부위로 잘라 한 장에 모은다.
  python scripts/make-rigs.py <elemental-knights 폴더> [키 ...]
자르는 도구는 원작의 tools/gen/rig_cut.py (읽기만, 설명 파일 쓰는 법은 원작 docs/ART.md 8 · 13절).
  art/rigs/side/<키>.png      무기 없는 옆모습 (높이 256px, 발 가운데 = 그림 아래 가운데)
  art/rigs/weapons/<키>.png   무기 (설명 파일의 extras 에서 texture "weapon.png")
  art/rigs/faces/<키>/head_*.png  표정 머리 (make-faces.py, 있으면 함께 모은다)
  → public/art/rigs/<키>.webp + src/data/rigs.gen.json   (키: k_<원소> = ★1 · ★2, k_<원소>_3 = ★3)"""
import json, shutil, subprocess, sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
ek = Path(sys.argv[1]).resolve()
only = sys.argv[2:]

def pack(images, max_w=1024, pad=2):
    order = sorted(images.items(), key=lambda kv: (-kv[1].height, kv[0]))
    x = y = row = width = 0
    frames = {}
    for name, im in order:
        if x + im.width + pad > max_w: x = 0; y += row + pad; row = 0
        frames[name] = [x, y, im.width, im.height]
        x += im.width + pad; row = max(row, im.height); width = max(width, x)
    sheet = Image.new('RGBA', (width, y + row), (0, 0, 0, 0))
    for name, im in order: sheet.paste(im, tuple(frames[name][:2]))
    return sheet, frames

gen = HERE / 'src' / 'data' / 'rigs.gen.json'
out = json.load(open(gen, encoding='utf-8')) if gen.exists() else {}
for spec in sorted((HERE / 'art' / 'rigs' / 'specs').glob('*.json')):
    key = spec.stem
    if only and key not in only: continue
    d = HERE / 'art' / 'rigs' / 'out' / key
    d.mkdir(parents=True, exist_ok=True)
    subprocess.run([sys.executable, str(ek / 'tools' / 'gen' / 'rig_cut.py'), str(spec), '--preview', str(d / 'preview')], cwd=HERE, check=True)
    w = HERE / 'art' / 'rigs' / 'weapons' / f'{key}.png'
    if w.exists(): shutil.copy(w, d / 'weapon.png')
    rig = json.load(open(d / 'rig.json', encoding='utf-8'))
    images = {p['name']: Image.open(d / p['texture']).convert('RGBA') for p in rig['parts']}
    head = images['head']
    for f in sorted((HERE / 'art' / 'rigs' / 'faces' / key).glob('head_*.png')):  # 표정 머리 (make-faces.py): head 와 크기가 같아야 한다
        im = Image.open(f).convert('RGBA')
        if im.size == head.size: images[f.stem] = im
        else: print('  크기가 달라 뺌:', f.name)
    extras = {}
    for stage, rows in (rig.get('extras') or {}).items():
        keep = []
        for e in rows:
            name = Path(e['texture']).stem
            if name not in images:
                if not (d / e['texture']).exists(): continue
                images[name] = Image.open(d / e['texture']).convert('RGBA')
            keep.append({**{k: v for k, v in e.items() if k != 'texture'}, 'frame': name})
        extras[stage] = keep
    sheet, frames = pack(images)
    (HERE / 'public' / 'art' / 'rigs').mkdir(parents=True, exist_ok=True)
    sheet.save(HERE / 'public' / 'art' / 'rigs' / f'{key}.webp', 'WEBP', quality=90, method=6)
    out[key] = {'size': rig['size'], 'scale': rig.get('scale', 1.0), 'frames': frames, 'extras': extras,
                'parts': [{k: p[k] for k in ('name', 'parent', 'z', 'pivot', 'offset', 'sole', 'toe', 'heel') if k in p} for p in rig['parts']]}
    print(key, sheet.size)
gen.parent.mkdir(parents=True, exist_ok=True)
json.dump(dict(sorted(out.items())), open(gen, 'w', encoding='utf-8'), separators=(',', ':'))
