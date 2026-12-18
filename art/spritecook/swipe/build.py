"""시아스와이프 그림 만들기 (2026-12-18).

SpriteCook 에서 받은 원본(raw/ — git 에 없다, games/swipe/spritecook-assets.json 의 asset id 로 다시 받는다)을
잘라 games/swipe/src/art/ 에 webp 로 넣는다.

  python art/spritecook/swipe/build.py

raw/tiles.png  타일 바탕 16장 (2048², 4×4, 자홍 바탕) → tiles.webp (위 세 줄 12장, 240px 칸 4×3: 1 · 2 · 3 · 6 / 12 · 24 · 48 · 96 / 192 · 384 · 768 · 그 위)
raw/board.png  밤하늘 판 바닥 (1024²)                   → board.webp (640²)
raw/bg.png     정령 들판 배경 (768×1376)                 → bg.webp

파는 테마 5종 (2026-12-18 오후, jelly · gem · wood · neon · xmas) — python art/spritecook/swipe/build.py themes
raw/tiles-<id>.png  기본 시트를 reference 로 같은 자리 · 같은 색에 재질만 바꾼 16장 (2048², 4×4, 자홍 바탕)
                    → tiles-<id>.webp (240px 칸 4×4: 위 세 줄 = 타일 12장, 맨 아래 줄 = 판의 빈 칸 4장 — 0 · 2번째를 쓴다)
raw/bg-<id>.png     테마 화면 바탕 (768×1376) → bg-<id>.webp
"""
from pathlib import Path
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = Path(__file__).parent
RAW = HERE / 'raw'
OUT = HERE.parents[2] / 'games' / 'swipe' / 'src' / 'art'
OUT.mkdir(parents=True, exist_ok=True)
CELL = 240


def save(im, name, q=86):
    im.save(OUT / name, 'WEBP', quality=q, method=6)
    print(name, im.size, (OUT / name).stat().st_size)


def key_magenta(im):
    """자홍(#FF00FF) 바탕을 투명하게: 자홍에 가까울수록 투명, 가장자리의 자홍 물은 뺀다."""
    im = im.convert('RGB')
    r, g, b = im.split()
    # 자홍다움 = min(r, b) - g (자홍 255, 다른 색은 낮다)
    mag = ImageChops.subtract(ImageChops.darker(r, b), g)
    a = mag.point(lambda v: 255 if v < 60 else 0 if v > 150 else round(255 * (150 - v) / 90))
    # 물 빼기: 반투명한 가장자리는 r · b 를 g 쪽으로 낮춘다
    edge = a.point(lambda v: 255 if 0 < v < 255 else 0)
    low = Image.merge('RGB', (ImageChops.darker(r, g.point(lambda v: min(255, v + 40))), g, ImageChops.darker(b, g.point(lambda v: min(255, v + 40)))))
    im = Image.composite(low, im, edge)
    im.putalpha(a)
    return im


def run(line, th=76):
    """값이 th 를 넘는 가장 긴 이어진 구간 [처음, 끝)"""
    best, start = (0, 0), None
    for i, v in enumerate(list(line) + [0]):
        if v > th and start is None:
            start = i
        elif v <= th and start is not None:
            if i - start > best[1] - best[0]:
                best = (start, i)
            start = None
    return best


def tiles():
    sheet = key_magenta(Image.open(RAW / 'tiles.png'))
    w = sheet.width // 4
    out = Image.new('RGBA', (CELL * 4, CELL * 3), (0, 0, 0, 0))
    for row in range(3):
        for col in range(4):
            c = sheet.crop((col * w, row * w, (col + 1) * w, (row + 1) * w))
            # 타일 몸통만: 불투명한 점이 30% 넘는 줄 · 열이 가장 길게 이어진 곳 (이웃 타일의 끄트머리 · 가는 선이 끼어든 것은 뺀다)
            m = c.getchannel('A').point(lambda v: 255 if v > 60 else 0)
            cols = run(m.resize((w, 1), Image.BOX).tobytes())
            rows = run(m.resize((1, w), Image.BOX).tobytes())
            c = c.crop((cols[0], rows[0], cols[1], rows[1]))
            # 칸에 꽉 차게 (가로 · 세로 따로 맞춘다 — 타일마다 여백이 조금씩 달라서)
            c = c.resize((CELL - 8, CELL - 8), Image.LANCZOS)
            out.alpha_composite(c, (col * CELL + 4, row * CELL + 4))
    save(out, 'tiles.webp', 90)


def key_flood(im):
    """자홍 바탕을 투명하게 (파는 테마 시트용): 가장자리에서 이어진 자홍만 지운다 — 네온 분홍 · 보라 줄처럼 자홍에 가까운 색이 타일 안에 있어도 남는다."""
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


THEMES = ['jelly', 'gem', 'wood', 'neon', 'xmas']


def theme_tiles(t):
    sheet = key_flood(Image.open(RAW / f'tiles-{t}.png'))
    w = sheet.width // 4
    out = Image.new('RGBA', (CELL * 4, CELL * 4), (0, 0, 0, 0))
    for row in range(4):
        for col in range(4):
            c = sheet.crop((col * w, row * w, (col + 1) * w, (row + 1) * w))
            m = c.getchannel('A').point(lambda v: 255 if v > 60 else 0)
            cols = run(m.resize((w, 1), Image.BOX).tobytes())
            rows = run(m.resize((1, w), Image.BOX).tobytes())
            c = c.crop((cols[0], rows[0], cols[1], rows[1]))
            c = c.resize((CELL - 8, CELL - 8), Image.LANCZOS)
            out.alpha_composite(c, (col * CELL + 4, row * CELL + 4))
    save(out, f'tiles-{t}.webp', 88)


def theme_bg(t):
    im = Image.open(RAW / f'bg-{t}.png').convert('RGB')
    save(im.resize((720, round(720 * im.height / im.width)), Image.LANCZOS), f'bg-{t}.webp', 78)


def themes():
    for t in THEMES:
        theme_tiles(t); theme_bg(t)


def board():
    save(Image.open(RAW / 'board.png').convert('RGB').resize((640, 640), Image.LANCZOS), 'board.webp', 82)


def bg():
    im = Image.open(RAW / 'bg.png').convert('RGB')
    save(im.resize((720, round(720 * im.height / im.width)), Image.LANCZOS), 'bg.webp', 80)


if __name__ == '__main__':
    if 'themes' in sys.argv:
        themes()
    else:
        tiles(); board(); bg(); themes()
