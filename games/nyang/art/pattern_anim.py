"""
시아집사 무늬 고양이의 애니메이션 칸(걷기 8칸 · 츄르 핥기 8칸) 무늬 맞추기 — art/pattern-build.py 가 부른다.

칸마다 따로 그린 무늬 그림은 얼룩 가장자리가 칸마다 조금씩 달라서, 이어 보면 얼룩이 일렁인다.
그래서 애니메이션 칸은 '기준 칸' 한 장의 얼룩 자리를 나머지 칸으로 옮겨 칠한다:

 1. 기준 칸의 무늬 그림에서 털 픽셀마다 얼룩 종류(흰 · 먹색 · 치즈)를 읽는다.
 2. 흰 고양이 칸끼리 블록 맞추기로 '이 칸의 이 자리가 기준 칸의 어디였나'(움직임)를 어림한다
    (머리 까딱임 · 몸 들썩임 · 꼬리 흔들림 — 외곽선과 윤곽이 단서).
 3. 그 움직임대로 얼룩 종류를 옮겨 와, 흰 고양이 칸의 털을 그 색으로 칠한다
    (game/recolor.ts 와 같은 식: 색 × 원래 밝기 — 음영 · 외곽선 · 눈 · 분홍은 흰 고양이 칸 그대로).
 4. 다리는 칸마다 크게 움직여 옮길 수 없다 → legs.below(세로 비율) 아래쪽은 옮긴 얼룩과 그 칸을 직접 그린 그림의
    얼룩이 같은 곳만 그 얼룩으로, 나머지는 다리 바탕 털(legs.base)로 칠하고, legs.socks 아래(발)는 직접 그린 그림 그대로 쓴다.

결과는 흰 고양이 칸과 윤곽 · 얼굴이 픽셀까지 같고, 얼룩은 몸에 붙어 따라 움직인다.
"""
import numpy as np
from PIL import Image, ImageFilter

FUR_WHITE = np.array([243, 254, 255], np.float32)   # src/game/recolor.ts 와 같다
SMALL = 560                                          # 눈 반짝임 후보 넓이 (640px 칸 기준 — recolor.ts 의 220 은 400px 사본 기준)
WHITE, DARK, ORANGE = 0, 1, 2


def fur_mask(px: np.ndarray) -> np.ndarray:
    """흰 고양이 칸의 털 픽셀 (recolor.ts 의 1 · 2: 밝고 푸른 기운, 눈 속 반짝임은 뺀다)"""
    r, g, b, a = (px[..., i].astype(np.int32) for i in range(4))
    fur = (a > 200) & (np.minimum(np.minimum(r, g), b) > 185) & (r - b < 14)
    h, w = fur.shape
    dark = (a > 128) & (np.maximum(np.maximum(r, g), b) < 150)
    seen = np.zeros_like(fur)
    out = fur.copy()
    for sy, sx in zip(*np.nonzero(fur)):
        if seen[sy, sx]:
            continue
        comp = [(sy, sx)]
        seen[sy, sx] = True
        i = 0
        while i < len(comp) and len(comp) < SMALL:
            y, x = comp[i]
            i += 1
            for yy, xx in ((y, x - 1), (y, x + 1), (y - 1, x), (y + 1, x)):
                if 0 <= yy < h and 0 <= xx < w and fur[yy, xx] and not seen[yy, xx]:
                    seen[yy, xx] = True
                    comp.append((yy, xx))
        if len(comp) >= SMALL:
            # 큰 덩어리: 나머지도 본 것으로 (넓이만 알면 된다)
            stack = comp[i:]
            while stack:
                y, x = stack.pop()
                for yy, xx in ((y, x - 1), (y, x + 1), (y - 1, x), (y + 1, x)):
                    if 0 <= yy < h and 0 <= xx < w and fur[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        stack.append((yy, xx))
            continue
        ys = np.array([c[0] for c in comp])
        xs = np.array([c[1] for c in comp])
        y0, y1, x0, x1 = max(0, ys.min() - 3), min(h, ys.max() + 4), max(0, xs.min() - 3), min(w, xs.max() + 4)
        blob = np.zeros((y1 - y0, x1 - x0), bool)
        blob[ys - y0, xs - x0] = True
        ring = np.array(Image.fromarray(blob).filter(ImageFilter.MaxFilter(7))) & ~blob
        if ring.sum() and (dark[y0:y1, x0:x1] & ring).sum() / ring.sum() >= 0.7:
            out[ys, xs] = False
    return out


def blur(a: np.ndarray, radius: float) -> np.ndarray:
    """가우스 흐림 (PIL 은 실수 그림을 흐리지 못해 직접 — 가로 · 세로 따로)"""
    n = max(1, int(radius * 3 + 0.5))
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / radius) ** 2).astype(np.float32)
    k /= k.sum()
    a = np.pad(a.astype(np.float32), n, mode='edge')
    a = np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 0, a)
    return np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), 1, a).astype(np.float32)


def labels_of(pattern: np.ndarray, fur: np.ndarray):
    """무늬 그림(흰 고양이 칸에 맞춘 RGBA)의 털 픽셀 → 얼룩 종류. 털 밖은 가까운 털의 종류로 채운 '부드러운' 층 (종류, h, w)"""
    rgb = pattern[..., :3].astype(np.float32)
    lum = rgb.mean(-1)
    lab = np.zeros(fur.shape, np.int8)
    lab[(rgb[..., 0] - rgb[..., 2] > 70) & (lum >= 150)] = ORANGE
    lab[lum < 150] = DARK
    soft = []
    for c in (WHITE, DARK, ORANGE):
        m = ((lab == c) & fur).astype(np.float32)
        near = blur(m, 2.5)
        far = blur(m, 14)
        soft.append(near + far * 0.02)      # 털 가까이는 그 자리 종류, 털 밖(외곽선 · 바깥)은 둘레 털의 종류
    return np.stack(soft)


def gray(px: np.ndarray) -> np.ndarray:
    """움직임 어림용 그림: 반 크기, 투명한 곳은 중간 회색 (윤곽 · 외곽선이 단서)"""
    a = px[..., 3:4].astype(np.float32) / 255
    g = (px[..., :3].astype(np.float32).mean(-1, keepdims=True) * a + 128 * (1 - a))[..., 0]
    return np.array(Image.fromarray(g, 'F').resize((px.shape[1] // 2, px.shape[0] // 2), Image.BILINEAR), np.float32)


def flow(cur: np.ndarray, ref: np.ndarray, step: int = 8, win: int = 14, search: int = 16):
    """cur 칸의 자리 → ref 칸의 자리 (dy, dx 를 px 로, 원래 크기). 반 크기에서 블록 맞추기 → 믿을 만한 블록만 가중해 고르게"""
    gc, gr = gray(cur), gray(ref)
    h, w = gc.shape
    pad = win + search
    rp = np.pad(gr, pad, constant_values=128)
    cp = np.pad(gc, pad, constant_values=128)
    ys = np.arange(step // 2, h, step)
    xs = np.arange(step // 2, w, step)
    fy = np.zeros((len(ys), len(xs)), np.float32)
    fx = np.zeros_like(fy)
    conf = np.zeros_like(fy)
    views = np.lib.stride_tricks.sliding_window_view(rp, (2 * win + 1, 2 * win + 1))
    shifts = np.arange(-search, search + 1)
    penalty = 0.15 * (shifts[:, None] ** 2 + shifts[None, :] ** 2)      # 같은 값이면 덜 움직인 쪽
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            block = cp[y + pad - win:y + pad + win + 1, x + pad - win:x + pad + win + 1]
            tex = block.std()
            if tex < 6:
                continue
            cand = views[y + pad - win - search:y + pad - win + search + 1, x + pad - win - search:x + pad - win + search + 1]
            ssd = ((cand - block) ** 2).mean((-1, -2)) + penalty
            k = int(ssd.argmin())
            by, bx = divmod(k, len(shifts))
            best = ssd[by, bx]
            fy[j, i], fx[j, i] = shifts[by], shifts[bx]
            conf[j, i] = tex / (30 + best)
    # 믿을 만한 블록을 가중해 고르게 (가중 평균 흐림)
    def smooth(f):
        k = np.maximum(blur(conf, 1.6), 1e-6)
        return blur(f * conf, 1.6) / k
    fy, fx = smooth(fy), smooth(fx)
    H, W = cur.shape[:2]
    up = lambda f: np.array(Image.fromarray(f * 2, 'F').resize((W, H), Image.BICUBIC), np.float32)
    return up(fy), up(fx)


def paint(white: np.ndarray, fur: np.ndarray, lab: np.ndarray, tints: dict) -> np.ndarray:
    """흰 고양이 칸의 털을 얼룩 종류의 색으로 (recolor.ts 의 3 · 4)"""
    px = white.astype(np.float32)
    out = px.copy()
    tint = np.zeros(fur.shape + (3,), np.float32)
    for c, rgb in tints.items():
        tint[lab == c] = rgb
    # 얼룩 경계가 계단지지 않게 색을 아주 조금 흐린다 (털 안에서만)
    m = fur.astype(np.float32)
    k = np.maximum(blur(m, 0.9), 1e-6)
    soft = np.stack([blur(tint[..., i] * m, 0.9) / k for i in range(3)], -1)
    tint = np.where(fur[..., None], soft, tint)
    out[..., :3] = np.where(fur[..., None], tint * np.minimum(1, px[..., :3] / FUR_WHITE), px[..., :3])
    # 털 옆 2px 안의 번진 픽셀: 밝기로 털이 섞인 정도만큼만
    near = np.array(Image.fromarray(fur).filter(ImageFilter.MaxFilter(5))) & ~fur & (white[..., 3] > 0)
    l = px[..., :3].mean(-1)
    f = np.clip((l - 55) / 190, 0, 1)
    edge = near & (f > 0) & ~(px[..., 0] - px[..., 2] > 62 * (1 - f) + 25)
    out[..., :3] = np.where(edge[..., None], px[..., :3] + f[..., None] * (tint - FUR_WHITE), out[..., :3])
    return np.clip(out, 0, 255).astype(np.uint8)


def tints_of(hexes: dict) -> dict:
    """얼룩 종류의 색: 무늬 정의의 색(assets.json 의 colors) — 흰 털은 흰 고양이 칸 그대로"""
    def rgb(h):
        return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
    return {WHITE: FUR_WHITE, DARK: rgb(hexes['dark']), ORANGE: rgb(hexes.get('orange', '#FFBA66'))}


def harmonize(whites: list, patterns: list, ref: int, hexes: dict, legs=None):
    """
    whites: 흰 고양이 칸 (RGBA uint8) 목록, patterns: 같은 순서의 무늬 그림(흰 칸에 맞춘 RGBA) 또는 None, ref: 기준 칸 번호,
    legs: None 이면 모두 옮겨 칠한다. { 'below': 세로 비율, 'base': 'dark' | 'white', 'socks': 세로 비율(없어도 된다) } 이면
          below 아래(다리)는 '옮긴 얼룩과 그 칸 자기 그림의 얼룩이 같은 곳만' 그 얼룩, 다른 곳은 base(다리 바탕 털),
          socks 아래(발)는 자기 그림의 얼룩 그대로 (턱시도의 흰 양말). 자기 그림이 없는 칸은 below 아래가 모두 base.
    → (칠한 칸 목록, 칸마다 '옮긴 얼룩이 자기 그림과 같은 비율' 또는 None)
    """
    furs = [fur_mask(w) for w in whites]
    soft_ref = labels_of(patterns[ref], furs[ref])
    tints = tints_of(hexes)
    H, W = furs[0].shape
    yy, xx = np.mgrid[0:H, 0:W]
    out, agree = [], []
    for i, white in enumerate(whites):
        if i == ref:
            lab = soft_ref.argmax(0)
        else:
            fy, fx = flow(white, whites[ref])
            sy = np.clip(np.rint(yy + fy).astype(int), 0, H - 1)
            sx = np.clip(np.rint(xx + fx).astype(int), 0, W - 1)
            lab = soft_ref[:, sy, sx].argmax(0)
        own = labels_of(patterns[i], furs[i]).argmax(0) if patterns[i] is not None else None
        agree.append(float((lab == own)[furs[i]].mean()) if own is not None else None)
        if legs is not None:
            base = DARK if legs['base'] == 'dark' else WHITE
            cut = int(H * legs['below'])
            sock = int(H * legs['socks']) if legs.get('socks') else H
            if own is None:
                lab[cut:] = base
            else:
                lab[cut:sock] = np.where(lab[cut:sock] == own[cut:sock], lab[cut:sock], base)
                lab[sock:] = own[sock:]
        out.append(paint(white, furs[i], lab, tints))
    return out, agree
