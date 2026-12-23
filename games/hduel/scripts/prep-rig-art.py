"""뼈대용 그림 다듬기: Scenario 에서 받은 1024px PNG → art/rigs/side (몸, 높이 256px · 발 가운데) · art/rigs/weapons (무기).
  python scripts/prep-rig-art.py <elemental-knights 폴더> <받은 PNG 폴더>
받은 이름: body_k_<원소>_2|3.png · weapon_k_<원소>_2|3.png → 키 k_<원소> (★1 · ★2) · k_<원소>_3 (★3). 몸은 원작 tools/gen/art_prep.py 로 다듬는다."""
import subprocess, sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
ek, src = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
# 무기 길이 (px, 몸 높이 256 기준)
LEN = {'lightning': 150, 'nature': 130, 'poison': 62, 'gravity': 100, 'light': 165, 'dark': 175}
key = lambda stem: stem[:-2] if stem.endswith('_2') else stem
for p in sorted(src.glob('body_*.png')):
    out = HERE / 'art' / 'rigs' / 'side' / f'{key(p.stem[5:])}.png'
    subprocess.run([sys.executable, str(ek / 'tools' / 'gen' / 'art_prep.py'), str(p), str(out)], check=True)
for p in sorted(src.glob('weapon_*.png')):
    k = key(p.stem[7:])
    im = Image.open(p).convert('RGBA')
    a = im.getchannel('A').point(lambda v: 255 if v > 24 else 0)
    im = im.crop(a.getbbox())
    h = round(LEN[k.split('_')[1]] * (1.12 if k.endswith('_3') else 1))
    im = im.resize((max(1, round(im.width * h / im.height)), h), Image.LANCZOS)
    im.save(HERE / 'art' / 'rigs' / 'weapons' / f'{k}.png', optimize=True)
    print(k, im.size)
