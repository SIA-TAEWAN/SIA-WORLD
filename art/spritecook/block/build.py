"""시아블록 그림 만들기: raw/ 의 SpriteCook 원본 (git 에 넣지 않음. asset id 는 games/block/spritecook-assets.json) →
  games/block/src/art/tiles.webp   기본 테마 블록 9색 (128×128 칸 3×3, SPIRITS 순서: 불 물 바람 / 번개 풀 땅 / 빛 어둠 하트). 얼굴 없음 — 정령 얼굴은 코드가 얹는다
  games/block/src/art/board.webp   기본 테마 판 바탕 (밤하늘 640×640)
  games/block/src/art/bg.webp      기본 테마 화면 바탕 (세로 540×968)

  python art/spritecook/block/build.py        (raw/tiles.png · board.png · bg.png 가 있어야 한다)
"""
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
RAW = HERE / 'raw'
OUT = HERE.parents[2] / 'games' / 'block' / 'src' / 'art'
CELL = 128


def tiles():
    im = Image.open(RAW / 'tiles.png').convert('RGBA')
    w, h = im.width / 3, im.height / 3
    sheet = Image.new('RGBA', (CELL * 3, CELL * 3), (0, 0, 0, 0))
    for i in range(9):
        c, r = i % 3, i // 3
        cell = im.crop((round(c * w), round(r * h), round((c + 1) * w), round((r + 1) * h)))
        # 블록 = 불투명한 곳의 테두리 상자 (옆 칸 조각이 묻어 있으면 줄 · 열의 절반 넘게 찬 곳만)
        a = np.array(cell.getchannel('A')) > 128
        cols = np.where(a.mean(axis=0) > 0.5)[0]
        rows = np.where(a.mean(axis=1) > 0.5)[0]
        box = (int(cols.min()), int(rows.min()), int(cols.max()) + 1, int(rows.max()) + 1)
        one = cell.crop(box).convert('RGBa').resize((CELL, CELL), Image.LANCZOS).convert('RGBA')
        print(i, 'box', box)
        sheet.alpha_composite(one, (c * CELL, r * CELL))
    save(sheet, 'tiles.webp', 90)


def save(im, name, q):
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(OUT / name, 'WEBP', quality=q, method=6)
    print(OUT / name, (OUT / name).stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    tiles()
    save(Image.open(RAW / 'board.png').convert('RGB').resize((640, 640), Image.LANCZOS), 'board.webp', 82)
    save(Image.open(RAW / 'bg.png').convert('RGB').resize((540, 968), Image.LANCZOS), 'bg.webp', 82)
