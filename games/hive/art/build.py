# 시아벌집 그림 만들기 (art/spritecook/REDRAW-QUEUE.md 23번).
#   python games/hive/art/build.py            전부
#   python games/hive/art/build.py hex bg     고른 것만 (hex · bg · totem · card)
# 2026-12-17 부터 SpriteCook 그림이 바탕이다: raw/ (원본 PNG, git 에 넣지 않음 — asset id 는 ../spritecook-assets.json) 를 읽어
# 같은 파일 이름 · 칸 크기로 맞춘다. raw 에 그 그림이 없으면 건너뛴다 (지금 그림 그대로) — --code 를 붙이면 예전처럼 코드(Fable 5.2 가 짠 PIL · numpy 그림)로 그린다.
#   raw/hex-<테마>.png   육각 칸 4개가 가로로 놓인 그림 (빈 칸 · 내 편 · 요괴 · 바위) → 칸마다 잘라 정확한 육각 마스크 + 테두리
#   raw/bg-<테마>.png    판 바탕 재질 (이어 붙게 가장자리를 섞는다) → 그 위에 작은 벌집 벽 무늬를 코드로
#   raw/totem.png        돌장승 둘 (보통 · 맞음) 이 가로로 놓인 그림
#   raw/card.png         로비 카드 16:9 → shared/images/card-hive.png (16:10 가운데, 640×400. 그 뒤 python scripts/make-webp.py shared/images/card-hive.png)
# 결과: games/hive/public/art/
#   hex-<테마>.webp  벌집 칸 4칸 시트 (빈 칸 · 내 편 · 요괴 · 바위 바닥), 한 칸 200×216, 칸 반지름 R = 96 기준 (화면 최대 46 의 2배쯤)
#   bg-<테마>.webp   판 바깥 바탕 (이어 붙는 벌집 무늬 444×576, 작은 칸 한 변 64)
#   totem.webp       돌장승 2칸 (보통 · 맞음), 한 칸 192×192
# 색은 src/ui/themes.ts 의 THEMES 와 같이 고친다 (칸 색 = 편 구분이라 그림과 코드 대체 그림이 같아야 한다).
# 필요: pip install pillow numpy
import math
import os
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'art')
RAW = os.path.join(HERE, 'raw')
CARD = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-hive.png')
INK = (0x2A, 0x1A, 0x10)  # shared/theme.js COLOR.outline


def rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64)


def mix(a, b, t):
    t = np.asarray(t, dtype=np.float64)
    if t.ndim:
        t = t[..., None]
    return a * (1 - t) + b * t


WHITE = np.array([255.0, 255.0, 255.0])
BLACK = np.array([0.0, 0.0, 0.0])

# themes.ts THEMES 와 같은 색
THEMES = {
    'basic': dict(board='#5b4a3a', rock='#8f8577', empty=('#FFF4D6', '#C9B48E'), ally=('#FFB3C8', '#E0607E'), foe=('#8ED8CB', '#3E9C8C')),
    'honey': dict(board='#8a5a12', rock='#a07a3a', empty=('#FFE28A', '#C8901A'), ally=('#FFA7BF', '#D2557A'), foe=('#8BD3C4', '#2F8E7E')),
    'jelly': dict(board='#7a4a98', rock='#b88ad0', empty=('#FFF0F8', '#C77DB0'), ally=('#FF8FB8', '#B8336A'), foe=('#7FE0D2', '#2A9A8C')),
    'gem': dict(board='#1d1540', rock='#4a3a70', empty=('#E9E2F7', '#8A78B8'), ally=('#FF86A8', '#A8204E'), foe=('#5FD3C6', '#13756B')),
    'neon': dict(board='#07071a', rock='#1c1c3a', empty=('#14143a', '#5aa8ff'), ally=('#5a1a48', '#ff7be0'), foe=('#0f4a48', '#4ff0d8')),
    'xmas': dict(board='#123a2a', rock='#3a5a4a', empty=('#F4F8FF', '#9FB6D2'), ally=('#FF9AAE', '#C8283A'), foe=('#86D6B8', '#1E7A4A')),
}
KINDS = ['empty', 'ally', 'foe', 'rock']

# ---------- 벌집 칸 ----------
R_IMG = 96          # 칸 반지름 (geom.ts 의 R) 이 그림에서 몇 px 인가
FW, FH = 200, 216   # 한 칸 크기 (네온 빛 번짐 여백 포함)
SS = 3              # 크게 그려 줄인다


def hex_sdf(X, Y, apothem, rad=0.0):
    """꼭짓점이 위인 육각형까지 거리 (안쪽 음수). apothem = 가운데에서 변까지, rad = 모서리 둥글기"""
    a = apothem - rad
    px, py = np.abs(Y), np.abs(X)  # 뾰족한 쪽이 위: x · y 를 바꿔 넣는다
    kx, ky, kz = -0.8660254, 0.5, 0.57735027
    d = np.minimum(kx * px + ky * py, 0.0)
    px = px - 2 * d * kx
    py = py - 2 * d * ky
    px = px - np.clip(px, -kz * a, kz * a)
    py = py - a
    return np.hypot(px, py) * np.sign(py) - rad


def smooth(e0, e1, v):
    t = np.clip((v - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def over(dst, col, a):
    """dst (h, w, 4 · 0~1 알파, 색 0~255) 위에 col 을 알파 a 로"""
    a = np.clip(a, 0, 1)[..., None] if np.ndim(a) else np.full(dst.shape[:2] + (1,), float(a))
    col = np.broadcast_to(np.asarray(col, dtype=np.float64), dst.shape[:2] + (3,))
    da = dst[..., 3:4]
    oa = a + da * (1 - a)
    dst[..., :3] = np.where(oa > 0, (col * a + dst[..., :3] * da * (1 - a)) / np.maximum(oa, 1e-6), 0)
    dst[..., 3:4] = oa


def tile(theme, kind):
    th = THEMES[theme]
    if kind == 'rock':
        fill = rgb(th['rock'])
        line = mix(rgb(th['empty'][1]), fill, 0.35) if theme != 'neon' else mix(rgb(th['empty'][1]), fill, 0.6)
    else:
        fill, line = rgb(th[kind][0]), rgb(th[kind][1])
    w, h = FW * SS, FH * SS
    u = R_IMG * SS  # 1 = 칸 반지름
    yy, xx = np.mgrid[0:h, 0:w]
    X = (xx + 0.5 - w / 2) / u
    Y = (yy + 0.5 - h / 2) / u
    r = 0.955                       # 그림 속 육각형 반지름 (이웃 칸과 살짝 틈)
    ap = r * math.sqrt(3) / 2
    round_ = 0.16 if theme == 'jelly' else 0.1
    d = hex_sdf(X, Y, ap, round_)
    gy, gx = np.gradient(d)
    n = np.hypot(gx, gy) + 1e-9
    nx, ny = gx / n, gy / n
    lit = -(nx * 0.55 + ny * 0.83)  # 왼쪽 위에서 오는 빛: 바깥쪽 법선이 위를 볼수록 밝다
    px = 1 / u                      # 한 픽셀
    img = np.zeros((h, w, 4))
    inside = smooth(px, -px, d)

    ow = 0.085                      # 테두리 두께
    rw = 0.085                      # 밀랍 벽 (테두리 안쪽 밝은 띠)
    if kind == 'rock':
        rw = 0.05

    if theme == 'neon':
        # 깜깜한 칸 + 빛나는 네온 관
        over(img, mix(fill, BLACK, 0.15), inside)
        grid = (np.abs(((Y * 6.0) % 1.0) - 0.5) < 0.06) * 0.07
        over(img, line, inside * grid * (kind != 'rock'))
        over(img, mix(fill, line, 0.35), inside * smooth(0.75, 0.0, np.hypot(X, Y + 0.1)) * 0.35)
        tube = -0.1
        dist = np.abs(d - tube)
        k = 0.45 if kind == 'rock' else 1.0
        glow = np.exp(-dist / 0.085) * 0.75 * k
        over(img, line, glow * smooth(0.2, 0.02, d))       # 바깥으로도 번진다
        over(img, line, smooth(0.042, 0.03, dist) * k)
        over(img, mix(line, WHITE, 0.75), smooth(0.02, 0.008, dist) * k)
        return img

    # 테두리 (굵고 부드럽게: 아래쪽이 조금 더 짙다)
    over(img, mix(line, INK_F, 0.10 + 0.14 * smooth(-0.6, 0.9, Y)), inside)
    # 밀랍 벽
    wall = smooth(-ow + px, -ow - px, d)
    wall_col = mix(fill, WHITE, 0.5) if kind != 'rock' else mix(fill, WHITE, 0.16)
    wc = np.broadcast_to(wall_col, img.shape[:2] + (3,)).copy()
    wc = wc + (WHITE - wc) * np.clip(lit, 0, 1)[..., None] * 0.55
    wc = wc + (line - wc) * np.clip(-lit, 0, 1)[..., None] * 0.45
    over(img, wc, wall)
    # 안쪽 바닥 (살짝 꺼진 칸)
    face = smooth(-ow - rw + px, -ow - rw - px, d)
    depth = -(d + ow + rw)          # 바닥 가장자리에서 안으로 들어온 거리
    fc = np.broadcast_to(fill, img.shape[:2] + (3,)).copy()
    grad = smooth(-0.85, 0.85, Y)[..., None]
    fc = fc + (WHITE - fc) * (1 - grad) * 0.16
    fc = fc + (line - fc) * grad * (0.20 if theme != 'gem' else 0.1)

    if theme == 'gem' and kind != 'rock':
        # 깎은 보석: 여섯 면 + 가운데 판
        ang = (np.degrees(np.arctan2(Y, X)) + 360 + 30) % 360
        sec = (ang // 60).astype(int)       # 0 오른쪽 … 시계 방향
        tone = np.array([-0.10, -0.22, -0.12, 0.10, 0.30, 0.16])[sec][..., None]
        fc = np.where(tone > 0, fc + (WHITE - fc) * tone, fc + (line - fc) * -tone)
        seam = np.abs(((ang + 30) % 60) - 30) * np.hypot(X, Y) * math.pi / 180
        fc = fc + (WHITE - fc) * smooth(0.02, 0.0, seam)[..., None] * 0.35
        table = hex_sdf(X, Y, ap * 0.46, 0.03)
        tcol = mix(fill, WHITE, 0.22) + (line - mix(fill, WHITE, 0.22)) * smooth(-0.5, 0.5, Y + X * 0.5)[..., None] * 0.2
        tin = smooth(px, -px, table)[..., None]
        fc = fc * (1 - tin) + tcol * tin
        edge = smooth(0.018, 0.006, np.abs(table))[..., None]
        fc = fc + (WHITE - fc) * edge * 0.5
    over(img, fc, face)
    # 꺼진 칸 그림자 (위 · 왼쪽 벽 아래) 와 아래쪽 받는 빛
    sh = np.exp(-np.clip(depth, 0, None) / 0.11)
    over(img, mix(line, INK_F, 0.25), face * sh * np.clip(lit, 0, 1) * (0.42 if kind != 'rock' else 0.5))
    over(img, WHITE, face * sh * np.clip(-lit, 0, 1) * 0.38)

    if kind == 'rock':
        # 바위가 놓이는 칸: 어둡고 조용하게 + 잔돌
        over(img, INK_F, face * 0.10)
        for (bx, by, br) in [(-0.42, 0.34, 0.05), (0.4, 0.38, 0.04), (0.05, 0.56, 0.035), (-0.3, -0.42, 0.03), (0.38, -0.36, 0.04)]:
            dd = np.hypot(X - bx, (Y - by) * 1.25)
            over(img, mix(fill, INK_F, 0.3), face * smooth(br + px, br - px, dd) * 0.7)
            over(img, mix(fill, WHITE, 0.35), face * smooth(br * 0.5, br * 0.2, np.hypot(X - bx + br * 0.3, (Y - by) * 1.25 + br * 0.3)) * 0.6)
        return img

    # 광택
    def gloss(cx, cy, rx, ry, rot, a, soft=0.35):
        c, s = math.cos(rot), math.sin(rot)
        ex = ((X - cx) * c + (Y - cy) * s) / rx
        ey = (-(X - cx) * s + (Y - cy) * c) / ry
        over(img, WHITE, face * smooth(1.0, 1.0 - soft, np.hypot(ex, ey)) * a)

    if theme == 'basic':
        gloss(-0.22, -0.46, 0.34, 0.09, -0.52, 0.5)
        gloss(0.18, -0.58, 0.08, 0.045, -0.52, 0.45)
    elif theme == 'honey':
        # 꿀이 찬 칸: 아래가 짙은 호박색, 큰 광택, 공기 방울
        over(img, rgb('#E8960F') if kind == 'empty' else line, face * smooth(-0.1, 0.8, Y + X * 0.25) * 0.28)
        gloss(-0.2, -0.42, 0.42, 0.15, -0.5, 0.6)
        gloss(0.3, -0.5, 0.07, 0.05, -0.5, 0.6)
        for (bx, by, br) in [(0.36, 0.3, 0.07), (0.2, 0.47, 0.04), (-0.4, 0.2, 0.035)]:
            dd = np.hypot(X - bx, Y - by)
            over(img, WHITE, face * smooth(br + px, br - px, dd) * 0.28)
            over(img, WHITE, face * smooth(br * 0.45, br * 0.2, np.hypot(X - bx + br * 0.35, Y - by + br * 0.35)) * 0.8)
        over(img, WHITE, face * smooth(0.12, 0.0, np.abs(np.hypot(X * 0.9, Y - 0.05) - 0.62)) * smooth(0.1, 0.6, Y + X * 0.4) * 0.22)
    elif theme == 'jelly':
        # 말랑한 젤리: 속이 비쳐 보이는 밝은 가운데, 굵은 광택 줄, 설탕 반짝이
        over(img, WHITE, face * smooth(0.7, 0.0, np.hypot(X, Y - 0.1)) * 0.22)
        over(img, line, face * smooth(0.2, 0.75, Y) * 0.16)
        gloss(-0.24, -0.44, 0.4, 0.12, -0.52, 0.75, 0.25)
        gloss(0.27, -0.6, 0.07, 0.05, -0.52, 0.75, 0.25)
        over(img, WHITE, face * smooth(0.07, 0.02, np.abs(np.hypot(X, Y + 0.05) - 0.6)) * smooth(0.25, 0.6, Y - X * 0.3) * 0.4)
        for (bx, by, br) in [(0.4, 0.05, 0.035), (-0.38, 0.28, 0.028), (0.12, 0.5, 0.03), (-0.1, 0.12, 0.022)]:
            star = np.minimum(np.abs(X - bx) + np.abs(Y - by) * 3, np.abs(X - bx) * 3 + np.abs(Y - by))
            over(img, WHITE, face * smooth(br * 1.6, br * 0.3, star) * 0.9)
    elif theme == 'gem':
        gloss(-0.3, -0.42, 0.2, 0.05, -0.52, 0.7, 0.4)
        for (bx, by, br) in [(0.34, -0.3, 0.07), (-0.36, 0.34, 0.045)]:
            star = np.minimum(np.abs(X - bx) + np.abs(Y - by) * 4, np.abs(X - bx) * 4 + np.abs(Y - by))
            over(img, WHITE, face * smooth(br * 1.8, br * 0.2, star))
        # 금테 한 줄 (보석함)
        over(img, rgb('#E6C46A'), smooth(0.016, 0.008, np.abs(d + ow + rw * 0.5)) * 0.85)
    elif theme == 'xmas':
        gloss(-0.22, -0.3, 0.3, 0.07, -0.52, 0.45)
        # 눈 모자: 위쪽에 소복이 (빈 칸은 두껍게, 내 편 · 요괴 칸은 얇게)
        thick = 0.36 if kind == 'empty' else 0.2
        edge = -r + thick + 0.07 * np.sin(X * 9.0 + 0.6) + 0.035 * np.sin(X * 21.0 + 2.0) + np.abs(X) * 0.42
        cap = smooth(edge + px * 2, edge - px * 2, Y) * smooth(-0.03 + px, -0.03 - px, d)
        over(img, rgb('#B9CCE6'), smooth(edge + 0.07, edge - 0.01, Y) * face * 0.75)   # 눈 아래 그늘
        over(img, WHITE, cap)
        over(img, rgb('#DCE8F7'), cap * smooth(edge - 0.1, edge + 0.01, Y) * 0.8)
        # 얼음 결정 반짝임
        for (bx, by, br) in [(0.36, 0.28, 0.05), (-0.34, 0.42, 0.035)]:
            star = np.minimum(np.abs(X - bx) + np.abs(Y - by) * 4, np.abs(X - bx) * 4 + np.abs(Y - by))
            over(img, WHITE, face * smooth(br * 1.8, br * 0.2, star) * 0.9)
    if theme == 'basic' and kind == 'empty':
        # 기본 테마 빈 칸: 장 바닥 그림이 비쳐 보이게 안쪽을 반투명으로 (themes.ts paintTile 이 밑에 바닥 그림을 깐다)
        img[..., 3] *= 1 - 0.5 * face * smooth(0.0, 0.1, depth)
    return img


INK_F = np.array(INK, dtype=np.float64)


def to_image(arr):
    a = np.clip(arr[..., 3], 0, 1)
    out = np.dstack([np.clip(arr[..., :3], 0, 255), a * 255]).round().astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


CODE = '--code' in sys.argv   # raw 가 없는 그림을 예전처럼 코드로 그린다 (없으면 건너뛰어 지금 그림을 지킨다)


def raw(name):
    path = os.path.join(RAW, name)
    return Image.open(path) if os.path.exists(path) else None


def skip(name):
    """raw 원본이 없을 때: --code 가 아니면 지금 그림을 그대로 둔다"""
    if not CODE:
        print(f'raw/{name} 없음 — 건너뜀 (코드 그림으로 만들려면 --code)')
    return not CODE


def spans(alpha, axis, n):
    """알파가 있는 구간을 넓은 것부터 n 개 (왼쪽부터 순서대로) — 가로로 놓인 그림 n 개를 가른다"""
    on = (alpha > 40).sum(axis=axis) > 3
    out, start = [], None
    for i, v in enumerate(list(on) + [False]):
        if v and start is None:
            start = i
        elif not v and start is not None:
            out.append((start, i)); start = None
    out = sorted(sorted(out, key=lambda s: s[0] - s[1])[:n])
    assert len(out) == n, f'그림 {n} 개를 찾지 못함: {out}'
    return out


def raw_boxes(im, n):
    """가로로 놓인 그림 n 개의 (x0, y0, x1, y1)"""
    a = np.array(im.convert('RGBA'))[..., 3]
    out = []
    for (x0, x1) in spans(a, 0, n):
        (y0, y1), = spans(a[:, x0:x1], 1, 1)
        out.append((x0, y0, x1, y1))
    return out


def tile_from_raw(theme, kind, im, box):
    """SpriteCook 칸 그림 하나를 칸 틀(FW × FH)에 맞춘다: 그림을 칸보다 살짝 크게 얹고 정확한 육각 마스크로 자른 뒤 테두리를 긋는다"""
    th = THEMES[theme]
    line = rgb(th['empty'][1]) if kind == 'rock' else rgb(th[kind][1])
    w, h = FW * SS, FH * SS
    u = R_IMG * SS
    yy, xx = np.mgrid[0:h, 0:w]
    X = (xx + 0.5 - w / 2) / u
    Y = (yy + 0.5 - h / 2) / u
    r = 0.955
    ap = r * math.sqrt(3) / 2
    round_ = 0.16 if theme == 'jelly' else 0.1
    d = hex_sdf(X, Y, ap, round_)
    px = 1 / u
    # 원본 칸 → 육각 틀 (가로 2·ap, 세로 2·r) 보다 3% 크게: 원본의 들쭉날쭉한 가장자리는 마스크 밖으로 나간다
    grow_ = 1.03
    tw, th_ = round(2 * ap * u * grow_), round(2 * r * u * grow_)
    src = im.convert('RGBA').crop(box).resize((tw, th_), Image.LANCZOS)
    cv = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    cv.alpha_composite(src, ((w - tw) // 2, (h - th_) // 2))
    arr = np.array(cv).astype(np.float64)
    img = np.zeros((h, w, 4))
    img[..., :3] = arr[..., :3]
    img[..., 3] = arr[..., 3] / 255
    inside = smooth(px, -px, d)
    if theme == 'xmas':
        # 눈 모자는 칸 밖으로 살짝 나와도 된다 (밝은 눈만 남긴다)
        lum = arr[..., :3].min(axis=2)
        snow = smooth(200, 235, lum) * smooth(0.11, 0.07, d)
        img[..., 3] *= np.maximum(inside, snow)
    else:
        # 마스크 안은 빈 곳 없이 채운다 (원본 모서리가 모자란 곳은 테두리 색)
        fill = np.zeros((h, w, 4)); fill[..., :3] = mix(line, INK_F, 0.3); fill[..., 3] = inside
        a = img[..., 3:4] * inside[..., None]
        img[..., :3] = img[..., :3] * a + fill[..., :3] * (1 - a)
        img[..., 3] = inside
    # 테두리: 마스크 가장자리를 따라 또렷한 선 (네온은 빛나는 선 + 바깥 번짐)
    if theme == 'neon':
        k = 0.4 if kind == 'rock' else 1.0
        over(img, line, np.exp(-np.abs(d) / 0.06) * 0.6 * k * smooth(0.16, 0.02, d) * (d > -0.02))
        over(img, mix(line, INK_F, 0.55), smooth(-0.03, -0.012, d) * inside)
    else:
        edge = smooth(-0.045, -0.025, d) * inside
        keep = np.maximum(inside, img[..., 3]) if theme == 'xmas' else inside
        over(img, mix(line, INK_F, 0.42 if kind != 'rock' else 0.6), edge * (img[..., 3] > 0) * np.where(d < 0, 1, 0) * keep)
    if theme == 'basic' and kind == 'empty':
        # 기본 테마 빈 칸: 장 바닥 그림이 비쳐 보이게 안쪽을 반투명으로 (themes.ts paintTile 이 밑에 바닥 그림을 깐다)
        inner = hex_sdf(X, Y, ap * 0.7, round_)
        img[..., 3] *= 1 - 0.5 * smooth(0.02, -0.06, inner)
    return img


def build_hex():
    for theme in THEMES:
        sheet = Image.new('RGBA', (FW * len(KINDS), FH), (0, 0, 0, 0))
        src = raw(f'hex-{theme}.png')
        if not src and skip(f'hex-{theme}.png'):
            continue
        boxes = raw_boxes(src, len(KINDS)) if src else None
        for i, kind in enumerate(KINDS):
            arr = tile_from_raw(theme, kind, src, boxes[i]) if src else tile(theme, kind)
            im = to_image(arr).resize((FW, FH), Image.LANCZOS)
            sheet.paste(im, (i * FW, 0))
        save(sheet, f'hex-{theme}.webp', quality=92, alpha_quality=100)


# ---------- 판 바깥 바탕 ----------
BG_S = 64.0                 # 작은 칸 한 변 (그림 px)
BG_COLS, BG_ROWS = 4, 6     # 가로 4칸 · 세로 6줄이 한 번 (이어 붙는다)
BG_W, BG_H = 444, 576       # 4 × √3·64 ≈ 443.4 → 444, 6 × 1.5·64 = 576


def cell_hash(c, r, k=0):
    v = (c * 73856093) ^ (r * 19349663) ^ (k * 83492791)
    v = (v ^ (v >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((v ^ (v >> 16)) & 0xFFFF) / 65535.0


def bg_material(tex, base, w, h, blur=0):
    """SpriteCook 재질 그림 → w × h, 이어 붙게 (반 칸 민 그림과 가장자리에서 섞는다), 테마 판 색에 가깝게 (칸 · 말이 잘 보이게 차분히)"""
    im = tex.convert('RGB').resize((w, h), Image.LANCZOS)
    if blur:
        im = im.filter(ImageFilter.GaussianBlur(blur))
    a = np.array(im).astype(np.float64)
    yy, xx = np.mgrid[0:h, 0:w]
    ex = np.minimum(xx, w - 1 - xx) / (w * 0.18)
    ey = np.minimum(yy, h - 1 - yy) / (h * 0.18)
    wgt = (smooth(0, 1, ex) * smooth(0, 1, ey))[..., None]
    a = a * wgt + np.roll(a, (h // 2, w // 2), axis=(0, 1)) * (1 - wgt)
    mean = a.reshape(-1, 3).mean(axis=0)
    a = base + (a - mean) * 0.75          # 평균 색 = 테마 판 색, 무늬 대비는 조금 줄인다
    return np.clip(a, 0, 255)


def build_bg():
    ss = 2
    w, h = BG_W * ss, BG_H * ss
    yy, xx = np.mgrid[0:h, 0:w]
    px_ = (xx + 0.5) / ss
    py_ = (yy + 0.5) / ss
    cw = BG_W / BG_COLS             # 칸 가로 간격
    rh = BG_H / BG_ROWS             # 줄 간격
    sx = cw / (math.sqrt(3) * BG_S) # 가로를 살짝 늘여 딱 이어 붙게
    best = np.full((h, w), 1e9)
    bx = np.zeros((h, w)); by = np.zeros((h, w)); bid = np.zeros((h, w))
    for r in range(-1, BG_ROWS + 2):
        for c in range(-1, BG_COLS + 2):
            cx = (c + 0.5 * (r & 1)) * cw
            cy = r * rh
            dx = (px_ - cx) / sx
            dy = py_ - cy
            m = np.maximum(np.abs(dx), 0.5 * np.abs(dx) + 0.8660254 * np.abs(dy))  # 변까지 재는 거리
            cc = (c + (1 if (r % BG_ROWS != r and (r & 1) != ((r % BG_ROWS) & 1)) else 0)) % BG_COLS
            idv = cell_hash(cc, r % BG_ROWS)
            take = m < best
            best = np.where(take, m, best)
            bx = np.where(take, dx, bx); by = np.where(take, dy, by); bid = np.where(take, idv, bid)
    ap = BG_S * 0.8660254
    edge = ap - best                # 칸 벽까지 거리 (벽에서 0)
    rad = np.hypot(bx, by) + 1e-6
    lit = -(bx / rad * 0.55 + by / rad * 0.83)  # 칸 안에서 위 · 왼쪽 벽 쪽이 +
    for theme, th in THEMES.items():
        base = rgb(th['board'])
        img = np.broadcast_to(base, (h, w, 3)).copy()
        tex = raw(f'bg-{theme}.png')
        if not tex and skip(f'bg-{theme}.png'):
            continue
        if tex:
            img = bg_material(tex, base, w, h, blur=10 if theme == 'honey' else 0)
        soft = 0.6 if tex else 1.0   # 재질 그림이 있으면 코드 무늬는 조금 약하게

        def put(col, a):
            nonlocal img
            a = np.clip(a, 0, 1)[..., None]
            img = img * (1 - a) + np.asarray(col, dtype=np.float64) * a

        dark = theme in ('gem', 'neon', 'xmas')
        k = 1.5 if dark else 1.0
        # 칸마다 조금씩 다른 밝기
        put(WHITE, (bid > 0.55) * (bid - 0.55) * 0.12 * k * soft)
        put(BLACK, (bid < 0.4) * (0.4 - bid) * 0.16 * soft)
        # 꺼진 칸: 위 벽 아래 그늘, 아래 벽 위 받는 빛
        near = np.exp(-edge / 9.0)
        put(BLACK, near * np.clip(lit, 0, 1) * 0.22)
        put(WHITE, near * np.clip(-lit, 0, 1) * 0.06 * k)
        # 벽
        wall = smooth(5.0, 3.5, edge)
        wall_col = {
            'basic': mix(base, rgb('#C9A878'), 0.30), 'honey': mix(base, rgb('#FFC83A'), 0.34), 'jelly': mix(base, rgb('#F0B8FF'), 0.30),
            'gem': mix(base, rgb('#D9B45A'), 0.30), 'neon': mix(base, rgb('#5aa8ff'), 0.30), 'xmas': mix(base, rgb('#9FE0B8'), 0.22),
        }[theme]
        put(wall_col, wall * (0.8 if tex else 1.0))
        put(WHITE, smooth(2.2, 0.8, edge) * (0.05 * k))
        if theme == 'honey':
            # 꿀이 찬 칸 몇 개
            full = (bid > 0.72) * smooth(6.0, 9.0, edge)
            put(rgb('#C98A1A'), full * 0.5)
            put(WHITE, full * smooth(14, 6, np.hypot(bx + 16, by + 22) * 0.9) * 0.22)
        if theme == 'jelly':
            # 사탕 뿌리개
            dots = smooth(7.0, 5.5, np.hypot(bx - 14, by + 6)) * (bid > 0.5) + smooth(5.0, 3.5, np.hypot(bx + 18, by - 16)) * (bid < 0.5)
            put(rgb('#FFD0EC'), dots * 0.22)
        if theme == 'gem':
            star = np.minimum(np.abs(bx) + np.abs(by) * 4, np.abs(bx) * 4 + np.abs(by))
            put(rgb('#F6E3A0'), smooth(16, 2, star) * (bid > 0.66) * 0.45)
        if theme == 'neon':
            glow = np.exp(-np.abs(edge - 2.0) / 7.0)
            put(np.where((bid > 0.5)[..., None], rgb('#ff7be0'), rgb('#5aa8ff')), glow * 0.16)
        if theme == 'xmas':
            dots = smooth(5.5, 4.0, np.hypot(bx - 10, by + 12)) * (bid > 0.45) + smooth(3.5, 2.2, np.hypot(bx + 20, by - 8))
            put(WHITE, dots * 0.2)
            star = np.minimum(np.abs(bx) + np.abs(by) * 4, np.abs(bx) * 4 + np.abs(by))
            put(WHITE, smooth(14, 2, star) * (bid < 0.2) * 0.3)
        im = Image.fromarray(np.clip(img, 0, 255).round().astype(np.uint8), 'RGB').resize((BG_W, BG_H), Image.LANCZOS)
        save(im, f'bg-{theme}.webp', quality=86)


# ---------- 돌장승 ----------
TS = 192
TSS = 4


def build_totem():
    sheet = Image.new('RGBA', (TS * 2, TS), (0, 0, 0, 0))
    src = raw('totem.png')
    if src:
        # 두 그림을 같은 배율로 (보통 그림 키 = 180), 발밑 y = 188 · 가로 가운데 (art.ts drawTotem 이 칸 아래 0.955 에 발을 둔다)
        src = src.convert('RGBA')
        boxes = raw_boxes(src, 2)
        k = 180 / (boxes[0][3] - boxes[0][1])
        for i, box in enumerate(boxes):
            im = src.crop(box)
            im = im.resize((min(TS, round(im.width * k)), round(im.height * k)), Image.LANCZOS)
            sheet.alpha_composite(im, (i * TS + (TS - im.width) // 2, 188 - im.height))
        save(sheet, 'totem.webp', quality=92, alpha_quality=100)
        return
    if skip('totem.png'):
        return
    for i, hit in enumerate([False, True]):
        sheet.paste(totem(hit), (i * TS, 0))
    save(sheet, 'totem.webp', quality=94, alpha_quality=100)


def totem(hit):
    S = TS * TSS
    k = TSS
    cv = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    rnd = np.random.RandomState(7)

    def tint(c):
        if not hit:
            return tuple(int(v) for v in c)
        return tuple(int(v) for v in mix(np.array(c, dtype=np.float64), np.array([236.0, 120, 104]), 0.34))

    STONE = tint((171, 177, 184))
    LIGHT = tint((203, 208, 213))
    PALE = tint((226, 230, 233))
    SHADE = tint((132, 139, 150))
    DEEP = tint((101, 108, 122))
    MOSS, MOSS_D, MOSS_L = (122, 168, 84), (86, 128, 62), (164, 204, 112)

    def mask(fn):
        m = Image.new('L', (S, S), 0)
        fn(ImageDraw.Draw(m))
        return m

    def grow(m, px):
        return m.filter(ImageFilter.GaussianBlur(px * k * 0.6)).point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.GaussianBlur(k * 0.4))

    def P(pts):
        return [(x * k, y * k) for x, y in pts]

    def paint(m, fill, ow=4.2):
        if ow:
            cv.paste(INK + (255,), (0, 0), grow(m, ow))
        cv.paste(fill + (255,), (0, 0), m)

    def shade(m, fn, col, a=1.0):
        s = ImageChops.multiply(m, mask(fn))
        if a < 1:
            s = s.point(lambda v: int(v * a))
        cv.paste(col + (255,), (0, 0), s)

    def speckle(m, n, cols, rmin=0.6, rmax=1.5, a=0.55):
        sp = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(sp)
        box = m.getbbox()
        for _ in range(n):
            x = rnd.uniform(box[0], box[2]); y = rnd.uniform(box[1], box[3]); r = rnd.uniform(rmin, rmax) * k
            c = cols[rnd.randint(len(cols))]
            d.ellipse([x - r, y - r * 0.8, x + r, y + r * 0.8], fill=c + (int(255 * a),))
        sp.putalpha(ImageChops.multiply(sp.getchannel('A'), m))
        cv.alpha_composite(sp)

    def rr(d, box, rad, **kw):
        d.rounded_rectangle([box[0] * k, box[1] * k, box[2] * k, box[3] * k], rad * k, **kw)

    def el(d, cx, cy, rx, ry, **kw):
        d.ellipse([(cx - rx) * k, (cy - ry) * k, (cx + rx) * k, (cy + ry) * k], **kw)

    # 몸통 (아래로 살짝 넓어지는 돌기둥)
    body = mask(lambda d: (d.polygon(P([(66, 100), (126, 100), (131, 172), (61, 172)]), fill=255), rr(d, (61, 158, 131, 184), 11, fill=255)))
    paint(body, STONE)
    shade(body, lambda d: d.polygon(P([(112, 96), (140, 96), (140, 190), (117, 190)]), fill=255), SHADE)
    shade(body, lambda d: rr(d, (56, 174, 136, 190), 6, fill=255), SHADE)
    shade(body, lambda d: d.polygon(P([(112, 174), (140, 174), (140, 190), (117, 190)]), fill=255), DEEP)
    shade(body, lambda d: rr(d, (66, 108, 72, 160), 3, fill=255), LIGHT)
    shade(body, lambda d: rr(d, (58, 96, 136, 112), 2, fill=255), SHADE)  # 턱 밑 그늘
    speckle(body, 90, [DEEP, PALE, SHADE])
    # 배에 모은 두 손 (돌하르방처럼)
    for sx_ in (-1, 1):
        cx = 96 + sx_ * 13
        hand = mask(lambda d, cx=cx, sx_=sx_: (el(d, cx, 138 - sx_ * 3, 13, 8, fill=255)))
        paint(hand, LIGHT if sx_ < 0 else STONE, 3.2)
        shade(hand, lambda d, cx=cx, sx_=sx_: el(d, cx + 3, 142 - sx_ * 3, 13, 6, fill=255), SHADE if sx_ > 0 else STONE)
        fing = mask(lambda d, cx=cx, sx_=sx_: [d.line(P([(cx + sx_ * j * 4.5 - 2, 133 - sx_ * 3), (cx + sx_ * j * 4.5 - 2, 141 - sx_ * 3)]), fill=255, width=int(1.6 * k)) for j in (0, 1)])
        cv.paste(DEEP + (255,), (0, 0), ImageChops.multiply(fing, hand))
    # 금 간 곳
    crack = mask(lambda d: d.line(P([(120, 150), (115, 157), (119, 163), (113, 171)]), fill=255, width=int(1.6 * k), joint='curve'))
    cv.paste(DEEP + (255,), (0, 0), ImageChops.multiply(crack, body))

    # 머리 (큼직한 둥근 돌)
    head = mask(lambda d: rr(d, (47, 34, 145, 112), 30, fill=255))
    paint(head, STONE)
    shade(head, lambda d: rr(d, (120, 30, 160, 116), 0, fill=255), SHADE)
    shade(head, lambda d: el(d, 104, 124, 60, 22, fill=255), SHADE)
    shade(head, lambda d: (el(d, 142, 118, 30, 30, fill=255)), DEEP, 0.6)
    shade(head, lambda d: rr(d, (53, 48, 59, 86), 3, fill=255), LIGHT)
    speckle(head, 120, [DEEP, PALE, SHADE])
    # 귀
    for sx_ in (-1, 1):
        ear = mask(lambda d, sx_=sx_: el(d, 96 + sx_ * 50, 74, 7, 12, fill=255))
        paint(ear, LIGHT if sx_ < 0 else SHADE, 3.6)
        shade(ear, lambda d, sx_=sx_: el(d, 96 + sx_ * 50, 75, 3, 6, fill=255), SHADE if sx_ < 0 else DEEP)
    cv.paste(STONE + (255,), (0, 0), mask(lambda d: rr(d, (52, 56, 60, 94), 4, fill=255)))
    cv.paste(SHADE + (255,), (0, 0), mask(lambda d: rr(d, (132, 56, 140, 94), 4, fill=255)))

    # 벙거지 (챙 + 둥근 모자)
    dome = mask(lambda d: (el(d, 96, 30, 34, 23, fill=255), rr(d, (62, 28, 130, 42), 4, fill=255)))
    paint(dome, STONE)
    shade(dome, lambda d: rr(d, (112, 0, 140, 50), 0, fill=255), SHADE)
    shade(dome, lambda d: el(d, 82, 19, 13, 5, fill=255), PALE)
    speckle(dome, 40, [DEEP, PALE])
    brim = mask(lambda d: rr(d, (40, 35, 152, 50), 7.5, fill=255))
    paint(brim, LIGHT)
    shade(brim, lambda d: rr(d, (40, 44, 152, 52), 0, fill=255), STONE)
    shade(brim, lambda d: rr(d, (118, 30, 156, 52), 0, fill=255), SHADE)
    shade(brim, lambda d: rr(d, (50, 37.5, 104, 40.5), 1.5, fill=255), PALE)
    speckle(brim, 30, [DEEP, PALE])
    # 이끼 (모자 위 · 발치)
    moss = mask(lambda d: (el(d, 118, 14, 11, 6, fill=255), el(d, 108, 11, 8, 5, fill=255), el(d, 126, 20, 7, 5, fill=255)))
    paint(ImageChops.multiply(moss, grow(dome, 1)), MOSS, 3.0)
    cv.paste(MOSS_L + (255,), (0, 0), ImageChops.multiply(mask(lambda d: (el(d, 112, 10.5, 6, 2.6, fill=255))), moss))
    cv.paste(MOSS_D + (255,), (0, 0), ImageChops.multiply(mask(lambda d: (el(d, 124, 20, 8, 3, fill=255))), moss))

    # ---- 얼굴 ----
    # 눈: 툭 튀어나온 왕방울 눈
    for sx_ in (-1, 1):
        ex, ey = 96 + sx_ * 23, 72
        if hit:
            gt = mask(lambda d, ex=ex, sx_=sx_: d.line(P([(ex - sx_ * 9, ey - 8), (ex + sx_ * 7, ey), (ex - sx_ * 9, ey + 8)]), fill=255, width=int(4.6 * k), joint='curve'))
            for (x_, y_) in [(ex - sx_ * 9, ey - 8), (ex + sx_ * 7, ey), (ex - sx_ * 9, ey + 8)]:
                el(ImageDraw.Draw(gt), x_, y_, 2.3, 2.3, fill=255)
            cv.paste(INK + (255,), (0, 0), gt)
            continue
        eye = mask(lambda d, ex=ex: el(d, ex, ey, 13.5, 13, fill=255))
        paint(eye, PALE, 3.6)
        shade(eye, lambda d, ex=ex: el(d, ex + 3, ey + 9, 14, 8, fill=255), LIGHT)
        pupil = mask(lambda d, ex=ex, sx_=sx_: el(d, ex - sx_ * 3.5, ey + 3, 5.2, 5.8, fill=255))
        cv.paste(INK + (255,), (0, 0), ImageChops.multiply(pupil, eye))
        cv.paste((255, 255, 255, 255), (0, 0), mask(lambda d, ex=ex, sx_=sx_: el(d, ex - sx_ * 3.5 - 2, ey + 0.5, 1.7, 1.7, fill=255)))
        # 눈꺼풀: 안쪽으로 내리깐 찌푸린 눈
        lid = mask(lambda d, ex=ex, sx_=sx_: d.polygon(P([(ex - sx_ * 18, ey - 16), (ex + sx_ * 18, ey - 16), (ex + sx_ * 18, ey - 7.5), (ex - sx_ * 18, ey + 1.5)]), fill=255))
        lidm = ImageChops.multiply(lid, grow(eye, 1.5))
        cv.paste(SHADE + (255,), (0, 0), lidm)
        edge = mask(lambda d, ex=ex, sx_=sx_: d.line(P([(ex + sx_ * 14.5, ey - 6.2), (ex - sx_ * 14.5, ey + 0.8)]), fill=255, width=int(3.4 * k)))
        cv.paste(INK + (255,), (0, 0), ImageChops.multiply(edge, grow(eye, 3)))
    # 눈썹: 굵고 화난 돌 눈썹
    for sx_ in (-1, 1):
        if hit:
            brow = mask(lambda d, sx_=sx_: d.polygon(P([(96 + sx_ * 10, 53), (96 + sx_ * 37, 50), (96 + sx_ * 38, 57), (96 + sx_ * 11, 60)]), fill=255))
        else:
            brow = mask(lambda d, sx_=sx_: d.polygon(P([(96 + sx_ * 7, 62), (96 + sx_ * 39, 49), (96 + sx_ * 41, 58), (96 + sx_ * 9, 71.5)]), fill=255))
        paint(brow, DEEP, 3.4)
        shade(brow, lambda d, sx_=sx_: d.polygon(P([(96 + sx_ * 7, 60), (96 + sx_ * 39, 47), (96 + sx_ * 40, 52), (96 + sx_ * 8, 65)]), fill=255), SHADE)
    # 코: 주먹코
    nose = mask(lambda d: (rr(d, (87, 62, 105, 92), 8, fill=255), el(d, 96, 88, 13.5, 9.5, fill=255)))
    paint(nose, LIGHT, 3.6)
    shade(nose, lambda d: (rr(d, (99, 60, 112, 100), 0, fill=255)), STONE)
    shade(nose, lambda d: el(d, 100, 96, 14, 5, fill=255), SHADE)
    shade(nose, lambda d: rr(d, (90, 66, 93, 82), 1.5, fill=255), PALE)
    # 입: 꾹 다문 八자 입 + 삐죽 나온 이
    if hit:
        mouth = mask(lambda d: el(d, 96, 104.5, 9, 5.5, fill=255))
        paint(mouth, (92, 44, 40), 3.4)
    else:
        mouth = mask(lambda d: (d.line(P([(77, 108.5), (85, 103.5), (96, 102), (107, 103.5), (115, 108.5)]), fill=255, width=int(4.2 * k), joint='curve'),
                                el(d, 77, 108.5, 2.1, 2.1, fill=255), el(d, 115, 108.5, 2.1, 2.1, fill=255)))
        cv.paste(INK + (255,), (0, 0), mouth)
        for tx in (86.5, 101.5):
            tooth = mask(lambda d, tx=tx: rr(d, (tx, 103, tx + 6, 109.5), 1.6, fill=255))
            paint(tooth, (250, 246, 236), 2.6)
    # 볼의 정 자국
    for (x_, y_) in [(62, 96), (66, 101), (129, 96)]:
        cv.paste(SHADE + (255,), (0, 0), mask(lambda d, x_=x_, y_=y_: d.line(P([(x_, y_), (x_ + 4, y_ - 2.5)]), fill=255, width=int(1.7 * k))))

    # 발치 이끼 · 풀
    foot = mask(lambda d: (el(d, 66, 180, 13, 7, fill=255), el(d, 78, 183, 9, 5, fill=255), el(d, 128, 182, 10, 5.5, fill=255)))
    paint(foot, MOSS, 3.2)
    cv.paste(MOSS_L + (255,), (0, 0), ImageChops.multiply(mask(lambda d: (el(d, 63, 177, 8, 3, fill=255), el(d, 126, 180, 6, 2.4, fill=255))), foot))
    cv.paste(MOSS_D + (255,), (0, 0), ImageChops.multiply(mask(lambda d: (el(d, 72, 185, 12, 3, fill=255), el(d, 131, 186, 8, 2.6, fill=255))), foot))
    return cv.resize((TS, TS), Image.LANCZOS)


def save(im, name, **kw):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    im.save(path, 'WEBP', method=6, **kw)
    print(f'{name}  {im.size[0]}x{im.size[1]}  {os.path.getsize(path) / 1024:.1f} KB')


def build_card():
    src = raw('card.png')
    if not src:
        print('raw/card.png 없음 — 로비 카드는 그대로 (scripts/card.html 로 찍은 합성 카드를 쓸 수도 있다)')
        return
    im = src.convert('RGB')
    w = round(im.height * 1.6)
    x = (im.width - w) // 2
    im = im.crop((x, 0, x + w, im.height)).resize((640, 400), Image.LANCZOS)
    # 다른 로비 카드처럼 256색 PNG (용량), webp 는 scripts/make-webp.py 가 만든다
    im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(CARD, optimize=True)
    print(f'card-hive.png  640x400  {os.path.getsize(CARD) / 1024:.1f} KB')


if __name__ == '__main__':
    want = [a for a in sys.argv[1:] if not a.startswith('--')] or ['hex', 'bg', 'totem', 'card']
    if 'hex' in want:
        build_hex()
    if 'bg' in want:
        build_bg()
    if 'totem' in want:
        build_totem()
    if 'card' in want:
        build_card()
