"""SpriteCook 원본 시트 → 바닥 타일 4장 · 판 위 그림 아틀라스 한 장 · 아이콘 (public/art).

쓰는 법 (games/survival 에서):  python art/build_sheets.py <원본 폴더>
원본(약 1024px PNG)은 저장소에 넣지 않는다. spritecook-assets.json 의 asset id 로 SpriteCook 에서 받아
아래 이름으로 한 폴더에 둔다:
  tile-field.png tile-bamboo.png tile-palace.png tile-underworld.png   바닥 (mode='texture', 1024 안에 무늬가 2×2 번 되풀이된다)
  sheet-proj.png    투사체 12종 (4×3)      sheet-items.png  필드 아이템 8종 (4×2)
  sheet-ob.png      장애물 3종 (3×1)       sheet-iconA.png  아이콘 16종 (4×4)      sheet-iconB.png  아이콘 12종 (4×3)

만드는 것:
- tile-<맵>.png 512×512: 전체를 절반으로 줄인다 (512 가 한 번 이어 붙는 단위). 평균색을 그 맵의 바탕색(MAP_BG)에 맞추고,
  무늬가 센 타일(대나무 숲 · 달빛 궁궐)은 연하게 누른다.
- atlas.png + atlas.json: 투사체 · 아이템 · 장애물을 한 장에 (Phaser JSON hash). 칸은 정사각, 그림은 칸의 FIT 만큼.
  적이 수백 마리 나오는 게임이라 텍스처를 한 장으로 묶어 그리기 묶음(batch)이 덜 끊기게 한다.
- icon-<종류>-<id>.png 96×96: 레벨업 카드 · HUD · 도감 · 강화 아이콘 (src/ui/icons.ts 의 ICON_FILES).
"""
import json
import math
import os
import sys
from PIL import Image, ImageStat

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'art')

# 맵의 바탕색 (src/scenes/art.ts 의 MAP_BG = shared/theme 의 TABLE · ROULETTE) · 무늬의 세기 (1 = 원본 그대로.
# 캐릭터 · 요괴가 잘 보이게 무늬가 센 타일은 평균색 쪽으로 눌러 연하게 한다)
TILES = {'field': (0x7CC08A, 1.0), 'bamboo': (0x6CC6B5, 0.7), 'palace': (0x7FB8E8, 0.55), 'underworld': (0xC9D1DD, 1.0)}

# 시트의 칸 순서 (왼쪽 위부터). 값: (이름, 칸 크기, 칸에서 그림이 차지하는 비율)
PROJ = [
    ('p-shuriken', 96, 0.92), ('p-shurikenEvo', 96, 0.92), ('p-cake', 96, 0.86), ('p-cakeEvo', 96, 0.9),
    ('p-pearl', 96, 0.86), ('p-pearlEvo', 96, 0.86), ('p-foxfire', 96, 0.9), ('p-orb', 96, 0.86),
    ('p-feather', 96, 0.94), ('p-pig', 128, 0.92), ('p-pigEvo', 128, 0.92), ('p-puppy', 128, 0.92),
]
ITEMS = [
    ('i-gemS', 64, 0.64), ('i-gemM', 64, 0.8), ('i-gemL', 64, 0.95), ('i-coin', 64, 0.84),
    ('i-cake', 96, 0.84), ('i-pouch', 96, 0.88), ('i-talisman', 96, 0.92), ('i-chest', 128, 0.88),
]
# 장애물: 대나무 · 담은 칸을 거의 채우고(위로 솟은 그림), 물길은 판정 원 그대로라 칸에 꽉 차게
OBS = [('ob-scatter', 192, 0.98), ('ob-walls', 192, 0.96), ('ob-pools', 192, 0.97)]
ICON_A = ['w-bell', 'w-bellEvo', 'w-claw', 'w-clawEvo', 'w-mist', 'w-hoof', 'w-hoofEvo', 'w-wool',
          'w-staff', 'p-might', 'p-wind', 'p-shell', 'p-sleeve', 'p-fan', 'p-magnet', 'p-ginseng']
ICON_B = ['p-knot', 'p-venom', 'p-spring', 'p-scroll', 'p-string', 'u-might', 'u-hp', 'u-armor',
          'u-speed', 'u-xp', 'u-revive', 'u-reroll']
# 투사체 · 아이템 그림을 그대로 아이콘으로도 쓴다 (판 위 그림과 같은 모양)
ICON_FROM = {
    'w-shuriken': 'p-shuriken', 'w-shurikenEvo': 'p-shurikenEvo', 'w-mooncake': 'p-cake', 'w-mooncakeEvo': 'p-cakeEvo',
    'w-pearl': 'p-pearl', 'w-pearlEvo': 'p-pearlEvo', 'w-feather': 'feather-raw', 'w-puppy': 'p-puppy',
    'w-piggy': 'p-pig', 'w-piggyEvo': 'p-pigEvo', 'x-cake': 'i-cake', 'x-coin': 'i-coin',
}
ICON = 96
ICON_FIT = 0.94
# 깃털은 시트에 오른쪽 위를 보게 그려졌다 → 투사체는 오른쪽을 보게 돌린다 (방향은 코드가 돌린다)
FEATHER_TURN = -46


def spans(mask, n):
    """True 가 이어지는 구간 [시작, 끝) 가운데 긴 것 n 개 (자리 순서대로)"""
    out, start = [], None
    for i, v in enumerate(mask + [False]):
        if v and start is None:
            start = i
        elif not v and start is not None:
            out.append((start, i))
            start = None
    # 가까운 조각(물방울 · 속도 줄)은 옆 구간에 붙인다: 틈이 좁은 것부터 n 개가 될 때까지
    while len(out) > n:
        gaps = [out[i + 1][0] - out[i][1] for i in range(len(out) - 1)]
        i = gaps.index(min(gaps))
        out[i:i + 2] = [(out[i][0], out[i + 1][1])]
    return out


def cells(im, cols, rows):
    """투명한 틈으로 줄 · 칸을 나눠 그림마다 잘라 낸다 (왼쪽 위부터)"""
    a = im.getchannel('A').point(lambda v: 255 if v > 24 else 0)
    w, h = im.size
    px = a.load()
    row_mask = [any(px[x, y] for x in range(0, w, 2)) for y in range(h)]
    out = []
    for y0, y1 in spans(row_mask, rows):
        col_mask = [any(px[x, y] for y in range(y0, y1, 2)) for x in range(w)]
        for x0, x1 in spans(col_mask, cols):
            box = a.crop((x0, y0, x1, y1)).getbbox()
            out.append(im.crop((x0 + box[0], y0 + box[1], x0 + box[2], y0 + box[3])))
    assert len(out) == cols * rows, (len(out), cols, rows)
    return out


def fit(src, size, k):
    """정사각 칸 가운데에 칸의 k 만큼 크기로 (알파를 미리 곱해 줄여 가장자리가 번지지 않게)"""
    s = size * k / max(src.size)
    w, h = max(1, round(src.width * s)), max(1, round(src.height * s))
    small = src.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.paste(small, ((size - w) // 2, (size - h) // 2))
    return canvas


def save(im, path, colors=256):
    im.quantize(colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(path, optimize=True)
    return os.path.getsize(path)


def tiles(raw):
    for name, (color, k) in TILES.items():
        im = Image.open(os.path.join(raw, f'tile-{name}.png')).convert('RGB').resize((512, 512), Image.LANCZOS)
        mean = ImageStat.Stat(im).mean
        target = ((color >> 16) & 255, (color >> 8) & 255, color & 255)
        ch = [c.point(lambda v, m=mean[i], t=target[i]: max(0, min(255, round(t + (v - m) * k)))) for i, c in enumerate(im.split())]
        out = os.path.join(OUT, f'tile-{name}.png')
        im = Image.merge('RGB', ch).quantize(64, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        im.save(out, optimize=True)
        print(f'tile-{name:12s} 512  {os.path.getsize(out) // 1024:4d} KB')


def atlas(raw):
    proj = cells(Image.open(os.path.join(raw, 'sheet-proj.png')).convert('RGBA'), 4, 3)
    items = cells(Image.open(os.path.join(raw, 'sheet-items.png')).convert('RGBA'), 4, 2)
    obs = cells(Image.open(os.path.join(raw, 'sheet-ob.png')).convert('RGBA'), 3, 1)
    src = {}
    frames = []
    for spec, imgs in ((PROJ, proj), (ITEMS, items), (OBS, obs)):
        for (name, size, k), im in zip(spec, imgs):
            if name == 'p-feather':
                src['feather-raw'] = im
                im = im.rotate(FEATHER_TURN, resample=Image.BICUBIC, expand=True)
                im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox())
            src[name] = im
            frames.append((name, fit(im, size, k)))
    # 선반 채우기: 큰 칸부터, 칸 사이 2px 을 비워 옆 그림이 번지지 않게
    W, PAD = 1024, 2
    frames.sort(key=lambda f: -f[1].height)
    x = y = PAD
    shelf = 0
    place = []
    for name, im in frames:
        if x + im.width + PAD > W:
            x, y, shelf = PAD, y + shelf + PAD, 0
        place.append((name, im, x, y))
        x += im.width + PAD
        shelf = max(shelf, im.height)
    H = 1 << math.ceil(math.log2(y + shelf + PAD))
    sheet = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    meta = {'frames': {}, 'meta': {'image': 'atlas.png', 'size': {'w': W, 'h': H}, 'scale': '1'}}
    for name, im, fx, fy in place:
        sheet.paste(im, (fx, fy))
        rect = {'x': fx, 'y': fy, 'w': im.width, 'h': im.height}
        meta['frames'][name] = {
            'frame': rect, 'rotated': False, 'trimmed': False,
            'spriteSourceSize': {'x': 0, 'y': 0, 'w': im.width, 'h': im.height}, 'sourceSize': {'w': im.width, 'h': im.height},
        }
    size = save(sheet, os.path.join(OUT, 'atlas.png'))
    with open(os.path.join(OUT, 'atlas.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(f'atlas {W}x{H}  {len(place)} 칸  {size // 1024} KB')
    return src


def icons(raw, src):
    total = 0
    a = cells(Image.open(os.path.join(raw, 'sheet-iconA.png')).convert('RGBA'), 4, 4)
    b = cells(Image.open(os.path.join(raw, 'sheet-iconB.png')).convert('RGBA'), 4, 3)
    todo = list(zip(ICON_A, a)) + list(zip(ICON_B, b)) + [(k, src[v]) for k, v in ICON_FROM.items()]
    for key, im in todo:
        total += save(fit(im, ICON, ICON_FIT), os.path.join(OUT, f'icon-{key}.png'), 128)
    print(f'icons {len(todo)} 장  {total // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    os.makedirs(OUT, exist_ok=True)
    tiles(sys.argv[1])
    icons(sys.argv[1], atlas(sys.argv[1]))
