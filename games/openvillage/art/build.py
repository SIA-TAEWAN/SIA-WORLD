"""SpriteCook 원본 시트(art/sheets/*.png) → 게임이 쓰는 그림(src/art/*.webp, shared/images/card-openvillage.*).

쓰는 법 (games/openvillage 에서):  python art/build.py
- art/sheets 의 원본 PNG 는 git 에 넣지 않는다 (.gitignore). 다시 받으려면 spritecook-assets.json 의 asset id 로.
- 시트를 칸(가로 3칸 · 3×2 · 4×3 · 3×3)으로 나눈다: 알파 덩어리를 찾아 그 가운데가 든 칸에 붙이므로 칸 금을 조금 넘은 그림도 잘리지 않는다.
  아주 작은 티끌만 지운다 (드론 · 반짝임처럼 떠 있는 조각은 그림의 일부라 남긴다).
- 건물(2×2) 은 256×352 칸의 아래 가운데에 놓는다. 한 건물의 1 · 2 · 3단계는 시트에서의 크기 차이를 거의 그대로 둔다 (1단계가 작다).
  랜드마크(3×3) 384×448, 장식(1칸) 160×224, 바닥 96×96, 아이콘 96×96.
- 줄일 때는 알파를 미리 곱해 가장자리에 배경색이 번지지 않게 하고 webp 로 저장한다.
"""
import os
from collections import deque

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SHEETS = os.path.join(HERE, 'sheets')
OUT = os.path.join(HERE, '..', 'src', 'art')
CARD = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-openvillage')

B = lambda t: [f'b-{t}-1', f'b-{t}-2', f'b-{t}-3']
PAIR = lambda a, b: ('g32', B(a) + B(b))
# 시트 → (칸 나누기, 칸마다 이름). None = 쓰지 않는 칸
SHEET = {
    # 도심 건물 20종 × 3단계
    'apartment': ('row3', B('apartment')), 'officetel': ('row3', B('officetel')), 'cafe': ('row3', B('cafe')),
    'bakery_restaurant': PAIR('bakery', 'restaurant'), 'store_mart': PAIR('store', 'mart'), 'gas_hospital': PAIR('gas', 'hospital'),
    'cinema_bank': PAIR('cinema', 'bank'), 'department_busstop': PAIR('department', 'busstop'), 'cctv_parking': PAIR('cctv', 'parking'),
    'park_library': PAIR('park', 'library'), 'school_firestation': PAIR('school', 'firestation'), 'cityhall': ('row3', B('cityhall')),
    # 미래 건물 20종 × 3단계
    'drone_robocafe': PAIR('drone', 'robocafe'), 'robofix_vrcenter': PAIR('robofix', 'vrcenter'), 'vfarm_spacefood': PAIR('vfarm', 'spacefood'),
    'robofactory_holotheater': PAIR('robofactory', 'holotheater'), 'smarttower_seahotel': PAIR('smarttower', 'seahotel'),
    'spacestation_autostop': PAIR('spacestation', 'autostop'), 'skygarden_solar': PAIR('skygarden', 'solar'),
    'dronepolice_holosquare': PAIR('dronepolice', 'holosquare'), 'maglev_teleport': PAIR('maglev', 'teleport'), 'climatedome_ailab': PAIR('climatedome', 'ailab'),
    # 랜드마크 10종 (3×3) + 공사 터 (3×3 · 2×2)
    'landA': ('row3', ['b-clocktower-1', 'b-ferris-1', 'b-spaceelevator-1']),
    'landB': ('row3', ['b-themepark-1', 'b-stadium-1', 'b-airport-1']),
    'landC': ('row3', ['b-palace-1', 'b-aquarium-1', 'b-skytower-1']),
    'landD': ('row3', ['b-launchpad-1', 'site-3', 'site-2']),
    # 도심 · 미래 장식 24종
    'decoUA': ('g32', ['d-streetlamp', 'd-citybench', 'd-fountain', 'd-flowerbed', 'd-streettree', 'd-vending']),
    'decoUB': ('g32', ['d-phonebooth', 'd-mailbox', 'd-bikerack', 'd-statue', 'd-busking', 'd-playground']),
    'decoFA': ('g32', ['d-hololamp', 'd-floatbench', 'd-laserfountain', 'd-glowtree', 'd-antigravpot', 'd-charger']),
    'decoFB': ('g32', ['d-dronepad', 'd-roboguard', 'd-neonart', 'd-teleportbox', 'd-cleanbot', 'd-telescope']),
    # 바닥 6종
    'floors': ('g32', ['f-dirt', 'f-asphalt', 'f-sidewalk', 'f-crosswalk', 'f-glowroad', 'f-glassfloor']),
    # 공사 터(1칸) · 강화 비계 · 망치 · 폐가 덮개(덩굴 · 널빤지 · 거미줄)
    'misc': ('g32', ['site-1', 'fx-scaffold', 'fx-hammer', 'ruin-vines', 'ruin-boards', 'ruin-web']),
    # 알바 미니게임: 주문 음식 12 (minigames.ts FOODS 순서) · 계산대 물건 8 (GOODS 순서) + 상자 쌓기 상자
    'foods': ('g43', [f'food-{i}' for i in range(12)]),
    'goods': ('g33', [f'goods-{i}' for i in range(8)] + ['box']),
}
GRID = {'row3': (3, 1), 'g32': (3, 2), 'g43': (4, 3), 'g33': (3, 3)}
# 그림에 들어간 글자 지우기: 시트 → [(x0, y0, x1, y1)] (원본 좌표). 식당 2단계의 'MENU' 세로 간판
ERASE = {'bakery_restaurant': [(532, 486, 574, 573)]}


def split(im, kind):
    """알파 덩어리(1/4 크기에서 셈)를 가운데가 든 칸에 붙여, 칸마다 그 덩어리만 남긴 그림을 돌려준다"""
    cols, rows = GRID[kind]
    q = 4
    alpha = im.getchannel('A')
    a = (np.array(alpha.resize((im.width // q, im.height // q), Image.BOX)) > 24).tolist()
    h, w = len(a), len(a[0])
    lab = [[0] * w for _ in range(h)]
    comps = []  # (area, cell)
    for y0 in range(h):
        for x0 in range(w):
            if not a[y0][x0] or lab[y0][x0]:
                continue
            n = len(comps) + 1
            lab[y0][x0] = n
            dq = deque([(y0, x0)])
            area = sx = sy = 0
            while dq:
                y, x = dq.popleft()
                area += 1
                sx += x
                sy += y
                for yy in (y - 1, y, y + 1):
                    for xx in (x - 1, x, x + 1):
                        if 0 <= yy < h and 0 <= xx < w and a[yy][xx] and not lab[yy][xx]:
                            lab[yy][xx] = n
                            dq.append((yy, xx))
            cx, cy = sx / area / w, sy / area / h
            comps.append((area, min(rows - 1, int(cy * rows)) * cols + min(cols - 1, int(cx * cols))))
    out = []
    lab = np.array(lab, np.int32)
    full = np.array(alpha)
    for cell in range(cols * rows):
        mine = [(i + 1, c[0]) for i, c in enumerate(comps) if c[1] == cell]
        if not mine:
            out.append(None)
            continue
        big = max(ar for _, ar in mine)
        keep = np.zeros(len(comps) + 1, bool)
        for n, ar in mine:
            keep[n] = ar >= max(4, big * 0.003)
        # 덩어리 둘레를 조금(4px) 넓혀 외곽선이 잘리지 않게
        m = Image.fromarray((keep[lab] * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).resize((w * q, h * q), Image.NEAREST)
        mm = np.zeros_like(full)
        mm[:h * q, :w * q] = np.array(m)
        one = im.copy()
        one.putalpha(Image.fromarray(np.minimum(full, mm)))
        box = one.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
        out.append(one.crop(box) if box else None)
    return out


def shrink(src, w, h):
    return src.convert('RGBa').resize((max(1, w), max(1, h)), Image.LANCZOS).convert('RGBA')


def place(src, W, H, k, bottom):
    small = shrink(src, round(src.width * k), round(src.height * k))
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    canvas.paste(small, ((W - small.width) // 2, H - bottom - small.height))
    return canvas


def fit(src, W, H, fw, fh):
    return min(W * fw / src.width, H * fh / src.height)


def save(im, name, q=86):
    im.save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=q, method=4, exact=False)


def floor(src):
    """바닥: 외곽선 안쪽만 잘라 칸을 꽉 채운다 (칸끼리 이어 붙는다)"""
    cut = round(min(src.size) * 0.07)
    inner = src.crop((cut, cut, src.width - cut, src.height - cut))
    out = Image.new('RGB', (96, 96))
    out.paste(shrink(inner, 96, 96).convert('RGB'))
    return out


def build():
    os.makedirs(OUT, exist_ok=True)
    n = 0
    for sheet, (kind, names) in SHEET.items():
        im = Image.open(os.path.join(SHEETS, sheet + '.png')).convert('RGBA')
        for x0, y0, x1, y1 in ERASE.get(sheet, []):
            im.paste((0, 0, 0, 0), (x0, y0, x1, y1))
        cells = split(im, kind)
        assert len(cells) == len(names), sheet
        cols = GRID[kind][0]
        for i, (name, src) in enumerate(zip(names, cells)):
            if not name:
                continue
            assert src is not None, f'{sheet}: 빈 칸 {name}'
            if name.startswith('b-') and name.split('-')[1] in LAND:
                out = place(src, 384, 448, fit(src, 384, 448, 0.98, 0.97), 6)
            elif name.startswith('b-'):
                # 같은 건물 세 단계: 시트에서의 크기 차이를 살리되 작은 단계는 25% 까지만 키운다
                row = [c for c in cells[i - i % cols:i - i % cols + cols] if c is not None]
                k_row = min(fit(c, 256, 352, 0.98, 0.97) for c in row)
                out = place(src, 256, 352, min(fit(src, 256, 352, 0.98, 0.97), k_row * 1.25), 6)
            elif name.startswith('d-'):
                out = place(src, 160, 224, fit(src, 160, 224, 0.92, 0.94), 8)
            elif name.startswith('f-'):
                floor(src).save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=88, method=4)
                n += 1
                continue
            elif name.startswith('site-'):
                W = {'site-1': 160, 'site-2': 256, 'site-3': 384}[name]
                k = W * 0.98 / src.width
                out = place(src, W, round(src.height * k) + 4, k, 2)
            elif name == 'fx-scaffold':
                k = 256 / src.width
                out = place(src, 256, round(src.height * k), k, 0)
            elif name.startswith('ruin-'):
                k = 160 / src.width
                out = place(src, 160, round(src.height * k), k, 0)
            else:  # 아이콘
                out = place(src, 96, 96, fit(src, 96, 96, 0.94, 0.94), 3)
            save(out, name)
            n += 1
    print(n, '장')


def card():
    """로비 카드: 16:9 원본의 가운데를 16:10 으로 잘라 640×400"""
    src = Image.open(os.path.join(SHEETS, 'card.png')).convert('RGB')
    w = round(src.height * 1.6)
    x = (src.width - w) // 2
    im = src.crop((x, 0, x + w, src.height)).resize((640, 400), Image.LANCZOS)
    im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(CARD + '.png', optimize=True)
    im.save(CARD + '.webp', 'WEBP', quality=84, method=4)


LAND = {'clocktower', 'ferris', 'spaceelevator', 'themepark', 'stadium', 'airport', 'palace', 'aquarium', 'skytower', 'launchpad'}

if __name__ == '__main__':
    build()
    card()
