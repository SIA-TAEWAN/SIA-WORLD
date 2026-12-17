"""SpriteCook 원본 → 게임이 쓰는 그림 (원본 PNG 는 저장소에 넣지 않는다. asset id 는 spritecook-assets.json).

쓰는 법 (games/bls 에서):
    python scripts/art.py fluffs <솜뭉치 시트.png>   # 4×2 시트 → public/art/fluffs.webp (256×256 칸 4×2)
    python scripts/art.py card <카드 그림.png>       # 16:9 → shared/images/card-bls.png (640×400), 그 뒤 저장소 맨 위에서
                                                     #   python scripts/make-webp.py shared/images/card-bls.png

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


if __name__ == '__main__':
    {'fluffs': fluffs, 'card': card}[sys.argv[1]](sys.argv[2])
