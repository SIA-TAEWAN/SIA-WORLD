"""시트(투명 배경)에서 덩어리를 찾아 격자 칸으로 묶는다. scipy 없이 PIL + numpy 만 쓴다.

groups(path, cols, rows, erase=()) → 칸 번호(줄 → 왼쪽 순) 별 { 'img': RGBA 조각, 'box': 시트 좌표 } (없으면 None)
 - 1/4 크기로 줄인 알파에서 덩어리를 찾고(가까운 조각이 붙는다), 큰 덩어리는 가운데가 들어 있는 칸으로,
   작은 조각(반짝이 · 돌 · 사슬)은 가장 가까운 큰 덩어리의 칸으로 보낸다.
"""
from collections import deque
from PIL import Image
import numpy as np

Q = 4          # 덩어리 찾기 축소 배율
ALPHA = 24     # 이보다 옅은 점은 버린다


def _label(mask):
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32)
    comps = []
    n = 0
    m = mask.tolist()
    L = lab.tolist()
    for y0 in range(h):
        row = m[y0]
        for x0 in range(w):
            if row[x0] and not L[y0][x0]:
                n += 1
                q = deque([(y0, x0)]); L[y0][x0] = n
                xa = xb = x0; ya = yb = y0; area = 0; sx = sy = 0
                while q:
                    y, x = q.popleft(); area += 1; sx += x; sy += y
                    if x < xa: xa = x
                    if x > xb: xb = x
                    if y < ya: ya = y
                    if y > yb: yb = y
                    for yy in (y - 1, y, y + 1):
                        if 0 <= yy < h:
                            mr = m[yy]; lr = L[yy]
                            for xx in (x - 1, x, x + 1):
                                if 0 <= xx < w and mr[xx] and not lr[xx]:
                                    lr[xx] = n; q.append((yy, xx))
                comps.append({'id': n, 'box': (xa, ya, xb + 1, yb + 1), 'area': area, 'c': (sx / area, sy / area)})
    return np.array(L, np.int32), comps


def load(path, erase=()):
    im = Image.open(path).convert('RGBA')
    arr = np.array(im)
    for (x0, y0, x1, y1) in erase:
        arr[y0:y1, x0:x1] = 0
    arr[arr[:, :, 3] < ALPHA] = 0
    return arr


def groups(path, cols, rows, erase=(), big_frac=0.2, verbose=False):
    arr = load(path, erase)
    H, W = arr.shape[:2]
    h, w = H // Q, W // Q
    a = arr[:h * Q, :w * Q, 3].reshape(h, Q, w, Q).max(axis=(1, 3)) > 0
    lab, comps = _label(a)
    comps = [c for c in comps if c['area'] >= 2]
    areas = sorted((c['area'] for c in comps), reverse=True)
    ref = areas[min(len(areas) - 1, cols * rows // 2)]          # 가운데쯤 되는 큰 덩어리 넓이
    big = [c for c in comps if c['area'] >= big_frac * ref]
    small = [c for c in comps if c['area'] < big_frac * ref]

    def cell_of(c):
        cx, cy = c['c']
        return min(rows - 1, int(cy * rows / h)) * cols + min(cols - 1, int(cx * cols / w))
    owner = {c['id']: cell_of(c) for c in big}
    for s in small:
        sx, sy = s['c']
        def dist(b):
            bx = min(max(sx, b['box'][0]), b['box'][2]); by = min(max(sy, b['box'][1]), b['box'][3])
            return (bx - sx) ** 2 + (by - sy) ** 2
        b = min(big, key=dist)
        if dist(b) < (140 / Q) ** 2:
            owner[s['id']] = owner[b['id']]
    if verbose:
        for c in sorted(big, key=lambda c: owner[c['id']]):
            print('  big cell', owner[c['id']], 'box', [v * Q for v in c['box']], 'area', c['area'] * Q * Q)
        for c in small:
            print('  small', owner.get(c['id']), 'box', [v * Q for v in c['box']], 'area', c['area'] * Q * Q)
    lut = np.full(lab.max() + 1, -1, np.int32)
    for i, cell in owner.items():
        lut[i] = cell
    cellmap = np.repeat(np.repeat(lut[lab], Q, axis=0), Q, axis=1)      # 원래 크기 점 → 칸
    out = []
    for k in range(cols * rows):
        m = cellmap == k
        if not m.any():
            out.append(None); continue
        ys, xs = np.where(m & (arr[:h * Q, :w * Q, 3] > 0))
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        cut = arr[y0:y1, x0:x1].copy()
        cut[~m[y0:y1, x0:x1]] = 0
        out.append({'img': Image.fromarray(cut), 'box': (int(x0), int(y0), int(x1), int(y1))})
    return out


def quant(im, colors=256):
    """투명도를 지키면서 색 수를 줄인다 (파일 크기)."""
    return im.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)


def on_checker(im, pad=0, dark=False):
    c1, c2 = ((60, 54, 70), (48, 44, 58)) if dark else ((150, 160, 150), (132, 142, 132))
    W, H = im.size[0] + pad * 2, im.size[1] + pad * 2
    bg = Image.new('RGBA', (W, H), c1 + (255,))
    px = bg.load()
    for y in range(0, H, 16):
        for x in range(0, W, 16):
            if (x // 16 + y // 16) % 2:
                for yy in range(y, min(H, y + 16)):
                    for xx in range(x, min(W, x + 16)):
                        px[xx, yy] = c2 + (255,)
    bg.alpha_composite(im.convert('RGBA'), (pad, pad))
    return bg
