"""SpriteCook 원본 → 게임이 쓰는 그림 (원본 PNG 는 저장소에 넣지 않는다. asset id 는 spritecook-assets.json).

쓰는 법 (games/bls 에서):
    python scripts/art.py fluffs <솜뭉치 시트.png>   # 4×2 시트 → public/art/fluffs.webp (256×256 칸 4×2)
    python scripts/art.py card <카드 그림.png>       # 16:9 → shared/images/card-bls.png (640×400), 그 뒤 저장소 맨 위에서
                                                     #   python scripts/make-webp.py shared/images/card-bls.png
    python scripts/art.py floor <바닥 칸.png>        # 기본 테마 바닥 칸 (누빔 방석) → public/art/floor.webp (160×160)
    python scripts/art.py props <소품 시트.png>      # 2×2 (나무 상자 · 쇠띠 상자 / 가시 내림 · 가시 올림) → public/art/props.webp
    python scripts/art.py bg <화면 바탕.png>         # 9:16 → src/art/bg.webp (540×968)
  (2026-12-18 원본은 art/spritecook/bls/raw/ 에 받는다 — git 에 넣지 않음)

솜뭉치 칸은 코드 그림(src/ui/art.ts body)과 같은 자리 · 크기로 맞춘다: 칸 256 = 코드의 130 단위,
몸통 가운데 (128, 142) · 몸통 너비 168. 그래야 코드로 그리는 눈 · 입이 같은 자리에 온다 (그림에는 얼굴이 없다).
"""
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CELL, BODY_W, CX, CY = 256, 168, 128, 142
# 코드 그림 몸통의 세로/가로 비 (가로 반지름 42 · 세로 39.5 단위)
ASPECT = 0.94


def fluffs(src):
    im = Image.open(src).convert('RGBA')
    w, h = im.width / 4, im.height / 2
    sheet = Image.new('RGBA', (CELL * 4, CELL * 2), (0, 0, 0, 0))
    for i in range(8):
        c, r = i % 4, i // 4
        cell = im.crop((round(c * w), round(r * h), round((c + 1) * w), round((r + 1) * h)))
        a = np.array(cell.getchannel('A')) > 24
        ys, xs = np.where(a)
        bottom = ys.max() + 1
        # 몸통 = 아래쪽 절반에서 가장 넓은 가로 폭 (머리 장식은 위쪽에 있다)
        low = a[(ys.min() + bottom) // 2:bottom]
        cols = np.where(low.any(axis=0))[0]
        x0, x1 = cols.min(), cols.max() + 1
        bw = x1 - x0
        k = BODY_W / bw
        small = cell.convert('RGBa').resize((round(cell.width * k), round(cell.height * k)), Image.LANCZOS).convert('RGBA')
        bcx, bcy = (x0 + x1) / 2 * k, (bottom - bw * ASPECT / 2) * k
        ox, oy = round(CX - bcx), round(CY - bcy)
        one = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
        one.alpha_composite(small, (max(0, ox), max(0, oy)), (max(0, -ox), max(0, -oy)))
        box = one.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
        # 칸 밖으로 잘린 것이 없는지 (가장자리에 닿으면 잘렸을 수 있다)
        assert box[0] > 0 and box[1] > 0 and box[2] < CELL and box[3] < CELL, (i, box)
        print(i + 1, 'body', bw, '→', BODY_W, 'bbox', box)
        sheet.alpha_composite(one, (c * CELL, r * CELL))
    out = os.path.join(HERE, '..', 'public', 'art', 'fluffs.webp')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sheet.save(out, 'WEBP', quality=90, method=6)
    print(out, os.path.getsize(out) // 1024, 'KB')


def card(src):
    im = Image.open(src).convert('RGB')
    w = round(im.height * 1.6)
    x = (im.width - w) // 2
    out = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-bls.png')
    im.crop((x, 0, x + w, im.height)).resize((640, 400), Image.LANCZOS).quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(out, optimize=True)
    print(out, os.path.getsize(out) // 1024, 'KB')


def _webp(im, *path, q=88):
    out = os.path.join(HERE, '..', *path)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, 'WEBP', quality=q, method=6)
    print(out, os.path.getsize(out) // 1024, 'KB')


def floor(src):
    im = Image.open(src).convert('RGB')
    m = round(im.width * 0.045)  # 방석 바깥의 어두운 모서리를 덜어 낸다 (둥근 모서리는 코드가 자른다)
    _webp(im.crop((m, m, im.width - m, im.height - m)).resize((160, 160), Image.LANCZOS), 'public', 'art', 'floor.webp')


# 소품 칸: 224×256 안에 몸통(판) 192×192 가 (16, 48) 에 온다 — 위 48 은 솟은 가시, 옆 · 아래 16 은 쇠 모서리가 넘치는 자리
PROP_W, PROP_H, PROP_BODY, PROP_X, PROP_Y = 224, 256, 192, 16, 48


def props(src):
    im = Image.open(src).convert('RGBA')
    w, h = im.width // 2, im.height // 2
    sheet = Image.new('RGBA', (PROP_W * 4, PROP_H), (0, 0, 0, 0))
    for i in range(4):
        cell = im.crop(((i % 2) * w, (i // 2) * h, (i % 2 + 1) * w, (i // 2 + 1) * h))
        a = np.array(cell.getchannel('A')) > 128
        # 몸통 = 줄 · 열의 절반 넘게 찬 곳 (가시 · 쇠 모서리는 넘친다)
        cols = np.where(a.mean(axis=0) > 0.5)[0]
        rows = np.where(a.mean(axis=1) > 0.5)[0]
        x0, x1, y0, y1 = cols.min(), cols.max() + 1, rows.min(), rows.max() + 1
        kx, ky = PROP_BODY / (x1 - x0), PROP_BODY / (y1 - y0)
        small = cell.convert('RGBa').resize((round(cell.width * kx), round(cell.height * ky)), Image.LANCZOS).convert('RGBA')
        ox, oy = round(PROP_X - x0 * kx), round(PROP_Y - y0 * ky)
        one = Image.new('RGBA', (PROP_W, PROP_H), (0, 0, 0, 0))
        one.alpha_composite(small, (max(0, ox), max(0, oy)), (max(0, -ox), max(0, -oy)))
        print(i, 'body', (x0, y0, x1, y1), 'bbox', one.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox())
        sheet.alpha_composite(one, (i * PROP_W, 0))
    _webp(sheet, 'public', 'art', 'props.webp', q=90)


def bg(src):
    _webp(Image.open(src).convert('RGB').resize((540, 968), Image.LANCZOS), 'src', 'art', 'bg.webp', q=82)


if __name__ == '__main__':
    {'fluffs': fluffs, 'card': card, 'floor': floor, 'props': props, 'bg': bg}[sys.argv[1]](sys.argv[2])
