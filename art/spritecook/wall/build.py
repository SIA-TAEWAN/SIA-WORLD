"""시아벽바둑 그림 만들기 (2026-12-18).

SpriteCook 에서 받은 원본(raw/ — git 에 없다, games/wall/spritecook-assets.json 의 asset id 로 다시 받는다)을
잘라 games/wall/src/art/ 에 webp 로 넣는다.

  python art/spritecook/wall/build.py

raw/board.png  나무 판 (1024², 틀 + 빈 단풍나무 면, 바깥에 군더더기)      → board.webp (틀을 9조각으로 얇게, 면은 늘려서)
raw/parts.png  가로 벽 2색 + 말 받침 2색 (1024², 회색 바탕)               → wall-h-a/b · wall-v-a/b · base-a/b .webp
raw/bg.png     한옥 마당 배경 (768×1376)                                   → bg.webp
세로 벽은 가로 벽의 가운데 벽돌 하나를 잘라 세 개를 위로 쌓아 만든다 (받은 세로 그림은 원근이 어색해서 쓰지 않음).
"""
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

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
        # 세로 벽: 가운데 벽돌 하나 → 좁혀서 세 개를 위로 쌓는다 (윗면만 보이게 겹치고, 맨 아래만 앞면이 보인다)
        w3 = wall.width / 3
        brick = wall.crop((round(w3 * 0.955), 0, round(w3 * 2.045), wall.height))
        # 잘린 옆 모서리를 둥글게
        m = Image.new('L', brick.size, 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, brick.width - 1, brick.height - 1), radius=round(brick.width * 0.16), fill=255)
        brick.putalpha(Image.composite(brick.getchannel('A'), Image.new('L', brick.size, 0), m))
        bw = 96
        brick = brick.resize((bw, round(bw * 1.22 * brick.height / brick.width)), Image.LANCZOS)
        step = round(brick.height * 0.56)
        col = Image.new('RGBA', (bw, step * 2 + brick.height), (0, 0, 0, 0))
        for i in range(3):
            col.alpha_composite(brick, (0, i * step))
        # 잘린 옆면에 외곽선이 없어서 실루엣 둘레에 갈색 선을 두른다
        pad = 5
        big = Image.new('RGBA', (col.width + pad * 2, col.height + pad * 2), (0, 0, 0, 0))
        big.alpha_composite(col, (pad, pad))
        ring = big.getchannel('A').point(lambda v: 255 if v > 90 else 0).filter(ImageFilter.MaxFilter(pad * 2 + 1)).filter(ImageFilter.GaussianBlur(0.7))
        line = Image.new('RGBA', big.size, (42, 26, 16, 255)); line.putalpha(ring)
        line.alpha_composite(big)
        col = line
        save(col.resize((60, round(60 * col.height / col.width)), Image.LANCZOS), f'wall-v-{side}.webp', 90)


def bg():
    im = Image.open(RAW / 'bg.png').convert('RGB')
    save(im.resize((720, round(720 * im.height / im.width)), Image.LANCZOS), 'bg.webp', 80)


if __name__ == '__main__':
    board(); parts(); bg()
