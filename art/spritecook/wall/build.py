"""시아벽바둑 그림 만들기 (2026-12-18).

SpriteCook 에서 받은 원본(raw/ — git 에 없다, games/wall/spritecook-assets.json 의 asset id 로 다시 받는다)을
잘라 games/wall/src/art/ 에 webp 로 넣는다.

  python art/spritecook/wall/build.py

raw/board.png  나무 판 (1024², 틀 + 빈 단풍나무 면, 바깥에 군더더기)      → board.webp (틀을 9조각으로 얇게, 면은 늘려서)
raw/parts.png  가로 벽 2색 + 말 받침 2색 (1024², 회색 바탕)               → wall-h-a/b · wall-v-a/b · base-a/b .webp
raw/bg.png     한옥 마당 배경 (768×1376)                                   → bg.webp
raw/parts2.png 세로 벽 3색(파랑 · 분홍 · 금) + 금색 가로 벽 + 부서진 조각 (2048², 자홍 바탕, 2026-12-18 오후)
               → wall-v-a/b · wall-v-c · wall-h-c (금 = 벽 고르기 막대) · chips-a/b (조각 4개씩 한 줄) .webp
세로 벽은 위에서 내려다본 긴 막대 그림(parts2)을 쓴다: 벽돌마다 가운데 민무늬를 덜어 내 길이를 칸에 맞춘다 (누르지 않아 외곽선 굵기가 그대로).
(오전에는 가로 벽의 가운데 벽돌을 세 개 쌓아 만들었다 — 그 코드는 지웠다.)
"""
from collections import deque
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = Path(__file__).parent
RAW = HERE / 'raw'
OUT = HERE.parents[2] / 'games' / 'wall' / 'src' / 'art'
OUT.mkdir(parents=True, exist_ok=True)


def save(im, name, q=86):
    im.save(OUT / name, 'WEBP', quality=q, method=6)
    print(name, im.size, (OUT / name).stat().st_size)


# ---------- 판 ----------
# 화면(board.ts): 판 SIZE × SIZE 단위, 틀 두께 FRAME 단위. 그림은 단위당 S 픽셀.
SIZE, S = 730, 1.5
CORNER = 69                                     # 모서리 조각(원본 172px)이 화면에서 차지할 단위 → 틀 두께 약 46 단위


def board():
    src = Image.open(RAW / 'board.png').convert('RGB')
    x0, y0, x1, y1 = 58, 56, 968, 966          # 틀 바깥 테두리
    c = 172                                     # 모서리 조각 (틀 + 안쪽 둥근 모서리까지)
    fr = src.crop((x0, y0, x1, y1))
    w = fr.width
    n = round(SIZE * S)
    k = round(CORNER * S)
    out = Image.new('RGB', (n, n))
    mid = n - 2 * k
    def put(box, size, at):
        out.paste(fr.crop(box).resize(size, Image.LANCZOS), at)
    for (sx, dx, sw, dw) in ((0, 0, c, k), (c, k, w - 2 * c, mid), (w - c, n - k, c, k)):
        for (sy, dy, sh, dh) in ((0, 0, c, k), (c, k, w - 2 * c, mid), (w - c, n - k, c, k)):
            put((sx, sy, sx + sw, sy + sh), (dw, dh), (dx, dy))
    # 나뭇결이 칸 선보다 눈에 띄지 않게 면만 평균 색 쪽으로 절반쯤 눌러 준다
    e = round(54 * S)
    face = out.crop((e, e, n - e, n - e))
    mean = face.resize((1, 1), Image.BOX).resize(face.size)
    face = Image.blend(face, mean, 0.5)
    fm = Image.new('L', face.size, 0)
    ImageDraw.Draw(fm).rounded_rectangle((0, 0, face.width - 1, face.height - 1), radius=round(10 * S), fill=255)
    out.paste(face, (e, e), fm.filter(ImageFilter.GaussianBlur(3)))
    # 둥근 모서리 밖은 투명
    m = Image.new('L', (n * 2, n * 2), 0)
    ImageDraw.Draw(m).rounded_rectangle((2, 2, n * 2 - 3, n * 2 - 3), radius=round(40 * S * 2), fill=255)
    out.putalpha(m.resize((n, n), Image.LANCZOS))
    save(out, 'board.webp', 84)


# ---------- 벽 · 받침 ----------
def cut_bg(im, tol=44):
    """가장자리에서 이어진 바탕(회색)만 투명하게. 물건은 진한 외곽선으로 막혀 있다."""
    im = im.convert('RGBA')
    px = im.load()
    w, h = im.size
    def is_bg(p):
        r, g, b = p[:3]
        return max(r, g, b) - min(r, g, b) < tol and 70 < (r + g + b) / 3 < 215
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))
    while q:
        x, y = q.popleft()
        if x < 0 or y < 0 or x >= w or y >= h or seen[y * w + x]:
            continue
        if not is_bg(px[x, y]):
            continue
        seen[y * w + x] = 1
        q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    a = Image.frombytes('L', (w, h), bytes(255 if not s else 0 for s in seen))
    a = a.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    im.putalpha(a)
    return im


def tight(im):
    return im.crop(im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())


def parts():
    sheet = cut_bg(Image.open(RAW / 'parts.png'))
    quads = {'a': (0, 512), 'b': (512, 1024)}
    for side, (xa, xb) in quads.items():
        wall = tight(sheet.crop((xa, 150, xb, 420)))
        base = tight(sheet.crop((xa, 520, xb, 900)))
        save(wall.resize((176, round(176 * wall.height / wall.width)), Image.LANCZOS), f'wall-h-{side}.webp', 90)
        save(base.resize((176, round(176 * base.height / base.width)), Image.LANCZOS), f'base-{side}.webp', 90)


def key_magenta(im):
    """가장자리에서 이어진 자홍 바탕만 투명하게 (물건은 진한 외곽선으로 막혀 있다)."""
    im = im.convert('RGB')
    r, g, b = im.split()
    mag = ImageChops.subtract(ImageChops.darker(r, b), g)
    half = mag.resize((im.width // 2, im.height // 2), Image.BOX).point(lambda v: 255 if v > 90 else 0)
    ImageDraw.floodfill(half, (0, 0), 128)
    zone = half.point(lambda v: 255 if v == 128 else 0).filter(ImageFilter.MaxFilter(5)).resize(im.size, Image.NEAREST)
    soft = mag.point(lambda v: 255 if v < 60 else 0 if v > 150 else round(255 * (150 - v) / 90))
    a = Image.composite(soft, Image.new('L', im.size, 255), zone)
    edge = a.point(lambda v: 255 if 0 < v < 255 else 0)
    low = Image.merge('RGB', (ImageChops.darker(r, g.point(lambda v: min(255, v + 40))), g, ImageChops.darker(b, g.point(lambda v: min(255, v + 40)))))
    im = Image.composite(low, im, edge)
    im.putalpha(a)
    return im


def blobs(im, min_px=400):
    """투명 바탕 위의 떨어진 덩어리들의 네모 (4분의 1 크기 마스크에서 찾는다)"""
    q = 4
    m = im.getchannel('A').resize((im.width // q, im.height // q), Image.BOX).point(lambda v: 255 if v > 60 else 0)
    w, h = m.size
    px = m.load()
    out = []
    for y in range(h):
        for x in range(w):
            if px[x, y] != 255:
                continue
            ImageDraw.floodfill(m, (x, y), 100)
            box = m.point(lambda v: 255 if v == 100 else 0).getbbox()
            n = sum(1 for v in m.crop(box).tobytes() if v == 100)
            ImageDraw.floodfill(m, (x, y), 50)
            if n * q * q >= min_px:
                out.append((box[0] * q - q, box[1] * q - q, box[2] * q + q, box[3] * q + q))
    return out


# 세로 막대(parts2, 2048²)의 가로 줄 자리: 위 끝 · 벽돌 이음 둘 · 앞면이 시작하는 줄 · 아래 끝
V_ROWS = (197, 752, 1295, 1740, 1861)
V_KEEP = 150                                     # 벽돌마다 위 · 아래에서 남기는 줄 수 (가운데는 덜어 낸다)


def parts2():
    sheet = key_magenta(Image.open(RAW / 'parts2.png'))
    left = sheet.crop((0, 0, 1060, 2048))
    bars = sorted(blobs(left, 20000), key=lambda b: b[0])
    assert len(bars) == 3, bars
    for side, box in zip('abc', bars):
        bar = left.crop((box[0], 0, box[2], 2048))
        strips = []
        for i in range(3):
            y0, y1 = V_ROWS[i], V_ROWS[i + 1]
            strips += [(y0 if i else max(0, box[1]), y0 + V_KEEP), (y1 - V_KEEP, y1)]
        strips.append((V_ROWS[3], min(2048, box[3])))
        col = Image.new('RGBA', (bar.width, sum(b - a for a, b in strips)), (0, 0, 0, 0))
        y = 0
        for a, b in strips:
            col.alpha_composite(bar.crop((0, a, bar.width, b)), (0, y)); y += b - a
        col = tight(col)
        save(col.resize((64, round(64 * col.height / col.width)), Image.LANCZOS), f'wall-v-{side}.webp', 90)
    right = sheet.crop((1060, 0, 2048, 2048))
    rb = blobs(right, 3000)
    gold = max(rb, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
    wall = tight(right.crop(gold))
    save(wall.resize((176, round(176 * wall.height / wall.width)), Image.LANCZOS), 'wall-h-c.webp', 90)
    # 조각: 색(파랑 / 분홍)으로 나눠 큰 것 4개씩, 64px 칸 한 줄
    chips = {'a': [], 'b': []}
    for box in rb:
        if box == gold:
            continue
        c = tight(right.crop(box))
        r, g, b = c.convert('RGB').resize((1, 1), Image.BOX).getpixel((0, 0))
        chips['a' if b > r else 'b'].append(c)
    for side, lst in chips.items():
        lst = sorted(lst, key=lambda c: -c.width * c.height)[:4]
        assert len(lst) == 4, (side, len(lst))
        row = Image.new('RGBA', (64 * 4, 64), (0, 0, 0, 0))
        for i, c in enumerate(lst):
            k = 60 / max(c.size)
            c = c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)
            row.alpha_composite(c, (i * 64 + (64 - c.width) // 2, (64 - c.height) // 2))
        save(row, f'chips-{side}.webp', 88)


def bg():
    im = Image.open(RAW / 'bg.png').convert('RGB')
    save(im.resize((720, round(720 * im.height / im.width)), Image.LANCZOS), 'bg.webp', 80)


if __name__ == '__main__':
    board(); parts(); parts2(); bg()
