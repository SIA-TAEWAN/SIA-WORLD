"""시아보글 판 그림 (발판 · 거품 · 적 탄 · 하트 · 십자가 · 다이아몬드 · 불꽃) 굽기.

  python art/spritecook/bubble/build.py <raw 폴더>

raw 폴더 = SpriteCook 에서 받은 원본 PNG (git 에 넣지 않는다, asset id 는 games/bubble/spritecook-assets.json):
  tile-01.png … tile-12.png  지역별 발판 2×2 (윗줄 = 윗면 있는 블록 2종, 아랫줄 = 속 블록 2종)
  bubbles.png                2×2: 빈 거품 · 물 / 천둥 · 불
  things.png                 2×2: 돌 · 술병 / 구슬 · 하트
  crosses.png                2×2: 불십자가 · 물십자가 / 천둥십자가 · 다이아몬드
  flames.png                 위 = 불뿜기 줄기, 아래 = 불십자가 불꽃
결과: games/bubble/public/art/*.webp
"""
import math
import sys
from pathlib import Path
from PIL import Image

RAW = Path(sys.argv[1])
OUT = Path(__file__).resolve().parents[3] / 'games' / 'bubble' / 'public' / 'art'
TILE = 64


def cut(im, box):
    """box 안에서 그림이 있는 부분만"""
    part = im.crop(box)
    bb = part.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox()
    return part.crop(bb)


def quads(im):
    w, h = im.size
    return [cut(im, (x, y, x + w // 2, y + h // 2)) for y in (0, h // 2) for x in (0, w // 2)]


def fit(im, w, h, stretch=1.0):
    """가운데 맞춰 w × h 안에 (stretch 만큼은 비율을 늘려도 된다)"""
    k = min(w / im.width, h / im.height)
    nw, nh = im.width * k, im.height * k
    nw, nh = min(w, nw * stretch), min(h, nh * stretch)
    r = im.resize((max(1, round(nw)), max(1, round(nh))), Image.LANCZOS)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.paste(r, ((w - r.width) // 2, (h - r.height) // 2))
    return out


def save(im, name, q=90):
    im.save(OUT / f'{name}.webp', quality=q, method=6)
    print(name, im.size, (OUT / f'{name}.webp').stat().st_size)


# 발판: 가로 4칸(윗면 A · 윗면 B · 속 A · 속 B) × 세로 12지역
atlas = Image.new('RGBA', (TILE * 4, TILE * 12), (0, 0, 0, 0))
for r in range(12):
    for i, t in enumerate(quads(Image.open(RAW / f'tile-{r + 1:02d}.png').convert('RGBA'))):
        atlas.paste(t.resize((TILE, TILE), Image.LANCZOS), (i * TILE, r * TILE))
save(atlas, 'tiles', 88)

# 거품: 빈 거품은 속이 비치게 (가운데 옅게 → 테두리 쪽 진하게), 나머지는 그대로
empty, water, thunder, fire = [b.resize((128, 128), Image.LANCZOS) for b in quads(Image.open(RAW / 'bubbles.png').convert('RGBA'))]
px = empty.load()
for y in range(128):
    for x in range(128):
        d = math.hypot(x - 63.5, y - 63.5) / 64
        if d < 0.86:
            r, g, b, a = px[x, y]
            k = 0.16 + 0.5 * (d / 0.86) ** 3
            if d > 0.78:  # 테두리로 부드럽게 이어지게
                k += (1 - k) * (d - 0.78) / 0.08
            px[x, y] = (r, g, b, round(a * k))
save(empty, 'bub-empty')
save(water, 'bub-water')
save(thunder, 'bub-thunder')
save(fire, 'bub-fire')

rock, bottle, orb, heart = quads(Image.open(RAW / 'things.png').convert('RGBA'))
save(fit(rock, 64, 64), 'shot-rock')
save(fit(bottle, 64, 64), 'shot-bottle')
save(fit(orb, 64, 64), 'shot-orb')
save(fit(heart, 72, 66, 1.1), 'heart')

cf, cw, ct, dia = quads(Image.open(RAW / 'crosses.png').convert('RGBA'))
save(fit(cf, 96, 96), 'item-cross-fire')
save(fit(cw, 96, 96), 'item-cross-water')
save(fit(ct, 96, 96), 'item-cross-thunder')
save(fit(dia, 96, 96), 'item-diamond')

fl = Image.open(RAW / 'flames.png').convert('RGBA')
w, h = fl.size
save(fit(cut(fl, (0, 0, w, h // 2)), 192, 64, 1.3), 'shot-fire')
save(fit(cut(fl, (0, h // 2, w, h)), 144, 80, 1.25), 'fireball')
