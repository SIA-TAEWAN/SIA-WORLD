"""
시아의탑 칼 레이어 (Fable 5.2 손도트, 2026-11-30): 허리에 차는 환도.
SpriteCook 크레딧이 생기면 다시 그린다 (art/spritecook/REDRAW-QUEUE.md 8번).

  python games/tower/art/sword.py            # public/art/char/sword_{m,f}.png · swordBack_{m,f}.png 을 다시 만든다
  python games/tower/art/sword.py <폴더>      # 확인용 확대 그림(sword-*.png: 2등신으로 바꾼 뒤 겹친 모습)도 그 폴더에 만든다

규격은 games/tower/ASSETS.md 의 "칼 레이어": 512×320 (64×80 칸, 가로 8 × 세로 4), 다른 캐릭터 레이어와 같은 칸 · 같은 자세.
  swordBack_<성별> = 몸 뒤에 그릴 칼 (layerNames 의 맨 앞), sword_<성별> = 몸 · 옷 · 머리 위에 그릴 칼 (맨 뒤).
  0~4 칸은 칼집째 허리에 차고, 5~7 칸은 손에 쥐고 휘두른다. 왼쪽 줄(1)은 오른쪽 줄(2)을 뒤집은 것 (몸 · 옷 시트도 그렇다).

시트는 2등신으로 바꾸기 전 좌표다 (src/art/load.ts 의 chibifyOne 이 실행할 때 모든 레이어를 같이 바꾼다: 턱 위는 키우고 아래는 줄인다).
칼은 곧은 물건이라 그대로 그리면 턱 높이에서 꺾이고 굵기가 달라진다. 그래서 칼의 방향 · 길이는 **바꾼 뒤의 좌표**(화면에 보이는 모습)로 정하고,
render 가 그 모양이 나오도록 원본 좌표로 되돌려 그린다 — CHIBI 값이나 얼굴의 턱 높이가 바뀌면 이 파일을 다시 돌려야 한다.

남녀 몸은 신발만 달라 손 자리가 같다 — 남녀 시트는 같은 그림이다 (코드가 성별마다 한 장씩 읽으므로 파일은 따로 둔다).
무작위가 없어 몇 번을 돌려도 같은 파일이 나온다.
"""
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
CHAR = ROOT / 'games/tower/public/art/char'
FW, FH, COLS, ROWS = 64, 80, 8, 4


def hx(h):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), 255)


OUT = hx('#2a1a10')        # --outline (캐릭터 테두리와 같은 진한 갈색)
GOLD = hx('#ffd34d')       # --primary: 코등이 · 칼집 장식
GOLD_L = hx('#ffe066')     # --primary-light
GOLD_D = hx('#f0a500')     # --primary-deep
WHITE = hx('#ffffff')      # 칼날의 밝은 반사 한 줄
STEEL = hx('#c5d0d8')      # 칼날
STEEL_D = hx('#9aa7b0')    # 칼날 그늘 (sheets.ts 의 SWORD.edge)
GRIP = hx('#5a3520')       # 손잡이 (sheets.ts 의 SWORD.grip)
GRIP_L = hx('#8a5a34')
SHEATH = hx('#3b2a20')     # 칼집 (sheets.ts 의 SWORD.sheath)
SHEATH_L = hx('#6b4226')   # 칼집의 밝은 줄


def bar(ox, oy, dx, dy, shape, curve=0.0):
    """(ox, oy) 에서 (dx, dy) 방향으로 뻗는 막대. shape(t, s) → 색 또는 None (t = 길이 쪽, s = 너비 쪽 거리). 점 (x, y) 의 색을 주는 함수를 돌려준다."""
    n = math.hypot(dx, dy)
    ux, uy = dx / n, dy / n

    def at(x, y):
        px, py = x - ox, y - oy
        t = px * ux + py * uy
        s = -px * uy + py * ux
        if t > 0:
            s -= curve * t * t              # 환도의 얕은 휨
        return shape(t, s)
    return at


def outline(cell):
    """그림 바깥에 1px 진한 갈색 테두리 (캐릭터 레이어와 같은 방식)"""
    a = cell[..., 3] > 0
    pad = np.pad(a, 1)
    near = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    cell[near & ~a] = OUT


# ---- 2등신 변환 (src/art/load.ts 의 CHIBI · chibifyOne 과 같은 셈) ----
CHIBI = dict(headX=1.22, headY=1.36, body=0.72)


def js_round(v):
    return math.floor(v + 0.5)


class Zone:
    """한 칸의 턱 높이(neck)로 정해지는 변환: 원본 픽셀 → 2등신으로 바꾼 뒤의 자리 (둘 다 픽셀 가운데가 정수인 좌표)"""

    def __init__(self, neck):
        self.neck = neck
        self.body_h = js_round((FH - neck) * CHIBI['body'])
        self.head_w = js_round(FW * CHIBI['headX'])
        self.head_h = js_round(neck * CHIBI['headY'])
        self.by = FH - self.body_h
        self.hx0 = (FW - self.head_w) / 2
        self.hy0 = self.by - self.head_h + 1

    def to(self, x, y):
        if y + 0.5 < self.neck:
            return (self.hx0 + (x + 0.5) * self.head_w / FW - 0.5, self.hy0 + (y + 0.5) * self.head_h / self.neck - 0.5)
        return (x, self.by + (y + 0.5 - self.neck) * self.body_h / (FH - self.neck) - 0.5)


def render(at, zone):
    """
    바꾼 뒤의 좌표로 정한 칼(at)을 원본 시트 칸에 그린다 — 변환을 거치면 정한 모양이 나오게.
    턱 위(키워지는 쪽)는 원본 픽셀마다 옮겨 갈 자리의 색을 찍고 원본에서 테두리를 두른다 (키워도 테두리가 끊기지 않는다).
    턱 아래(세로로 줄어드는 쪽)는 바꾼 뒤의 그림을 테두리까지 그린 다음, 원본의 각 줄에 그 줄이 옮겨 갈 줄을 그대로 적는다
    (줄일 때 어느 줄이 빠져도 테두리가 남는다).
    """
    after = np.zeros((FH, FW, 4), dtype=np.uint8)
    for y in range(FH):
        for x in range(FW):
            c = at(x, y)
            if c:
                after[y, x] = c
    outline(after)
    src = np.zeros((FH, FW, 4), dtype=np.uint8)
    for y in range(FH):
        for x in range(FW):
            c = at(*zone.to(x, y))
            if c:
                src[y, x] = c
    outline(src)
    for y in range(zone.neck, FH):
        src[y] = after[min(FH - 1, int(math.floor(zone.to(0, y)[1] + 0.5)))]
    return src


def held_at(hx_, hy, dx, dy, length=21.0, curve=0.003):
    """손에 쥔 칼: 손 가운데(hx, hy)에 손잡이, (dx, dy) 쪽으로 코등이 → 칼날. 손잡이 끝(뒤)에는 금빛 마개."""
    def shape(t, s):
        if -5.2 <= t < -3.6 and abs(s) <= 1.6:
            return GOLD_D
        if -3.6 <= t < 2.6 and abs(s) <= 1.1:
            return GRIP_L if s < 0 else GRIP
        if 2.6 <= t < 4.4 and abs(s) <= 3.6:
            return GOLD_L if abs(s) < 1.2 else GOLD if s < 0 else GOLD_D
        if 4.4 <= t <= length:
            w = 1.6 if t < length - 4 else 1.6 * (length - t) / 4 + 0.3
            if abs(s) <= w:
                return WHITE if s < -0.5 else STEEL if s < 0.6 and t < length - 2.5 else STEEL_D
        return None
    return bar(hx_, hy, dx, dy, shape, curve)


def hilt_at(ox, oy, dx, dy):
    """칼집에 든 칼의 손잡이: 칼집 입구(ox, oy)에서 칼집 반대쪽으로 코등이 · 손잡이 · 마개"""
    def shape(t, s):
        if -1.5 <= t < -0.1 and abs(s) <= 2.3:
            return GOLD
        if -5.6 <= t < -1.5 and abs(s) <= 1.1:
            return GRIP_L if s < 0 else GRIP
        if -7.0 <= t < -5.6 and abs(s) <= 1.1:
            return GOLD_D
        return None
    return bar(ox, oy, dx, dy, shape)


def sheath_at(ox, oy, dx, dy, length=15.0):
    """칼집: 입구(ox, oy)에서 (dx, dy) 쪽으로. 짙은 몸에 밝은 줄 하나, 입구 · 가운데 금빛 띠, 끝 장식"""
    def shape(t, s):
        if not -0.1 <= t <= length:
            return None
        if abs(s) > (1.6 if t < length - 2 else 1.1):
            return None
        if t > length - 2.4:
            return GOLD_D                     # 칼집 끝 장식
        if abs(t - length * 0.42) < 0.7:
            return GOLD                       # 가운데 금빛 띠
        return SHEATH_L if s < -0.5 else SHEATH
    return bar(ox, oy, dx, dy, shape)


# ---- 칸마다 칼 자리 ----
# 방향 · 길이와 허리에 찬 칼의 자리는 바꾼 뒤의 좌표(화면에 보이는 모습)다.
# 허리에 찬 칼 (0~4 칸): 줄 → 칼집 입구 (x, y) · 칼집 방향 · 길이 · 손잡이 레이어 · 칼집 레이어 · 걷기 칸마다 (dx, dy) 옮김
#   아래를 볼 때: 손잡이는 배 앞(앞 레이어), 칼집은 허리 뒤로 넘어가 옆구리 밖으로 나온다(뒤 레이어).
#   옆을 볼 때:   손잡이는 허리 뒤쪽 위로(앞), 칼집은 등 뒤로 비스듬히 빠진다(뒤).
#   위를 볼 때:   등허리에 비스듬히 찬 칼이 통째로 보인다(앞).
WORN = {
    0: dict(o=(40, 57), d=(1, 0.9), L=14, hilt='front', sheath='back', walk=[(0, 0), (2, 0), (-1, 0), (1, 0), (0, 0)]),
    2: dict(o=(24, 57), d=(-1, 0.6), L=14, hilt='front', sheath='back', walk=[(0, 0), (2, 0), (2, 0), (1, 0), (1, 0)]),
    3: dict(o=(28, 57), d=(-0.5, 1), L=13, hilt='front', sheath='front', walk=[(0, 0), (-1, 0), (0, 0), (-1, 0), (0, 0)]),
}
# 손에 쥔 칼 (5~7 칸): (줄, 칸) → 손 가운데 (x, y: 원본 시트 좌표, 옷 레이어의 손 픽셀에서 잰 것) · 칼날 방향 · 길이 · 레이어
#   칼 자국(GameScene.drawSlash)은 보는 쪽 ±63° 를 쓸고 지나간다: 아래 = 오른쪽 → 왼쪽, 옆 = 위 → 아래, 위 = 왼쪽 → 오른쪽.
#   위를 보는 줄은 칼이 몸 너머에 있어 뒤 레이어 (손이 손잡이를 덮는다). 앞 레이어의 칼은 손 픽셀 자리를 비워 주먹이 손잡이를 쥔다.
HELD = {
    (0, 5): (45.5, 18.5, 0.3, -1, 21, 'front'),     # 머리 옆으로 치켜든 칼
    (0, 6): (47, 51.5, 0.25, 1, 19, 'front'),       # 앞(아래)으로 내리친 칼
    (0, 7): (47, 52, -1, 0.6, 21, 'front'),         # 몸 앞을 가로질러 왼쪽으로 흘린 칼
    (2, 5): (46, 18, 0.15, -1, 21, 'front'),        # 머리 위로 든 칼
    (2, 6): (59.5, 36, 0.1, -1, 21, 'front'),       # 뻗은 팔 끝에 세운 칼 (손이 칸 오른쪽 끝이라 앞으로는 못 뻗는다)
    (2, 7): (48.5, 52.5, 1, 0.9, 19, 'front'),      # 앞 아래로 흘린 칼
    (3, 5): (17, 18, -0.3, -1, 21, 'back'),         # 왼쪽 위로 든 칼
    (3, 6): (54, 21, 0.1, -1, 21, 'back'),          # 오른쪽 위로 넘어간 칼
    (3, 7): (47.5, 53.5, 1, -0.85, 19, 'back'),     # 오른쪽 앞으로 흘린 칼
}


def load(name):
    return np.array(Image.open(CHAR / f'{name}.png').convert('RGBA'))


def frame(sheet, row, col):
    return sheet[row * FH:(row + 1) * FH, col * FW:(col + 1) * FW]


def skin_mask(px):
    """옷 레이어의 손 픽셀 (살색 · 붉은 그늘)"""
    r, g, b, a = (px[..., i].astype(int) for i in range(4))
    return (a > 0) & (r > 200) & (g > 95) & (g < 235) & (b > 70) & (b < 200) & (r - b > 40)


def hand_hole(outfits, row, col, hx_, hy, reach=5.5):
    """손 가운데 둘레의 손 픽셀 (옷 4벌의 합): 앞 레이어의 칼에서 비워 주먹이 손잡이를 덮게 한다."""
    m = np.zeros((FH, FW), dtype=bool)
    for o in outfits:
        m |= skin_mask(frame(o, row, col))
    yy, xx = np.mgrid[0:FH, 0:FW]
    return m & ((xx - hx_) ** 2 + (yy - hy) ** 2 <= reach * reach)


def chins_of(face):
    """칸마다 턱 높이 (얼굴 레이어의 아래 끝 + 1). 위를 보는 줄은 얼굴이 없어 아래를 보는 줄의 같은 칸 값"""
    def chin(col, row):
        ys = np.nonzero((frame(face, row, col)[..., 3] > 0).any(axis=1))[0]
        return int(ys.max()) + 1 if len(ys) else 0
    return [[chin(c, r) or chin(c, 0) or js_round(FH * 0.42) for c in range(COLS)] for r in range(ROWS)]


def build():
    outfits = [load(f'outfit_{i}') for i in range(4)]
    chins = chins_of(load('face_0'))
    for i in range(1, 4):                          # 얼굴 4종의 턱 높이가 같아야 칼 한 장으로 맞는다
        assert chins_of(load(f'face_{i}')) == chins, f'face_{i}: chin differs from face_0'
    front = np.zeros((FH * ROWS, FW * COLS, 4), dtype=np.uint8)
    back = np.zeros_like(front)
    sheets = {'front': front, 'back': back}

    def put(layer, row, col, cell):
        dst = frame(sheets[layer], row, col)
        on = cell[..., 3] > 0
        dst[on] = cell[on]

    for row, w in WORN.items():
        for col, (mx, my) in enumerate(w['walk']):
            zone = Zone(chins[row][col])
            o = (w['o'][0] + mx, w['o'][1] + my)
            put(w['sheath'], row, col, render(sheath_at(*o, *w['d'], w['L']), zone))
            put(w['hilt'], row, col, render(hilt_at(*o, *w['d']), zone))
    for (row, col), (x, y, dx, dy, length, layer) in HELD.items():
        zone = Zone(chins[row][col])
        cell = render(held_at(*zone.to(x, y), dx, dy, length), zone)
        if layer == 'front':
            cell[hand_hole(outfits, row, col, x, y)] = 0
        put(layer, row, col, cell)
    for sh in (front, back):                       # 왼쪽 줄 = 오른쪽 줄을 칸마다 뒤집은 것
        for col in range(COLS):
            frame(sh, 1, col)[:] = frame(sh, 2, col)[:, ::-1]
    return front, back


def chibify(sheet, chins):
    """확인용: chibifyOne 을 그대로 흉내 낸다 (가장 가까운 픽셀로 늘이고 줄인다)"""
    out = Image.new('RGBA', (FW * COLS, FH * ROWS), (0, 0, 0, 0))
    src = Image.fromarray(sheet)
    for r in range(ROWS):
        for c in range(COLS):
            z = Zone(chins[r][c])
            x0, y0 = c * FW, r * FH
            cell = Image.new('RGBA', (FW, FH), (0, 0, 0, 0))
            body = src.crop((x0, y0 + z.neck, x0 + FW, y0 + FH)).resize((FW, z.body_h), Image.NEAREST)
            cell.alpha_composite(body, (0, z.by))
            head = src.crop((x0, y0, x0 + FW, y0 + z.neck)).resize((z.head_w, z.head_h), Image.NEAREST)
            wide = Image.new('RGBA', (z.head_w, FH * 2), (0, 0, 0, 0))
            wide.alpha_composite(head, (0, FH + z.hy0))
            off = int(-z.hx0)
            cell.alpha_composite(wide.crop((off, FH, off + FW, FH * 2)))
            out.alpha_composite(cell, (x0, y0))
    return out


def preview(folder, front, back):
    folder.mkdir(parents=True, exist_ok=True)
    looks = [('m', 0, 0, 0), ('m', 2, 2, 3), ('f', 1, 0, 1), ('f', 3, 2, 2)]   # 성별 · 옷 · 머리 · 얼굴
    k = 3
    for sex, outfit, hair, face in looks:
        f = load(f'face_{face}')
        chins = chins_of(f)
        layers = [back, load(f'body_{sex}'), f, load(f'outfit_{outfit}'), load(f'hair_{sex}{hair}'), front]
        im = Image.new('RGBA', (FW * COLS, FH * ROWS), (143, 204, 155, 255))
        raw = im.copy()
        for layer in layers:
            im.alpha_composite(chibify(layer, chins))
            raw.alpha_composite(Image.fromarray(layer))
        for name, pic in (('sword', im), ('sword-raw', raw)):
            pic.resize((pic.width * k, pic.height * k), Image.NEAREST).save(folder / f'{name}-{sex}-outfit{outfit}.png')


def main():
    front, back = build()
    for sex in 'mf':
        Image.fromarray(front).save(CHAR / f'sword_{sex}.png')
        Image.fromarray(back).save(CHAR / f'swordBack_{sex}.png')
    print('sword_m/f.png, swordBack_m/f.png', front.shape[1], 'x', front.shape[0])
    if len(sys.argv) > 1:
        preview(Path(sys.argv[1]), front, back)
        print('preview:', sys.argv[1])


if __name__ == '__main__':
    main()
