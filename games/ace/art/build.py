"""SpriteCook 원본 시트(art/spritecook/*.webp) → 게임이 쓰는 그림(public/art/*.webp).
  WebP: 품질 88, 아이템(item-*)은 작은 그림이라 무손실. 다른 게임이 빌드할 때 가져가는 PNG_TOO 는 .png 도 같이 쓴다.

쓰는 법 (games/ace 에서):  python art/build.py
- 시트 한 장에 여러 그림이 빈 틈을 두고 놓여 있다. 투명한 줄(가로) → 투명한 칸(세로) 순서로
  가장 넓은 빈 틈을 골라 나누고, 각 그림의 투명 여백을 잘라 낸 뒤 BOX(너비, 높이) 안에 맞춰 줄인다.
- 원본은 저장소 용량 때문에 2048×2048 WebP(품질 95, 알파 그대로)로 바꿔 둔 것이다.
  처음 받은 PNG 가 필요하면 spritecook-assets.json 의 asset id 로 SpriteCook 에서 다시 받는다.
- 바닥(FLOORS, floor-*.webp)은 이어 붙이는 그림이라 자르지 않는다. 받은 그림은 위아래·좌우가 딱 맞지 않아서
  가장자리를 겹쳐 섞어(wrap) 이음매를 없애고, 총알이 잘 보이게 한 가지 색을 섞어(TONE) 차분하게 한 뒤 너비 512 로 줄인다.
  만든 뒤 art/floor-check.png (2×2 로 이어 붙인 확인용)를 본다.
- 끝에 art/preview.png (밝은 바탕 + 파일 이름, 보스에는 _shared/ace/boss-parts.ts 의 부위 점)를 만든다.
"""
import json
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'spritecook')
OUT = os.path.join(HERE, '..', 'public', 'art')
PARTS_TS = os.path.join(HERE, '..', '..', '..', 'supabase', 'functions', '_shared', 'ace', 'boss-parts.ts')
ALPHA = 24      # 이보다 옅은 알파는 빈 곳으로 본다
# 다른 게임이 import.meta.glob 으로 가져가는 그림 (games/traffic/src/ui/floors.ts · games/walk/src/assets.ts) — .png 도 남긴다
PNG_TOO = {'floor-sea', 'floor-cloud', 'floor-castle', 'floor-lava', 'item-clock'}


def save_art(im, name):
    """public/art/<name>.webp (+ PNG_TOO 면 <name>.png)"""
    rgb = im.convert('RGB') if im.mode == 'P' else im   # 바닥은 256색 팔레트 (PNG 는 그대로 팔레트로)
    if name.startswith('item-'):
        rgb.save(os.path.join(OUT, name + '.webp'), 'WEBP', lossless=True, quality=100, method=6)
    else:
        rgb.save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=88, method=6)
    if name in PNG_TOO:
        im.save(os.path.join(OUT, name + '.png'), optimize=True)

# 시트 → (줄마다의 그림 이름, (최대 너비, 최대 높이))
SHEETS = {
    'ships-a': ([['ship-rat', 'ship-ox'], ['ship-tiger', 'ship-rabbit']], (200, 230)),
    'ships-b': ([['ship-dragon', 'ship-snake'], ['ship-horse', 'ship-sheep']], (200, 230)),
    'ships-c': ([['ship-monkey', 'ship-rooster', 'ship-dog'], ['ship-pig', 'ship-cat']], (200, 230)),
    'boss-1-2': ([['boss-1', 'boss-2']], (480, 620)),
    'boss-3-5': ([['boss-3', 'boss-5']], (480, 620)),
    'boss-7-8': ([['boss-7', 'boss-8']], (480, 620)),
    'boss-9-10': ([['boss-9', 'boss-10']], (480, 620)),
    'boss-11-12': ([['boss-11', 'boss-12']], (480, 620)),
    'ground': ([['ground-bamboo', 'ground-sandtank', 'ground-gunboat'],
                ['ground-harbor', 'ground-ice', 'ground-ruin'],
                ['ground-lava', 'ground-swamp', 'ground-castle']], (120, 132)),
    'items': ([['item-p', 'item-b', 'item-coin'],
               ['item-coinbig', 'item-option', 'item-life'],
               ['item-clock', 'item-shield', 'item-star']], (64, 64)),
    # 잡몹 (2026-11-30, 위에서 본 모습): 지역 묶음 sea · forest · sky · sand · fire (+ 소형 castle = 12스테이지)
    'enemies-m': ([['enemy-medium-sea', 'enemy-medium-forest', 'enemy-medium-sky'],
                   ['enemy-medium-sand', 'enemy-medium-fire', 'enemy-carrier']], (192, 192)),
    'enemies-s': ([['enemy-small-sea', 'enemy-small-forest', 'enemy-small-sky'],
                   ['enemy-small-sand', 'enemy-small-fire', 'enemy-small-castle']], (128, 128)),
}
# 에이스 전용 바닥 (2026-12-01): 이름 → (섞을 색, 섞는 정도 0~1). 바다 2 · 구름 위 5 · 화산 11 · 하늘성 12 스테이지
FLOORS = {
    'floor-sea': ((0x5E, 0x9C, 0xC8), 0.25),
    'floor-cloud': ((0xA9, 0xD4, 0xEE), 0.4),
    'floor-lava': ((0x4A, 0x3A, 0x38), 0.3),
    'floor-castle': ((0x5B, 0x4F, 0x6E), 0.3),
}
FLOOR_W = 512
# 칸보다 작게 둘 것 (작은 엽전 < 큰 엽전)
SCALE = {'item-coin': 0.82}


def spans(filled, n):
    """filled(1차원 bool)를 가장 넓은 빈 틈 n-1 개로 나눈 (시작, 끝) n 개."""
    idx = np.flatnonzero(filled)
    lo, hi = int(idx[0]), int(idx[-1]) + 1
    gaps, start = [], None
    for i in range(lo, hi):
        if not filled[i]:
            start = i if start is None else start
        elif start is not None:
            gaps.append((i - start, start, i))
            start = None
    cuts = sorted((g[1] + g[2]) // 2 for g in sorted(gaps, reverse=True)[:n - 1])
    if len(cuts) != n - 1:
        raise SystemExit(f'빈 틈이 모자란다: {n} 개로 나눌 수 없음')
    edges = [lo] + cuts + [hi]
    return list(zip(edges[:-1], edges[1:]))


def shrink(im, box, k=1.0):
    """알파를 곱한 채로 줄여 가장자리에 밝은 테가 생기지 않게 한다."""
    s = min(box[0] / im.width, box[1] / im.height, 1.0) * k
    size = (max(1, round(im.width * s)), max(1, round(im.height * s)))
    a = np.asarray(im, dtype=np.float32) / 255.0
    a[..., :3] *= a[..., 3:4]
    small = np.asarray(Image.fromarray((a * 255).round().astype(np.uint8), 'RGBa').resize(size, Image.LANCZOS),
                       dtype=np.float32)
    alpha = small[..., 3:4]
    rgb = np.where(alpha > 0, small[..., :3] * 255.0 / np.maximum(alpha, 1), 0)
    out = np.concatenate([rgb, alpha], axis=-1).clip(0, 255).round().astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def wrap(a, lo=48, hi=220):
    """세로로 이어지게 한다: 아래 b 줄을 잘라 내 위 b 줄에 부드럽게 섞는다. b 는 겹치는 두 띠가 가장 닮은 값."""
    n = a.shape[0]
    b = min(range(lo, hi), key=lambda k: float(np.abs(a[n - k:] - a[:k]).mean()))
    h = n - b
    t = np.arange(b, dtype=np.float32) / b
    t = (t * t * (3 - 2 * t))[:, None, None]
    out = a[:h].copy()
    out[:b] = a[h:] * (1 - t) + a[:b] * t
    return out


def floors():
    tiles = []
    for name, (colour, amount) in FLOORS.items():
        src = os.path.join(SRC, name + '.webp')
        if not os.path.exists(src):
            continue
        a = wrap(np.asarray(Image.open(src).convert('RGB'), dtype=np.float32))
        a = wrap(a.transpose(1, 0, 2)).transpose(1, 0, 2)
        im = Image.fromarray(a.round().clip(0, 255).astype(np.uint8))
        im = im.resize((FLOOR_W, round(im.height * FLOOR_W / im.width)), Image.LANCZOS)
        im = Image.blend(im, Image.new('RGB', im.size, colour), amount)
        save_art(im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE), name)
        tiles.append(im)
        print(f'{name}.webp  {im.width}x{im.height}')
    if tiles:
        # 이음매 확인용: 한 장씩 2×2 로 이어 붙인다
        sheet = Image.new('RGB', (FLOOR_W * 2 * len(tiles), max(t.height for t in tiles) * 2), '#FFF6E0')
        for i, t in enumerate(tiles):
            for dx in (0, 1):
                for dy in (0, 1):
                    sheet.paste(t, (i * FLOOR_W * 2 + dx * FLOOR_W, dy * t.height))
        sheet = sheet.resize((sheet.width // 2, sheet.height // 2), Image.LANCZOS)
        sheet.quantize(256, dither=Image.Dither.NONE).save(os.path.join(HERE, 'floor-check.png'), optimize=True)


def build():
    os.makedirs(OUT, exist_ok=True)
    made = []
    for sheet, (rows, box) in SHEETS.items():
        im = Image.open(os.path.join(SRC, sheet + '.webp')).convert('RGBA')
        mask = np.asarray(im)[..., 3] > ALPHA
        for (y0, y1), names in zip(spans(mask.any(axis=1), len(rows)), rows):
            for (x0, x1), name in zip(spans(mask[y0:y1].any(axis=0), len(names)), names):
                cell = mask[y0:y1, x0:x1]
                ys, xs = np.flatnonzero(cell.any(axis=1)), np.flatnonzero(cell.any(axis=0))
                crop = im.crop((x0 + int(xs[0]), y0 + int(ys[0]), x0 + int(xs[-1]) + 1, y0 + int(ys[-1]) + 1))
                out = shrink(crop, box, SCALE.get(name, 1.0))
                save_art(out, name)
                made.append(name)
                print(f'{name}.webp  {out.width}x{out.height}  (원본 {crop.width}x{crop.height})')
    return made


def font(size):
    try:
        return ImageFont.truetype('malgun.ttf', size)
    except OSError:
        return ImageFont.load_default()


def preview(names):
    # 부위 위치는 서버 규칙과 같이 쓰는 supabase/functions/_shared/ace/boss-parts.ts ('export const PARTS = ' 뒤가 JSON)
    with open(PARTS_TS, encoding='utf-8') as f:
        parts = json.loads(f.read().split('export const PARTS = ', 1)[1].rstrip().rstrip(';'))
    groups = [[n for n in names if n.startswith(p)] for p in ('ship-', 'boss-', 'ground-', 'item-')]
    cols = {0: 7, 1: 3, 2: 9, 3: 9}
    pad, label, width = 16, 22, 1640
    rows = []
    for gi, g in enumerate(groups):
        for i in range(0, len(g), cols[gi]):
            rows.append([(n, Image.open(os.path.join(OUT, n + '.webp'))) for n in g[i:i + cols[gi]]])
    height = pad + sum(max(im.height for _, im in r) + label + pad for r in rows)
    sheet = Image.new('RGB', (width, height), '#FFF6E0')
    d = ImageDraw.Draw(sheet)
    y = pad
    for r in rows:
        rh = max(im.height for _, im in r)
        cw = (width - pad) // len(r)
        for i, (n, im) in enumerate(r):
            x = pad + i * cw + (cw - pad - im.width) // 2
            # 투명한 곳이 보이도록 체크 무늬 대신 옅은 하늘색 칸
            d.rectangle((pad + i * cw, y, pad + (i + 1) * cw - pad, y + rh), fill='#CFE9F7')
            sheet.paste(im, (x, y + (rh - im.height) // 2), im)
            for p in parts.get(n, []):
                px, py = x + p['x'] * im.width, y + (rh - im.height) // 2 + p['y'] * im.height
                d.ellipse((px - 9, py - 9, px + 9, py + 9), outline='#FF2D6F', width=3)
            d.text((pad + i * cw, y + rh + 2), f'{n}.webp {im.width}x{im.height}', fill='#2A1A10', font=font(12))
        y += rh + label + pad
    sheet.save(os.path.join(HERE, 'preview.png'))
    print('preview.png', sheet.size)


if __name__ == '__main__':
    preview(build())
    floors()
