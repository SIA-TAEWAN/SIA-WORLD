"""시아공성전 SpriteCook 그림 2차 (2026-12-18): 투사체 10 · 땅 띠 (지역 12).

원본(raw PNG, git 에 없음)은 art/siege/raw/shots.png · ground.png — asset id 는 games/siege/spritecook-assets.json.
결과: games/siege/src/art/p-*.webp (투사체, 오른쪽으로 날아가는 그림) · ground-r01..r12.webp (좌우로 이어지는 땅 띠)
     + 띠 아래를 채울 색을 출력한다 (games/siege/src/ui/draw.ts LOOK 의 under 에 붙여 넣는다).
실행: python art/siege/build2.py   (저장소 맨 위에서, Pillow + numpy. build.py 와 따로 돈다 — 1차 원본이 없어도 된다)
"""
from PIL import Image
import numpy as np
import os

RAW = 'art/siege/raw'
OUT = 'games/siege/src/art'
os.makedirs(OUT, exist_ok=True)


def save(im, name, q=88):
    im.save(f'{OUT}/{name}.webp', 'WEBP', quality=q, method=6)


# ---------- 투사체 (5 x 2 칸, 칸마다 내용만 잘라 가운데에) ----------
SHOTS = ['cake', 'venom', 'wool', 'arrow', 'water', 'fox', 'spirit', 'dragon', 'arrow-y', 'spark']
# 판 크기 (px) — 긴 변 기준. 화면에서는 30~50px 로 그리므로 2~3배면 넉넉하다
SHOT_LONG = 128

sheet = Image.open(f'{RAW}/shots.png').convert('RGBA')
sa = np.array(sheet)
sa[sa[:, :, 3] < 12] = 0
sheet = Image.fromarray(sa)
cw, ch = sheet.width / 5, sheet.height / 2
for i, name in enumerate(SHOTS):
    cell = sheet.crop((round((i % 5) * cw), round((i // 5) * ch), round((i % 5 + 1) * cw), round((i // 5 + 1) * ch)))
    part = cell.crop(cell.getbbox())
    k = (SHOT_LONG - 4) / max(part.size)
    w, h = max(1, round(part.width * k)), max(1, round(part.height * k))
    cv = Image.new('RGBA', (w + 4, h + 4), (0, 0, 0, 0))
    cv.alpha_composite(part.resize((w, h), Image.LANCZOS), (2, 2))
    save(cv, f'p-{name}', q=90)
    print('shot', name, cv.size)

# ---------- 땅 띠 ----------
# 시트: 흰 바탕에 가로 띠 4줄 (풀밭 · 돌길 · 구름 · 모래). 띠마다
#   1) 위쪽 흰 바탕을 투명하게 (풀 포기 · 구름 봉우리는 남긴다)   2) 아래 테두리 줄은 잘라 낸다
#   3) 한 주기를 골라 양 끝을 섞어 좌우로 이어지게 한다           4) 지역 배경의 땅 색에 맞춰 색을 옮긴다
HEAD = 44  # 띠 윗줄 위로 남기는 높이 (원본 px) — 풀 포기가 들어갈 자리
FOOT = 16  # 아래 테두리 줄 두께 (잘라 냄)
SCALE = 0.8  # 원본 → 저장 (화면 기준 px 의 2배)
FADE = 64  # 이음매 섞는 폭 (원본 px)
KINDS = ['grass', 'stone', 'cloud', 'sand']
REGION_KIND = {
    'r01': 'grass', 'r02': 'grass', 'r03': 'grass', 'r04': 'grass', 'r05': 'grass', 'r07': 'grass',
    'r06': 'stone', 'r09': 'stone', 'r10': 'stone', 'r11': 'stone',
    'r08': 'cloud', 'r12': 'sand',
}

g = np.array(Image.open(f'{RAW}/ground.png').convert('RGB')).astype(np.int32)
GH, GW = g.shape[:2]
ink = (g.min(axis=2) < 246)
on = ink.mean(axis=1) > 0.3
runs = []
y = 0
while y < GH:
    if on[y]:
        y1 = y
        while y1 < GH and on[y1]:
            y1 += 1
        if y1 - y > 100:
            runs.append((y, y1))
        y = y1
    else:
        y += 1
assert len(runs) == 4, runs


def cut_strip(y0, y1):
    """띠 하나 → RGBA (위쪽 흰 바탕 투명)"""
    top = y0 - HEAD
    rgb = g[top:y1 - FOOT].copy()
    h, w = rgb.shape[:2]
    white = rgb.min(axis=2) >= 249
    # 위에서부터 이어진 흰 바탕만 지운다 (세로 줄마다 위에서 내려가며 + 옆으로 번지기 몇 번)
    bg = np.zeros((h, w), bool)
    bg[0] = white[0]
    for _ in range(3):
        for yy in range(1, h):
            bg[yy] |= bg[yy - 1] & white[yy]
        for yy in range(h):
            row = bg[yy]
            l = np.roll(row, 1)
            r = np.roll(row, -1)
            bg[yy] = row | ((l | r) & white[yy])
    # 테두리 옆 흰 물(안티에일리어싱) 한 겹 더
    near = bg.copy()
    near[1:] |= bg[:-1]
    near[:-1] |= bg[1:]
    near[:, 1:] |= bg[:, :-1]
    near[:, :-1] |= bg[:, 1:]
    halo = near & ~bg & (rgb.min(axis=2) > 200)
    alpha = np.where(bg, 0, np.where(halo, 110, 255)).astype(np.uint8)
    return np.dstack([rgb.astype(np.uint8), alpha])


def seamless(s):
    """좌우로 이어지는 한 주기: 끝 48px 이 서로 가장 닮은 (x0, 주기)를 찾아 자르고, 앞머리를 이어지는 그림과 섞는다"""
    h, w = s.shape[:2]
    f = s.astype(np.float32)
    small = f[::4, ::4]
    sw = small.shape[1]
    win = 16
    best = None
    for p in range(int(sw * 0.36), int(sw * 0.62)):
        for x0 in range(4, sw - p - win - FADE // 4 - 2, 6):
            c = np.abs(small[:, x0:x0 + win] - small[:, x0 + p:x0 + p + win]).mean()
            if best is None or c < best[0]:
                best = (c, x0 * 4, p * 4)
    _, x0, p = best
    tile = f[:, x0:x0 + p].copy()
    cont = f[:, x0 + p:x0 + p + FADE]
    t = (np.arange(FADE, dtype=np.float32) / FADE)[None, :, None]
    tile[:, :FADE] = cont * (1 - t) + tile[:, :FADE] * t
    return np.clip(tile, 0, 255).astype(np.uint8), best


def turf_color(tile):
    """윗면(띠의 위 15~40 %)의 대표 색 — 테두리 줄을 빼려고 중앙값"""
    h = tile.shape[0]
    band = tile[HEAD + int((h - HEAD) * 0.12):HEAD + int((h - HEAD) * 0.4)]
    px = band[band[:, :, 3] > 250][:, :3]
    return np.median(px, axis=0)


tiles = {}
for kind, (y0, y1) in zip(KINDS, runs):
    tile, best = seamless(cut_strip(y0, y1))
    tiles[kind] = tile
    print('ground', kind, tile.shape, 'seam cost %.1f' % best[0], 'turf', turf_color(tile).round())

under = {}
for reg, kind in sorted(REGION_KIND.items()):
    tile = tiles[kind].astype(np.float32)
    bgim = Image.open(f'shared/images/regions/{reg}.webp').convert('RGB')
    ba = np.array(bgim)
    # 지역 배경 아래쪽의 평평한 땅 색
    want = np.median(ba[int(ba.shape[0] * 0.93):int(ba.shape[0] * 0.97)].reshape(-1, 3), axis=0)
    have = turf_color(tiles[kind])
    gain = np.clip(want / np.maximum(have, 1), 0.2, 1.5)
    # 밝은 구름 · 모래는 색이 거의 같으니 절반만 옮긴다 (그림의 결이 날아가지 않게)
    if kind in ('cloud', 'sand'):
        gain = 1 + (gain - 1) * 0.5
    out = tile.copy()
    out[:, :, :3] = np.clip(out[:, :, :3] * gain[None, None, :], 0, 255)
    im = Image.fromarray(out.astype(np.uint8))
    im = im.resize((round(im.width * SCALE), round(im.height * SCALE)), Image.LANCZOS)
    save(im, f'ground-{reg}', q=84)
    bottom = np.array(im)[-3:, :, :3].reshape(-1, 3).mean(axis=0)
    under[reg] = '#%02X%02X%02X' % tuple(int(round(v)) for v in bottom)
    print(reg, kind, im.size, 'gain', gain.round(2), 'under', under[reg])

print('LOOK under:', ', '.join(f"{k}: '{v}'" for k, v in under.items()))
total = sum(os.path.getsize(os.path.join(OUT, x)) for x in os.listdir(OUT) if x.startswith(('p-', 'ground-')))
print('saved', round(total / 1024), 'KB')
