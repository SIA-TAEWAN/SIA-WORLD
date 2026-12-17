"""시아트래픽 테마 그림 굽기: SpriteCook 원본(raw PNG, git 에 없음) → src/art/themes/*.webp

    python scripts/theme-art.py <raw 폴더>

raw 폴더에 테마마다 `<id>-sheet.png` (2752×1536, 3열 × 2줄: 바위 2 · 장식 4, 투명 바탕)와
`<id>-road.png` (1024 이어 붙는 길 무늬)가 있어야 한다. asset id 는 spritecook-assets.json.
칸마다 그림이 있는 곳만 잘라 긴 변 OBJ px 로 줄인다 (판에서 한 칸 30~60px · 모서리 장식 ≈ 길 폭).
"""
import sys
from pathlib import Path
from PIL import Image

THEMES = ['jelly', 'gem', 'wood', 'neon', 'xmas']
NAMES = ['rock0', 'rock1', 'deco0', 'deco1', 'deco2', 'deco3']
OBJ, ROAD = 224, 384

raw = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / 'src' / 'art' / 'themes'
out.mkdir(parents=True, exist_ok=True)
total = 0
for t in THEMES:
    sheet = Image.open(raw / f'{t}-sheet.png').convert('RGBA')
    W, H = sheet.size
    for i, name in enumerate(NAMES):
        cw, ch = W // 3, H // 2
        cell = sheet.crop(((i % 3) * cw, (i // 3) * ch, (i % 3 + 1) * cw, (i // 3 + 1) * ch))
        box = cell.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
        assert box, (t, name)
        # 칸 가장자리에 닿으면 이웃 그림이 넘어온 것
        assert box[0] > 2 and box[1] > 2 and box[2] < cw - 2 and box[3] < ch - 2, (t, name, box)
        im = cell.crop(box)
        im.thumbnail((OBJ, OBJ), Image.LANCZOS)
        f = out / f'{t}-{name}.webp'
        im.save(f, 'WEBP', quality=88, method=6)
        total += f.stat().st_size
    road = Image.open(raw / f'{t}-road.png').convert('RGB').resize((ROAD, ROAD), Image.LANCZOS)
    f = out / f'{t}-road.webp'
    road.save(f, 'WEBP', quality=82, method=6)
    total += f.stat().st_size
print('files', len(THEMES) * 7, 'bytes', total)
