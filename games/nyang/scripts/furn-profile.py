"""
가구 그림의 가로 윤곽 → src/data/furn-profile.gen.ts (꾸미기의 그림 겹침 검사 — src/ui/furn-geo.ts 의 artClashes).

  python scripts/furn-profile.py

public/art/world/ 의 가구 그림(furniture-* · objects-box · objects-fish-toy)을 아래에서 위로 BANDS 띠로 나눠
띠마다 불투명한 곳(알파 > 40)의 왼쪽 · 오른쪽 끝을 그림 너비 비율로 적는다 (빈 띠는 [0.5, 0.5]).
그림을 바꾸면 다시 돌린다.
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
SRC = HERE / 'public' / 'art' / 'world'
OUT = HERE / 'src' / 'data' / 'furn-profile.gen.ts'
BANDS = 10

names = sorted(p.stem for p in SRC.glob('furniture-*.webp') if 'door' not in p.stem) + ['objects-box', 'objects-fish-toy']
lines = []
for n in names:
    im = Image.open(SRC / f'{n}.webp').convert('RGBA')
    w, h = im.size
    a = im.getchannel('A').load()
    bands = []
    for b in range(BANDS):
        y1 = h - round(b * h / BANDS)
        y0 = h - round((b + 1) * h / BANDS)
        lo, hi = w, -1
        for y in range(y0, y1):
            for x in range(w):
                if a[x, y] > 40:
                    lo = min(lo, x)
                    break
            for x in range(w - 1, -1, -1):
                if a[x, y] > 40:
                    hi = max(hi, x + 1)
                    break
        bands.append((0.5, 0.5) if hi < 0 else (round(lo / w, 3), round(hi / w, 3)))
    lines.append(f"  '{n}': [{', '.join(f'[{l}, {r}]' for l, r in bands)}],")

OUT.write_text(
    '// python scripts/furn-profile.py 가 만든다 — 고치지 말 것.\n'
    '// 가구 그림의 가로 윤곽: 아래에서 위로 10띠, 띠마다 불투명한 곳의 [왼쪽, 오른쪽] (그림 너비 비율)\n'
    'export const FURN_PROFILE: Record<string, [number, number][]> = {\n' + '\n'.join(lines) + '\n};\n',
    encoding='utf8', newline='\n')
print(OUT, len(names))
