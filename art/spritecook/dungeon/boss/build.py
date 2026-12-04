"""
시아던전 보스 그림 자르기 (SpriteCook 포즈 시트 → games/dungeon/public/art/boss/<kind>.png + .json)

  python art/spritecook/dungeon/boss/build.py [kind …]     (없으면 전부)

 - raw/<kind>-<n>.png : SpriteCook 에서 받은 시트 (2752×1536, 민무늬 배경 — git 에 넣지 않음)
 - 배경 지우기: 가장자리에서 이어진 배경색만 지운다 (굵은 테두리 안쪽의 흰색은 남는다). holes=True 면
   몸에 둘러싸인 큰 배경 구멍 (꼬리 고리 · 다리 사이) 도 지운다.
 - 칸 나누기: 줄 · 칸 사이의 빈 틈을 찾아 자른다 (시트가 정확한 격자가 아니어서).
 - 모든 칸은 왼쪽 보기. 시트에서 오른쪽을 보는 칸은 flip 으로 뒤집는다.
 - 발 기준선 = 칸 그림의 맨 아래 (뛰는 칸도 띄우지 않는다 — 높이는 게임이 더한다). cx = 그림 무게 가운데.
 - 결과: 같은 크기 칸 격자 (cols 칸씩), 팔레트 PNG. cut/ 에 배경 지운 시트, all.png 에 전체 확인판.
"""
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
RAW = HERE / 'raw'
CUT = HERE / 'cut'
OUT = ROOT / 'games' / 'dungeon' / 'public' / 'art' / 'boss'
PAD = 6
COLS = 6

A = 'all'
# kind → 설정. sheets: (파일, 가로 칸, 세로 칸, 칸 이름들, 뒤집을 칸 이름 또는 'all')
BOSSES = {
    'shadowDragon': dict(
        idle_h=340, holes=(22, 600),
        sheets=[('shadowDragon-1', 3, 2, ['idle', 'walk', 'walk2', 'ready', 'attack', 'hit'], []),
                ('shadowDragon-2', 3, 2, ['breath', 'cast', 'sweep', 'charge', 'down', 'idle2'], [])],
        cells=dict(idle=['idle', 'idle2'], walk=['walk', 'walk2'], ready=['ready'], attack=['attack'], hit=['hit'],
                   breath=['breath'], cast=['cast'], sweep=['sweep'], charge=['charge'], down=['down']),
        moves=dict(breath='breath', sweep='sweep', bolt='cast', volley='cast', summon='cast', charge='charge', chargeWarn='ready'),
    ),
    'thunderRooster': dict(
        idle_h=340, holes=True,
        sheets=[('thunderRooster-1', 3, 2, ['idle', 'walk', 'walk2', 'ready', 'attack', 'hit'], ['attack']),
                ('thunderRooster-2', 3, 2, ['cast', 'sweep', 'throw', 'charge', 'down', 'idle2'], [])],
        cells=dict(idle=['idle', 'idle2'], walk=['walk', 'walk2'], ready=['ready'], attack=['attack'], hit=['hit'],
                   cast=['cast'], sweep=['sweep'], throw=['throw'], charge=['charge', 'attack'], down=['down']),
        moves=dict(bolt='cast', summon='cast', volley='throw', sweep='sweep', charge='charge', chargeWarn='ready'),
    ),
    'windYokai': dict(
        idle_h=340, holes=False,
        sheets=[('windYokai-1', 3, 2, ['idle', 'walk', 'walk2', 'ready', 'attack', 'hit'], ['walk2', 'attack']),
                ('windYokai-2', 3, 2, ['gust', 'cast', 'sweep', 'charge', 'down', 'idle2'], ['sweep'])],
        cells=dict(idle=['idle', 'idle2'], walk=['walk', 'walk2'], ready=['ready'], attack=['attack'], hit=['hit'],
                   gust=['gust'], cast=['cast'], sweep=['sweep'], charge=['charge', 'attack'], down=['down']),
        moves=dict(gust='gust', gustWarn='ready', volley='cast', summon='cast', sweep='sweep', charge='charge', chargeWarn='ready'),
    ),
    'monkeyKing': dict(
        idle_h=340, holes=True,
        sheets=[('monkeyKing-1', 3, 2, ['idle', 'walk', 'walk2', 'ready', 'attack', 'hit'], []),
                ('monkeyKing-2', 3, 2, ['vanish', 'slash', 'throw', 'charge', 'cast', 'down'], ['slash', 'throw', 'charge'])],
        cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], attack=['attack'], hit=['hit'],
                   vanish=['vanish'], slash=['slash'], throw=['throw'], charge=['charge'], cast=['cast'], down=['down']),
        moves=dict(blink='vanish', blinkHit='slash', slamWarn='ready', slam='attack', throw='throw', charge='charge', summon='cast'),
    ),
    'mortar': dict(
        idle_h=340, holes=False, unglyph=['mortar-1'],
        sheets=[('mortar-1', 3, 2, ['idle', 'walk', 'walk2', 'ready', 'attack', 'hit'], A),
                ('mortar-2', 3, 2, ['sweep', 'throw', 'stomp', 'cast', 'down', 'idle2'], ['sweep', 'throw', 'cast', 'idle2'])],
        cells=dict(idle=['idle', 'idle2'], walk=['walk', 'walk2'], ready=['ready'], attack=['attack'], hit=['hit'],
                   sweep=['sweep'], throw=['throw'], stomp=['stomp'], cast=['cast'], down=['down']),
        moves=dict(slamWarn='ready', slam='attack', throw='throw', stomp='stomp', sweep='sweep', summon='cast'),
    ),
    'rider': dict(
        idle_h=250, holes=(14, 700), idle='g0',
        sheets=[('rider-1', 2, 2, ['g0', 'g1', 'g2', 'g3'], [])],
        cells=dict(gallop=['g0', 'g1', 'g2', 'g3']),
        moves={},
    ),
    # 불뱀 (2차): 붉은 짐승 → 불꽃 두른 뱀. walk2 = walk 를 물결로 휜 칸 (기어가는 두 번째 칸)
    'fireSnake': dict(
        idle_h=280, holes=(24, 250), wave=dict(walk2='walk'),
        sheets=[('fireSnake-2', 4, 2, ['idle', 'walk', 'breath', 'sweep', 'charge', 'cast', 'hit', 'down'], ['idle', 'walk', 'breath', 'charge', 'cast', 'hit'])],
        cells=dict(idle=['idle'], walk=['walk', 'walk2'], breath=['breath'], sweep=['sweep'], charge=['charge'], cast=['cast'], hit=['hit'], down=['down']),
        moves=dict(breath='breath', sweep='sweep', charge='charge', volley='cast'),
    ),
    'imugi': dict(
        idle_h=300, holes=True,
        sheets=[('imugi-1', 4, 2, ['idle', 'walk', 'breath', 'sweep', 'cast', 'charge', 'hit', 'down'], A)],
        cells=dict(idle=['idle'], walk=['walk', 'idle'], breath=['breath'], sweep=['sweep'], cast=['cast'], charge=['charge'], hit=['hit'], down=['down']),
        moves=dict(breath='breath', sweep='sweep', throw='cast', summon='cast', charge='charge'),
    ),
    'shadowBoss': dict(
        idle_h=320, holes=(22, 500),
        sheets=[('shadowBoss-1', 4, 2, ['idle', 'walk', 'vanish', 'attack', 'cast', 'sweep', 'hit', 'down'], [])],
        cells=dict(idle=['idle'], walk=['walk', 'idle'], vanish=['vanish'], attack=['attack'], cast=['cast'], sweep=['sweep'], hit=['hit'], down=['down']),
        moves=dict(blink='vanish', blinkHit='attack', volley='cast', bolt='cast', summon='cast', sweep='sweep'),
    ),
    'gumiho': dict(
        idle_h=300, holes=True,
        # 2차: 모든 칸 옆모습 (첫 시트는 idle · cast · vanish 가 앞을 보고 앉아 있었다)
        sheets=[('gumiho-3', 4, 2, ['idle', 'walk', 'vanish', 'attack', 'cast', 'charge', 'hit', 'down'], ['cast', 'charge', 'hit', 'down'])],
        cells=dict(idle=['idle'], walk=['walk', 'idle'], vanish=['vanish'], attack=['attack'], cast=['cast'], charge=['charge'], hit=['hit'], down=['down']),
        moves=dict(blink='vanish', blinkHit='attack', volley='cast', summon='cast', charge='charge'),
    ),
    'cloudYokai': dict(
        idle_h=300, holes=True,
        # 2차: slam = 배로 덮치는 낮은 칸 (첫 시트는 엉덩이를 든 키 큰 칸)
        sheets=[('cloudYokai-2', 4, 2, ['idle', 'walk', 'cast', 'ready', 'slam', 'roar', 'hit', 'down'], A)],
        cells=dict(idle=['idle'], walk=['walk', 'idle'], cast=['cast'], ready=['ready'], slam=['slam'], roar=['roar'], hit=['hit'], down=['down']),
        moves=dict(bolt='cast', summon='cast', slamWarn='ready', slam='slam', volley='roar'),
    ),
    'yokaiKing': dict(
        idle_h=340, holes=False,
        sheets=[('yokaiKing-1', 5, 2, ['idle', 'walk', 'ready', 'attack', 'charge', 'stomp', 'breath', 'cast', 'hit', 'down'], A)],
        cells=dict(idle=['idle'], walk=['walk', 'idle'], ready=['ready'], attack=['attack'], charge=['charge'], stomp=['stomp'], breath=['breath'], cast=['cast'], hit=['hit'], down=['down']),
        moves=dict(charge='charge', slamWarn='ready', slam='attack', stomp='stomp', throw='attack', breath='breath', summon='cast'),
    ),
    'bigWisp': dict(
        # 2차: 분홍 도깨비 → 큰 푸른 도깨비불 (초록 바탕 시트, 칸 아래 글자는 erase 로 지움)
        idle_h=320, holes=(40, 400), tol=70, erase=[(0, 640, 2752, 800), (0, 1392, 2752, 1536)],
        sheets=[('bigWisp-2', 5, 2, ['idle', 'walk', 'walk2', 'ready', 'charge', 'jump', 'slam', 'cast', 'hit', 'down'], A)],
        cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], charge=['charge'], jump=['jump'], slam=['slam'], cast=['cast'], hit=['hit'], down=['down']),
        moves=dict(chargeWarn='ready', charge='charge', slamWarn='jump', slam='slam', summon='cast'),
    ),
    'rockGiant': dict(
        idle_h=300, holes=False,
        sheets=[('rockGiant-1', 4, 2, ['idle', 'walk', 'ready', 'attack', 'throw', 'charge', 'hit', 'down'], A)],
        cells=dict(idle=['idle'], walk=['walk', 'idle'], ready=['ready'], attack=['attack'], throw=['throw'], charge=['charge'], hit=['hit'], down=['down']),
        moves=dict(slamWarn='ready', slam='attack', stomp='attack', throw='throw', charge='charge'),
    ),
}


def bg_color(rgb):
    edge = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    return np.median(edge, axis=0)


def flood_bg(cand):
    """cand(bool): 배경색에 가까운 점. 가장자리에서 이어진 것만 True."""
    h, w = cand.shape
    m = Image.fromarray((cand * 255).astype(np.uint8), 'L')
    # 가장자리 한 줄을 배경으로 깔아 두면 씨앗 하나로 다 닿는다
    big = Image.new('L', (w + 2, h + 2), 255)
    big.paste(m, (1, 1))
    ImageDraw.floodfill(big, (0, 0), 128)
    return np.asarray(big)[1:-1, 1:-1] == 128


def big_holes(cand, bg, min_area):
    """가장자리에 닿지 않은 배경색 덩어리 가운데 큰 것 (1/4 로 줄여 찾고 원래 크기에서 채운다)."""
    rest = cand & ~bg
    h, w = rest.shape
    small = np.asarray(Image.fromarray((rest * 255).astype(np.uint8)).resize((w // 4, h // 4), Image.BOX)) > 250
    seen = np.zeros_like(small)
    out = np.zeros_like(rest)
    sh, sw = small.shape
    full = None
    for y, x in zip(*np.nonzero(small)):
        if seen[y, x]:
            continue
        q = deque([(y, x)])
        seen[y, x] = True
        n = 0
        while q:
            cy, cx = q.popleft()
            n += 1
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < sh and 0 <= nx < sw and small[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        if n * 16 >= min_area:
            if full is None:
                full = Image.fromarray((rest * 255).astype(np.uint8), 'L').copy()
            ImageDraw.floodfill(full, (int(x) * 4 + 1, int(y) * 4 + 1), 128)
    if full is not None:
        out = np.asarray(full) == 128
    return out


def unglyph(rgb):
    """방아 요괴 앞치마의 글자 지우기: 파란 천에 둘러싸인 밝은 점을 천 색으로."""
    r, g, b = [rgb[..., i].astype(int) for i in range(3)]
    blue = (b > r + 35) & (b > 110) & (r < 130)
    m = Image.fromarray((blue * 255).astype(np.uint8), 'L')
    closed = np.asarray(m.filter(ImageFilter.MaxFilter(45)).filter(ImageFilter.MinFilter(45))) > 0
    light = (np.minimum(np.minimum(r, g), b) > 105) & ~blue
    fix = closed & light
    fix = np.asarray(Image.fromarray((fix * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    fix &= closed & (np.minimum(np.minimum(r, g), b) > 60)
    out = rgb.copy()
    out[fix] = np.median(rgb[blue], axis=0).astype(np.uint8)
    return out


def pink(rgba):
    """큰 도깨비불: 시트가 주황빛으로 나와 살색만 원래 그림의 분홍으로 돌린다."""
    im = Image.fromarray(rgba[..., :3], 'RGB').convert('HSV')
    hsv = np.asarray(im).astype(int)
    hh, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    skin = ((hh <= 14) | (hh >= 250)) & (s > 60) & (v > 120)
    hh = np.where(skin, (hh - 16) % 256, hh)
    s = np.where(skin, (s * 0.82).astype(int), s)
    out = np.stack([hh, s, v], -1).astype(np.uint8)
    rgb = np.asarray(Image.fromarray(out, 'HSV').convert('RGB'))
    res = rgba.copy()
    res[..., :3] = rgb
    return res


def cutout(name, cfg):
    """배경을 지운 RGBA 시트 (cut/<name>.png 에 남겨 둔다)."""
    dst = CUT / f'{name}.png'
    src = RAW / f'{name}.png'
    if dst.exists() and dst.stat().st_mtime > max(src.stat().st_mtime, Path(__file__).stat().st_mtime):
        return np.asarray(Image.open(dst).convert('RGBA'))
    rgb = np.asarray(Image.open(src).convert('RGB'))
    if name in cfg.get('unglyph', []):
        rgb = unglyph(rgb)
    bgc = bg_color(rgb)
    if cfg.get('erase'):          # 칸 아래에 적힌 글자 띠: 배경색으로 덮는다
        rgb = rgb.copy()
        for x0, y0, x1, y1 in cfg['erase']:
            rgb[y0:y1, x0:x1] = bgc.astype(np.uint8)
    dist = np.abs(rgb.astype(int) - bgc.astype(int)).max(axis=2)
    cand = dist < cfg.get('tol', 24)
    bg = flood_bg(cand)
    if cfg.get('holes'):
        thr, area = cfg['holes'] if isinstance(cfg['holes'], tuple) else (12, 2600)
        bg |= big_holes(dist < thr, bg, area)
    # 가장자리 2px: 배경이 섞인 만큼 투명하게, 색은 배경을 빼서
    near = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    alpha = np.where(bg, 0.0, 1.0)
    edge = near & ~bg
    alpha[edge] = np.clip((dist[edge] - 8) / 110.0, 0.0, 1.0)
    if cfg.get('tol'):            # 짙은 바탕 (초록): 가장자리에 남은 바탕빛을 지운다
        alpha[edge & (dist < cfg['tol'] + 30)] = 0.0
    a3 = np.maximum(alpha, 1e-3)[..., None]
    col = bgc + (rgb.astype(float) - bgc) / a3
    out = np.dstack([np.clip(col, 0, 255), alpha * 255]).astype(np.uint8)
    out[out[..., 3] < 10] = 0
    if cfg.get('hue'):
        out = pink(out)
    CUT.mkdir(exist_ok=True)
    Image.fromarray(out, 'RGBA').save(dst)
    return out


def gaps(profile, n, total):
    """profile(칸마다 찬 점 수) 에서 n 칸으로 나눌 n-1 개의 자를 자리: 예상 자리 가까운 가장 넓은 빈 틈."""
    cuts = []
    empty = profile == 0
    for k in range(1, n):
        want = total * k / n
        lo, hi = int(want - total / n * 0.42), int(want + total / n * 0.42)
        best = None
        i = lo
        while i < hi:
            if empty[i]:
                j = i
                while j < hi and empty[j]:
                    j += 1
                mid = (i + j) // 2
                score = (j - i) - abs(mid - want) * 0.25
                if best is None or score > best[0]:
                    best = (score, mid)
                i = j
            else:
                i += 1
        if best is None:
            seg = profile[lo:hi]
            best = (0, lo + int(np.argmin(seg)))
            print(f'    ! 빈 틈 없음 → 가장 덜 찬 자리 {best[1]} ({int(seg.min())}점)')
        cuts.append(best[1])
    return [0] + cuts + [total]


def label_small(mask):
    """1/4 로 줄인 덩어리 번호 (4방향 + 대각선)."""
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32)
    n = 0
    for y, x in zip(*np.nonzero(mask)):
        if lab[y, x]:
            continue
        n += 1
        lab[y, x] = n
        q = deque([(y, x)])
        while q:
            cy, cx = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n
                        q.append((ny, nx))
    return lab, n


def split(rgba, cols, rows):
    """덩어리마다 가운데가 놓인 칸으로 보낸다 (옆 칸으로 삐져나온 꼬리 · 무기도 제 칸에 남는다)."""
    a = rgba[..., 3] > 40
    h, w = a.shape
    sh, sw = h // 4, w // 4
    small = a[:sh * 4, :sw * 4].reshape(sh, 4, sw, 4).any(axis=(1, 3))
    lab, n = label_small(small)
    ys = gaps(a.sum(axis=1), rows, h)
    owner = np.zeros(n + 1, np.int32) - 1
    size = np.bincount(lab.ravel(), minlength=n + 1)
    yy, xx = np.indices(lab.shape)
    cyv = np.bincount(lab.ravel(), weights=yy.ravel(), minlength=n + 1) / np.maximum(size, 1) * 4
    cxv = np.bincount(lab.ravel(), weights=xx.ravel(), minlength=n + 1) / np.maximum(size, 1) * 4
    # 큰 덩어리 (몸) 는 예상 칸, 작은 조각은 가장 가까운 몸의 칸
    big = [i for i in range(1, n + 1) if size[i] * 16 > 20000]
    for i in big:
        r = int(np.searchsorted(ys, cyv[i], side='right') - 1)
        c = min(cols - 1, int(cxv[i] * cols / w))
        owner[i] = min(rows - 1, max(0, r)) * cols + c
    for i in range(1, n + 1):
        if owner[i] < 0 and big:
            if size[i] * 16 < 60:
                continue
            j = min(big, key=lambda b: (cxv[b] - cxv[i]) ** 2 + (cyv[b] - cyv[i]) ** 2)
            owner[i] = owner[j]
    own = owner[lab]
    own_full = np.repeat(np.repeat(own, 4, axis=0), 4, axis=1)
    cells = []
    for k in range(cols * rows):
        m = (own_full == k)
        yy2, xx2 = np.nonzero(m)
        if len(yy2) == 0:
            cells.append(None)
            continue
        y0, y1, x0, x1 = yy2.min(), yy2.max() + 1, xx2.min(), xx2.max() + 1
        sub = rgba[y0:y1, x0:x1].copy()
        sub[~m[y0:y1, x0:x1]] = 0
        a2 = sub[..., 3] > 40
        yy3, xx3 = np.nonzero(a2)
        cells.append(sub[yy3.min():yy3.max() + 1, xx3.min():xx3.max() + 1])
    return cells


def wave(cell, amp=0.05, turns=1.5):
    """칸을 가로로 물결치게 휜다 (세로로 밀기) — 뱀이 기어가는 두 번째 칸. 머리 쪽 (왼쪽) 은 덜 움직인다."""
    h, w = cell.shape[:2]
    a = int(round(h * amp)) + 1
    out = np.zeros((h + a * 2, w, 4), np.uint8)
    for x in range(w):
        k = min(1.0, x / (w * 0.3))
        dy = int(round(np.sin(x / w * turns * 2 * np.pi) * h * amp * k))
        out[a + dy:a + dy + h, x] = cell[:, x]
    ys = np.nonzero((out[..., 3] > 40).any(axis=1))[0]
    return out[ys.min():ys.max() + 1]


def build(kind):
    cfg = BOSSES[kind]
    print(kind)
    sprites = {}
    for name, cols, rows, names, flips in cfg['sheets']:
        cells = split(cutout(name, cfg), cols, rows)
        for nm, cell in zip(names, cells):
            if cell is None:
                print(f'    ! 빈 칸 {nm}')
                continue
            if flips == A or nm in flips:
                cell = cell[:, ::-1]
            sprites[nm] = cell
    for nm, src_nm in cfg.get('wave', {}).items():
        sprites[nm] = wave(sprites[src_nm])
    idle = sprites[cfg.get('idle', 'idle')]
    scale = cfg['idle_h'] / idle.shape[0]
    order, small = [], {}
    for nm, cell in sprites.items():
        im = Image.fromarray(np.ascontiguousarray(cell), 'RGBA')
        size = (max(1, round(im.width * scale)), max(1, round(im.height * scale)))
        im = im.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')
        arr = np.asarray(im)
        w = arr[..., 3].astype(float).sum(axis=0)
        cx = float((w * np.arange(len(w))).sum() / max(w.sum(), 1))
        small[nm] = (im, cx)
        order.append(nm)
    left = max(cx for _, cx in small.values())
    right = max(im.width - cx for im, cx in small.values())
    top = max(im.height for im, _ in small.values())
    fw = int(np.ceil(left + right)) + PAD * 2
    fh = top + PAD * 2
    cxo = int(round(left)) + PAD
    foot = fh - PAD
    cols = min(COLS, len(order))
    rows = (len(order) + cols - 1) // cols
    sheet = Image.new('RGBA', (fw * cols, fh * rows), (0, 0, 0, 0))
    for i, nm in enumerate(order):
        im, cx = small[nm]
        x = (i % cols) * fw + cxo - int(round(cx))
        y = (i // cols) * fh + foot - im.height
        sheet.alpha_composite(im, (x, y))
    OUT.mkdir(parents=True, exist_ok=True)
    q = sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    q.save(OUT / f'{kind}.png', optimize=True)
    idx = {nm: i for i, nm in enumerate(order)}
    meta = {
        'fw': fw, 'fh': fh, 'foot': foot, 'cx': cxo, 'cols': cols, 'faces': 'left',
        'idleH': cfg['idle_h'],
        'cells': {k: [idx[n] for n in v if n in idx] for k, v in cfg['cells'].items()},
        'order': order,
        'moves': cfg['moves'],
    }
    (OUT / f'{kind}.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    kb = (OUT / f'{kind}.png').stat().st_size // 1024
    print(f'    {fw}x{fh} × {len(order)}칸, {kb} KB')
    return sheet, meta


def contact(done):
    """확인판: 보스마다 6칸씩, 회색 바탕에 칸 테두리 · 기준선 · 이름."""
    font = ImageFont.load_default()
    rows = []
    for kind, (sheet, meta) in done.items():
        fw, fh, n = meta['fw'], meta['fh'], len(meta['order'])
        s = 250 / fh
        w, h = int(fw * s), 250
        lines = (n + 5) // 6
        row = Image.new('RGBA', (w * 6, (h + 0) * lines + 16), (96, 104, 120, 255))
        d = ImageDraw.Draw(row)
        d.text((4, 2), f"{kind}  {fw}x{fh} foot {meta['foot']} cx {meta['cx']}", fill=(255, 255, 255), font=font)
        for i, nm in enumerate(meta['order']):
            cell = sheet.crop(((i % meta['cols']) * fw, (i // meta['cols']) * fh, (i % meta['cols'] + 1) * fw, (i // meta['cols'] + 1) * fh))
            cell = cell.resize((w, h), Image.LANCZOS)
            ox, oy = (i % 6) * w, 16 + (i // 6) * h
            row.alpha_composite(cell, (ox, oy))
            d.rectangle((ox, oy, ox + w - 1, oy + h - 1), outline=(60, 66, 80))
            d.line((ox, oy + int(meta['foot'] * s), ox + w, oy + int(meta['foot'] * s)), fill=(255, 80, 80))
            d.line((ox + int(meta['cx'] * s), oy + h - 10, ox + int(meta['cx'] * s), oy + h - 1), fill=(255, 220, 80))
            d.text((ox + 3, oy + 2), f'{i} {nm}', fill=(255, 255, 160), font=font)
        rows.append(row)
    W = max(r.width for r in rows)
    H = sum(r.height for r in rows)
    out = Image.new('RGB', (W, H), (96, 104, 120))
    y = 0
    for r in rows:
        out.paste(r.convert('RGB'), (0, y))
        y += r.height
    if len(done) == len(BOSSES):
        out.save(HERE / 'all.png')
    return rows


if __name__ == '__main__':
    kinds = [a for a in sys.argv[1:] if not a.startswith('-')] or list(BOSSES)
    done = {}
    for k in BOSSES:
        if k in kinds and all((RAW / f'{s[0]}.png').exists() for s in BOSSES[k]['sheets']):
            done[k] = build(k)
    rows = contact(done)
    prev = HERE / 'prev'
    prev.mkdir(exist_ok=True)
    for kind, row in zip(done, rows):
        row.convert('RGB').save(prev / f'row-{kind}.png')
    total = sum((OUT / f'{k}.png').stat().st_size for k in BOSSES if (OUT / f'{k}.png').exists())
    print(f'합계 {total // 1024} KB')
