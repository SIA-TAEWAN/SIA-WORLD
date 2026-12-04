"""
2026-12-04 다시 그린 그림 시트 3장 → 낱장 (art/spritecook/objects · icons).

  python art/slice-redo.py      (그 뒤 python art/build.py)

시트 원본은 art/spritecook/_sheets/redo-*.png (git 에 올리지 않는다 — assets-world.json 의 generations 에 asset_id).
붙어 있는 덩어리(알파)를 찾아 가운데 점이 든 칸에 모은다 (반짝이 · 하트처럼 떨어진 조각도 같은 칸으로).
츄르는 칸마다 가장 큰 덩어리(몸통)만 — 뜯어 낸 끝 조각은 버린다.
"""
from pathlib import Path
import numpy as np
from PIL import Image

SC = Path(__file__).resolve().parent / 'spritecook'
PAD = 4


def label(a: np.ndarray):
    """붙어 있는 덩어리 번호 매기기 (4방향, scipy 없이) → 번호 그림 · 상자 (y0, y1, x0, x1) · 넓이"""
    h, w = a.shape
    lab = np.zeros((h, w), np.int32)
    boxes, sizes = [], []
    for sy, sx in zip(*np.nonzero(a)):
        if lab[sy, sx]:
            continue
        n = len(boxes) + 1
        lab[sy, sx] = n
        stack = [(sy, sx)]
        y0 = y1 = sy; x0 = x1 = sx; cnt = 0
        while stack:
            y, x = stack.pop()
            cnt += 1
            y0 = min(y0, y); y1 = max(y1, y); x0 = min(x0, x); x1 = max(x1, x)
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < h and 0 <= nx < w and a[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = n
                    stack.append((ny, nx))
        boxes.append((y0, y1 + 1, x0, x1 + 1))
        sizes.append(cnt)
    return lab, boxes, sizes


def cells(sheet: str, cols: int, rows: int, biggest_only=False):
    im = Image.open(SC / '_sheets' / sheet).convert('RGBA')
    a = np.array(im)[..., 3] > 24
    lab, boxes, sizes = label(a)
    out = {}
    for i, (by0, by1, bx0, bx1) in enumerate(boxes):
        if sizes[i] < 40:
            continue
        cy, cx = (by0 + by1) / 2, (bx0 + bx1) / 2
        key = (min(rows - 1, int(cy * rows / im.height)), min(cols - 1, int(cx * cols / im.width)))
        out.setdefault(key, []).append((sizes[i], i + 1, (by0, by1, bx0, bx1)))
    res = {}
    for key, parts in out.items():
        if biggest_only:
            parts = [max(parts)]
        keep = np.isin(lab, [p[1] for p in parts])
        y0 = min(p[2][0] for p in parts); y1 = max(p[2][1] for p in parts)
        x0 = min(p[2][2] for p in parts); x1 = max(p[2][3] for p in parts)
        px = np.array(im)[y0:y1, x0:x1].copy()
        px[~keep[y0:y1, x0:x1]] = 0
        res[key] = Image.fromarray(px, 'RGBA')
    return res


def put(img: Image.Image, rel: str, square=False):
    w, h = img.size
    W, H = (max(w, h),) * 2 if square else (w, h)
    canvas = Image.new('RGBA', (W + PAD * 2, H + PAD * 2), (0, 0, 0, 0))
    canvas.paste(img, (PAD + (W - w) // 2, PAD + (H - h) // 2))
    (SC / rel).parent.mkdir(parents=True, exist_ok=True)
    canvas.save(SC / rel, optimize=True)
    print(rel, canvas.size)


a = cells('redo-a.png', 2, 2)
put(a[0, 0], 'objects/blanket-cover.png')
put(a[0, 1], 'objects/feather.png')
put(a[1, 0], 'objects/medicine.png')
# 엽전 가운데 네모 구멍은 흰색으로 나온다 → 가운데에서 이어진 흰 점을 투명하게
coin = np.array(a[1, 1])
white = coin[..., :3].min(axis=2) > 225
hl, hb, _ = label(white)
coin[hl == hl[coin.shape[0] // 2, coin.shape[1] // 2], 3] = 0
put(Image.fromarray(coin, 'RGBA'), 'objects/coin.png')
c = cells('redo-churu.png', 3, 1, biggest_only=True)
for i, n in enumerate(['tuna', 'salmon', 'chicken']):
    put(c[0, i], f'objects/churu-{n}.png')
names = ['camera', 'mood', 'home', 'shop', 'album', 'ladder', 'deco', 'trophy', 'village', 'adopt', 'gear', 'clean']
ic = cells('redo-icons.png', 4, 3)
for i, n in enumerate(names):
    put(ic[i // 4, i % 4], f'icons/{n}.png', square=True)
