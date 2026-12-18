"""시아블록 그림 만들기: raw/ 의 SpriteCook 원본 (git 에 넣지 않음. asset id 는 games/block/spritecook-assets.json) →
  games/block/src/art/tiles.webp   기본 테마 블록 9색 (128×128 칸 3×3, SPIRITS 순서: 불 물 바람 / 번개 풀 땅 / 빛 어둠 하트). 얼굴 없음 — 정령 얼굴은 코드가 얹는다
  games/block/src/art/board.webp   기본 테마 판 바탕 (밤하늘 640×640)
  games/block/src/art/bg.webp      기본 테마 화면 바탕 (세로 540×968)

  games/block/src/art/tiles-<id>.webp · board-<id>.webp · bg-<id>.webp   파는 테마 5종 (jelly gem wood neon xmas) 의 같은 세 가지

  python art/spritecook/block/build.py        (raw/ 에 있는 원본만 다시 만든다)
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


THEMES = ('jelly', 'gem', 'wood', 'neon', 'xmas')


def theme_tiles(name):
    """파는 테마 블록 9색 (raw/tiles-<id>.png, 기본과 같은 3×3 차례 · 얼굴 없음) → src/art/tiles-<id>.webp.
    네온 빛 번짐 · 크리스마스 눈 모자처럼 몸통 밖으로 나온 것도 담게, 옅게라도 칠해진 곳 전체의 테두리 상자를 128 칸에 채운다"""
    im = Image.open(RAW / f'tiles-{name}.png').convert('RGBA')
    w, h = im.width / 3, im.height / 3
    sheet = Image.new('RGBA', (CELL * 3, CELL * 3), (0, 0, 0, 0))
    for i in range(9):
        c, r = i % 3, i // 3
        cell = im.crop((round(c * w), round(r * h), round((c + 1) * w), round((r + 1) * h)))
        a = np.array(cell.getchannel('A')) > 60
        cols = np.where(a.mean(axis=0) > 0.08)[0]
        rows = np.where(a.mean(axis=1) > 0.08)[0]
        box = (int(cols.min()), int(rows.min()), int(cols.max()) + 1, int(rows.max()) + 1)
        one = cell.crop(box).convert('RGBa').resize((CELL, CELL), Image.LANCZOS).convert('RGBA')
        sheet.alpha_composite(one, (c * CELL, r * CELL))
    save(sheet, f'tiles-{name}.webp', 90)


def theme_bg(name):
    im = Image.open(RAW / f'bg-{name}.png').convert('RGB')
    if name == 'neon':
        # 왼쪽 간판에 글자처럼 보이는 무늬가 있어 오른쪽 절반을 뒤집어 왼쪽에 쓴다 (시아상자와 같은 그림)
        half = im.crop((im.width // 2, 0, im.width, im.height))
        im.paste(half.transpose(Image.FLIP_LEFT_RIGHT), (0, 0))
    save(im.resize((540, 968), Image.LANCZOS), f'bg-{name}.webp', 78)


if __name__ == '__main__':
    if (RAW / 'tiles.png').exists():   # 기본 테마 원본이 있을 때만 다시 만든다
        tiles()
        save(Image.open(RAW / 'board.png').convert('RGB').resize((640, 640), Image.LANCZOS), 'board.webp', 82)
        save(Image.open(RAW / 'bg.png').convert('RGB').resize((540, 968), Image.LANCZOS), 'bg.webp', 82)
    # 파는 테마 5종 (2026-12-18 2차): raw/tiles-<id>.png · board-<id>.png · bg-<id>.png (화면 바탕은 시아상자 테마와 같은 그림)
    for t in THEMES:
        if (RAW / f'tiles-{t}.png').exists():
            theme_tiles(t)
        if (RAW / f'board-{t}.png').exists():
            save(Image.open(RAW / f'board-{t}.png').convert('RGB').resize((640, 640), Image.LANCZOS), f'board-{t}.webp', 80)
        if (RAW / f'bg-{t}.png').exists():
            theme_bg(t)
