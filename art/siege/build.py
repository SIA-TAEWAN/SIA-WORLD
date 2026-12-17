"""시아공성전 SpriteCook 그림 (REDRAW-QUEUE 22, 2026-12-17) 자르기 · 줄이기.

원본(raw PNG, git 에 없음)은 art/siege/raw/ — asset id 는 games/siege/spritecook-assets.json.
결과: games/siege/src/art/*.webp (빌드 때 import.meta.glob 으로 가져감) + shared/images/card-siege.png
(로비 카드를 다시 만들었으면 python scripts/make-webp.py shared/images/card-siege.png 도 돌린다)
실행: python art/siege/build.py [nofoes]   (저장소 맨 위에서, Pillow + numpy, 3~4분)
"""
from PIL import Image
import numpy as np
import os
import sys

RAW = 'art/siege/raw'
OUT = 'games/siege/src/art'
os.makedirs(OUT, exist_ok=True)
os.makedirs(OUT + '/side', exist_ok=True)


def load(name):
    return Image.open(f'{RAW}/{name}.png').convert('RGBA')


def label(mask):
    """이어진 덩어리 번호 매기기 (8방향, 순수 파이썬 — 작은 마스크에만 쓴다)"""
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32)
    n = 0
    for y0, x0 in zip(*np.where(mask)):
        if lab[y0, x0]:
            continue
        n += 1
        lab[y0, x0] = n
        st = [(y0, x0)]
        while st:
            y, x = st.pop()
            for yy in (y - 1, y, y + 1):
                for xx in (x - 1, x, x + 1):
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not lab[yy, xx]:
                        lab[yy, xx] = n
                        st.append((yy, xx))
    return lab, n


def trim_edges(part, thr=24, narrow=110):
    """자른 조각의 왼쪽 · 오른쪽 끝에 따로 떨어진 좁은 세로 띠(이웃 칸에서 잘려 온 조각)를 뗀다"""
    cols = (np.array(part)[:, :, 3] > thr).any(axis=0)
    runs = []
    x = 0
    while x < len(cols):
        if cols[x]:
            x1 = x
            while x1 < len(cols) and cols[x1]:
                x1 += 1
            runs.append((x, x1))
            x = x1
        else:
            x += 1
    while len(runs) > 1 and runs[0][1] - runs[0][0] < narrow:
        runs.pop(0)
    while len(runs) > 1 and runs[-1][1] - runs[-1][0] < narrow:
        runs.pop()
    part = part.crop((runs[0][0], 0, runs[-1][1], part.height))
    return part.crop(part.getbbox())


def split(im, n, thr=24, cuts=None):
    """가로로 늘어선 n 개를 자른다. cuts(자를 x 목록)를 주면 그 자리에서, 아니면 이어진 덩어리로:
    큰 덩어리 n 개를 고르고 작은 조각(불티 · 반짝이 · 돌 조각)은 가로로 가장 가까운 큰 덩어리에 붙인다."""
    arr = np.array(im)
    if cuts is not None:
        xs = np.where((arr[:, :, 3] > thr).any(axis=0))[0]
        edges = [xs[0]] + list(cuts) + [xs[-1] + 1]
        parts = [im.crop((edges[i], 0, edges[i + 1], im.height)) for i in range(n)]
        return [trim_edges(p.crop(p.getbbox())) for p in parts]
    F = 4 if arr.shape[1] < 2000 else 8  # 4x4 (큰 시트는 8x8) 칸으로 줄여서 덩어리를 찾는다
    H, W = arr.shape[0] // F * F, arr.shape[1] // F * F
    arr = arr[:H, :W]
    small = (arr[:, :, 3] > thr).reshape(H // F, F, W // F, F).any(axis=(1, 3))
    lab, cnt = label(small)
    sizes = np.bincount(lab.ravel(), minlength=cnt + 1)
    sizes[0] = 0
    big = [int(i) for i in np.argsort(sizes)[::-1][:n]]
    span = {}
    for i in range(1, cnt + 1):
        xs = np.where((lab == i).any(axis=0))[0]
        span[i] = (xs[0], xs[-1])
    owner = np.zeros(cnt + 1, np.int32)
    for i in range(1, cnt + 1):
        owner[i] = i if i in big else min(big, key=lambda b: max(0, span[b][0] - span[i][1], span[i][0] - span[b][1]))
    full = np.repeat(np.repeat(owner[lab], F, axis=0), F, axis=1)
    parts = []
    for bi in sorted(big, key=lambda b: span[b][0] + span[b][1]):
        out = arr.copy()
        out[full != bi] = 0
        p = Image.fromarray(out)
        parts.append(p.crop(p.getbbox()))
    return parts


def clean(im, thr=10):
    """아주 옅은 알파 찌꺼기 지우기"""
    a = np.array(im)
    a[a[:, :, 3] < thr] = 0
    return Image.fromarray(a)


def place(part, cw, ch, k, dy=0):
    """k 배로 줄여 (cw, ch) 판의 아래 가운데에 놓는다"""
    w, h = max(1, round(part.width * k)), max(1, round(part.height * k))
    p = part.resize((w, h), Image.LANCZOS)
    cv = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
    cv.alpha_composite(p, ((cw - w) // 2, ch - h - dy))
    return cv


def save(im, name, q=88):
    im.save(f'{OUT}/{name}.webp', 'WEBP', quality=q, method=6)


def hue_swap(im, lo, hi, to, sat_min=60):
    """색상(H 0..255)이 lo..hi 인 진한 픽셀만 to 색상으로 (지붕 · 깃발 편 색)"""
    rgb = im.convert('RGB').convert('HSV')
    a = np.array(rgb)
    m = (a[:, :, 0] >= lo) & (a[:, :, 0] <= hi) & (a[:, :, 1] >= sat_min)
    a[:, :, 0][m] = to
    out = Image.fromarray(a, 'HSV').convert('RGB').convert('RGBA')
    out.putalpha(im.getchannel('A'))
    return out


# ---------- 성 (오른쪽에 성문, 판 480x600 아래 가운데) ----------
CW, CH = 480, 600


def castles(parts, prefix, swap=None):
    k = 440 / parts[0].width
    for i, p in enumerate(parts):
        cv = place(clean(p), CW, CH, k)
        if swap:
            cv = hue_swap(cv, *swap)
        save(cv, f'{prefix}-{i}')


z = split(load('castle-zodiac'), 4)
castles(z, 'castle-a')  # 파란 지붕 (왼쪽 편)
castles(z, 'castle-b', swap=(135, 180, 247))  # 빨간 지붕 (오른쪽 편)


def yokai_parts(name):
    """요괴 성 시트: 1 · 2번 칸이 세로 줄로는 겹쳐 있어(처마 · 등불) 왼쪽 절반은 덩어리로, 오른쪽 절반도 덩어리로 나눈다"""
    im = load(name)
    return split(im.crop((0, 0, 1436, im.height)), 2) + split(im.crop((1436, 0, im.width, im.height)), 2)


y = yokai_parts('castle-yokai')
y2 = yokai_parts('castle-yokai2')
# 요괴 성 2단계는 시트의 둘째 칸 모양이 달라(문 없음) 고친 시트의 첫 칸(금 간 성)을 쓴다
castles([y[0], y2[0], y[2], y[3]], 'castle-y')

# ---------- 기운 단지 5단계 (같은 비율, 160 판) ----------
jars = split(load('jars'), 5)
# 단계마다 조금씩 커지게 (1단계 76 % → 5단계 100 %) — 원래 비율 그대로면 1단계가 버튼에서 너무 작다
for i, p in enumerate(jars):
    kj = 152 * (0.76 + 0.06 * i) / max(p.width, p.height)
    save(place(clean(p), 160, 160, kj, dy=4), f'jar-{i + 1}')

# ---------- 천둥 북 · 번개 3 · 성문 부적 ----------
d = split(load('drum'), 5)
save(place(clean(d[0]), 160, 160, 152 / max(d[0].size), dy=4), 'drum')
for i in range(3):
    b = clean(d[1 + i])
    save(place(b, 160, 400, min(160 / b.width, 400 / b.height)), f'bolt-{i + 1}')
save(place(clean(d[4]), 200, 200, 196 / max(d[4].size), dy=2), 'seal')

# ---------- 덱 카드 틀 (갈색 바깥 테두리 안쪽만, 아래 매듭 지움) ----------
f = load('frame')
f = f.crop(f.getbbox())
fa = np.array(f)
# 매듭 술이 틀 밖으로 늘어진 부분: 가운데 세로 줄에서 아래로 내려가며 틀 폭이 갑자기 좁아지는 곳에서 자른다
wide = (fa[:, :, 3] > 40).sum(axis=1)
bottom = max(y for y in range(f.height) if wide[y] > f.width * 0.8)
f = f.crop((0, 0, f.width, bottom + 1))
fa = np.array(f)
# 갈색 테두리 두께: 왼쪽 가운데 높이에서 밝아지는 첫 x
mid = fa[f.height // 2]
bw = next(x for x in range(f.width) if mid[x][3] > 200 and int(mid[x][0]) + int(mid[x][1]) > 330)
f = f.crop((bw, bw, f.width - bw, f.height - bw))
fa = np.array(f)
# 매듭(빨강) 지우기: 빨간 픽셀이 있는 x 범위를 그 바로 왼쪽 세로 줄로 덮는다
red = (fa[:, :, 0] > 170) & (fa[:, :, 1] < 130) & (fa[:, :, 2] < 130)
red[: int(f.height * 0.8)] = False  # 매듭은 아래 가운데에만 있다
red[:, : int(f.width * 0.3)] = False
red[:, int(f.width * 0.7):] = False
rows = np.where(red.any(axis=1))[0]
colsr = np.where(red.any(axis=0))[0]
if len(rows):
    xa, xb = max(0, colsr[0] - 14), min(f.width - 1, colsr[-1] + 14)
    ya = max(0, rows[0] - 10)
    fa[ya:, xa:xb + 1] = fa[ya:, xa - 3:xa - 2]
f = Image.fromarray(fa).resize((240, 292), Image.LANCZOS)
save(f, 'card-frame', q=86)

# ---------- 요괴 9 · 보스 12 옆모습 (오른쪽 보기, 정사각 판 아래 가운데) ----------
SHEETS = {
    'y1': ['e-imp', 'e-wisp', 'e-club'],
    'y2': ['e-water', 'e-fox', 'e-bamboo'],
    'y3': ['e-guard', 'e-skeleton', 'e-spirit'],
    'b1': ['b-bigDokkaebi', 'b-bulgasal', 'b-dueoksini'],
    'b2': [None, None, 'b-gumiho'],  # 장산범 · 왕지네는 앞모습으로 나와 다시 그림 (b2b)
    'b2b': ['b-jangsanbeom', 'b-centipede'],
    'b3': [None, 'b-yagwanggwi', 'b-imugi'],  # 수문장 대장은 다시 그림 (b3b)
    'b3b': ['b-guardCaptain', 'b-gangcheori'],  # 강철이도 얼굴까지 옆모습인 이쪽을 쓴다 (b4 것은 얼굴이 앞을 봄)
    'b4': ['b-reaper', None, 'b-yeomra'],
}
for sheet, names in ({} if 'nofoes' in sys.argv else SHEETS).items():  # nofoes = 요괴 · 보스는 건너뛰기 (느림)
    parts = split(load(sheet), len(names))
    for p, name in zip(parts, names):
        if not name:
            continue
        size = 384 if name.startswith('b-') else 224
        p = clean(p)
        k = (size - 8) / max(p.width, p.height)
        save(place(p, size, size, k, dy=2), f'side/{name}', q=86)

# ---------- 로비 카드 640x400 ----------
lob = load('lobby').convert('RGB')
w = round(lob.height * 1.6)
x0 = (lob.width - w) // 2
card = lob.crop((x0, 0, x0 + w, lob.height)).resize((640, 400), Image.LANCZOS)
card.quantize(colors=256, method=Image.Quantize.MEDIANCUT).save('shared/images/card-siege.png', optimize=True)
# webp 는 여기서 만들지 않는다 → python scripts/make-webp.py shared/images/card-siege.png (webp-sources.json 기록까지)

total = sum(os.path.getsize(os.path.join(r, x)) for r, _, fs in os.walk(OUT) for x in fs)
print('saved', OUT, round(total / 1024), 'KB')
