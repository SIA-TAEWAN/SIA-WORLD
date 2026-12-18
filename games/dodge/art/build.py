"""
시아피구 SpriteCook 그림 → 게임에 넣는 파일 (2026-12-17).

  python games/dodge/art/build.py <원본 PNG 폴더>

원본(raw PNG)은 git 에 넣지 않는다 — asset id 는 games/dodge/spritecook-assets.json 에 있고, SpriteCook 에서 다시 받을 수 있다.
원본 폴더의 파일 이름: card · gym · arena · ball · cap-<id> (8) · icons · trophy · cutin · fx1 · fx2 · fx3 (.png)

만드는 것:
  shared/images/card-dodge.png       로비 카드 640×400 (16:10 가운데 자르기)
  src/art/bg-gym.webp · bg-arena.webp 배경 1280×714 (위 HORIZON 까지 벽 · 관중석, 그 아래 바닥)
  src/art/ball.webp                  피구공 128×128 (원 밖은 투명)
  src/art/cap-<id>.webp              요괴 주장 동작 시트 4칸 (달리기 1 · 달리기 2 · 던지기 · 맞음), 왼쪽을 봄
  src/art/ic-<run|jump|throw|pass|catch>.webp  조작 버튼 아이콘 96×96
  src/art/trophy.webp · mvp.webp     결과 트로피 · MVP 별
  src/art/cutin.webp                 컷인 집중선 (검정 바탕 흰 선 — 화면에서 'screen' 으로 얹는다)
  src/art/shotfx.webp                필살슛 꼬리 27종 (9×3 칸, 칸 160px, 오른쪽으로 날아감)

2026-12-18 더한 것 (원본 이름: pair1~pair11 · yfx1~yfx7 · duck). 원본이 없는 단계는 건너뛴다 — 새 그림만 받아 두고 돌려도 된다.
  src/art/cap-<id>.webp              주장이 아닌 요괴 22명의 동작 시트 (pair<n>.png = 두 명 × 4칸, 같은 칸 규격)
  src/art/shotfx2.webp               요괴 필살슛별 꼬리 60칸 (9×7 칸, YOKAI 순서 × 걸음슛 · 점프슛 — scene.ts SHOT_FX2_OF 와 같은 순서)
  src/art/ic-duck.webp               숙이기 버튼 아이콘 96×96

2026-12-18 (2차) 더한 것 (원본 이름: act-pair<n> · act-<id> · hitfx):
  src/art/act-<id>.webp              요괴 30명의 서기 · 받기 · 점프 · 숙이기 4칸 (칸 288×300, 발끝 y 288 — assets.ts ACT). 크기는 이미 있는 cap-<id>.webp 의 달리기 칸에 맞춘다
  src/art/hitfx.webp                 맞음 별 · 탈락 먼지 · 받기 반짝 (4칸 × 3줄, 칸 192)

2026-12-18 (3차) 더한 것 (원본 이름: spfx1 · spfx2 · walk1~walk8):
  src/art/spfx.webp                  필살슛이 맞았을 때의 효과 5종 (4칸 × 5줄, 칸 192 — 줄 = 폭발 · 땅울림 · 기절 · 얼음 · 물보라, assets.ts SP_FX)
  src/art/walk-<id>.webp             요괴 30명의 걷기 4칸 (칸 288×240, 발끝 y 228, 왼쪽을 봄 — assets.ts WALK). 크기는 act-<id>.webp 의 서기 칸에 맞춘다
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'src' / 'art'
WORLD = HERE.parents[2]
RAW = Path(sys.argv[1])

# 주장 시트 칸 (scene.ts CAP 과 같아야 한다)
CELL_W, CELL_H, FEET, UNIT = 288, 240, 228, 190
CAPS = {'imp': 'e-imp', 'wisp': 'e-wisp', 'water': 'e-water', 'fox': 'e-fox', 'skeleton': 'e-skeleton', 'guard': 'e-guard', 'gumiho': 'b-gumiho', 'yeomra': 'b-yeomra'}
FX_CELL = 160


def raw(name):
    return Image.open(RAW / f'{name}.png').convert('RGBA')


def clean(im, cut=24):
    """거의 투명한 찌꺼기를 지운다"""
    a = im.getchannel('A').point(lambda v: 0 if v < cut else v)
    im.putalpha(a)
    return im


def runs(mask, gap):
    """참인 구간들 (gap 보다 짧은 빈틈은 잇는다)"""
    out, start, last = [], None, None
    for i, v in enumerate(mask):
        if not v:
            continue
        if start is None:
            start = i
        elif i - last > gap:
            out.append((start, last + 1))
            start = i
        last = i
    if start is not None:
        out.append((start, last + 1))
    return out


def cols(im):
    a = im.getchannel('A')
    w, h = a.size
    px = a.load()
    return [any(px[x, y] > 40 for y in range(h)) for x in range(w)]


def rows(im):
    a = im.getchannel('A')
    w, h = a.size
    px = a.load()
    return [any(px[x, y] > 40 for x in range(w)) for y in range(h)]


def split(im, n, gap=6):
    """가로로 늘어선 n 개를 나눈다 (작은 조각은 가까운 쪽에 붙인다)"""
    seg = runs(cols(im), gap)
    while len(seg) > n:
        # 가장 좁은 빈틈을 잇는다
        i = min(range(len(seg) - 1), key=lambda k: seg[k + 1][0] - seg[k][1])
        seg[i:i + 2] = [(seg[i][0], seg[i + 1][1])]
    if len(seg) < n:
        # 서로 닿아 있다 → 같은 간격 자리 근처에서 가장 덜 찬 세로줄로 자른다
        a = im.getchannel('A')
        px = a.load()
        cnt = [sum(1 for y in range(a.height) if px[x, y] > 40) for x in range(a.width)]
        x0, x1 = seg[0][0], seg[-1][1]
        step = (x1 - x0) / n
        cuts = [x0]
        for i in range(1, n):
            lo, hi = round(x0 + step * (i - 0.22)), round(x0 + step * (i + 0.22))
            cuts.append(min(range(lo, hi), key=lambda x: cnt[x]))
        cuts.append(x1)
        seg = list(zip(cuts[:-1], cuts[1:]))
    out = []
    for x0, x1 in seg:
        c = im.crop((x0, 0, x1, im.height))
        out.append(c.crop(c.getbbox()))
    return out


def save(im, name, q=86):
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(OUT / name, 'WEBP', quality=q, method=6)
    print(name, im.size, (OUT / name).stat().st_size)


def card():
    im = raw('card').convert('RGB')
    w = round(im.height * 1.6)
    x = (im.width - w) // 2
    im = im.crop((x, 0, x + w, im.height)).resize((640, 400), Image.LANCZOS)
    im = im.quantize(colors=255, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG)
    p = WORLD / 'shared' / 'images' / 'card-dodge.png'
    im.save(p, optimize=True)
    print('card-dodge.png', p.stat().st_size)


def bgs():
    for n in ('gym', 'arena'):
        im = raw(n).convert('RGB').resize((1280, 714), Image.LANCZOS)
        save(im, f'bg-{n}.webp', 80)


def ball():
    im = raw('ball')
    s = min(im.size)
    im = im.crop((0, 0, s, s))
    big = Image.new('L', (s * 2, s * 2), 0)
    ImageDraw.Draw(big).ellipse((6, 6, s * 2 - 7, s * 2 - 7), fill=255)
    im.putalpha(big.resize((s, s), Image.LANCZOS))
    save(im.resize((128, 128), Image.LANCZOS), 'ball.webp', 90)


def caps():
    for cid, art in CAPS.items():
        im = clean(raw(f'cap-{cid}'))
        band = runs(rows(im), 12)
        band = band[0]
        im = im.crop((0, band[0], im.width, band[1]))
        poses = [p.transpose(Image.FLIP_LEFT_RIGHT) for p in split(im, 4)]  # 원본은 오른쪽을 봄 → 요괴 그림처럼 왼쪽
        # 원래 한 장 그림이 화면에 그려지는 키 (scene.ts: 보이는 키를 H 로, 폭은 1.2H 까지)
        o = Image.open(WORLD / 'games' / 'twelve' / 'public' / 'art' / f'{art}.png').convert('RGBA')
        bx = o.getbbox()
        ow, oh = bx[2] - bx[0], bx[3] - bx[1]
        hd = min(1 / oh, 1.2 / ow) * oh
        run_h = (poses[0].height + poses[1].height) / 2
        k = hd * UNIT * 0.98 / run_h
        k = min(k, (CELL_W - 6) / max(p.width for p in poses), (FEET - 4) / max(p.height for p in poses))
        sheet = Image.new('RGBA', (CELL_W * 4, CELL_H), (0, 0, 0, 0))
        for i, p in enumerate(poses):
            p = p.resize((max(1, round(p.width * k)), max(1, round(p.height * k))), Image.LANCZOS)
            sheet.alpha_composite(p, (i * CELL_W + (CELL_W - p.width) // 2, FEET - p.height))
        save(sheet, f'cap-{cid}.webp')


def fit(im, size, pad=2):
    im = im.crop(im.getbbox())
    k = min((size - pad * 2) / im.width, (size - pad * 2) / im.height)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    o = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    o.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return o


def icons():
    for name, p in zip(('run', 'jump', 'throw', 'pass', 'catch'), split(clean(raw('icons')), 5, gap=14)):
        save(fit(p, 96), f'ic-{name}.webp', 90)
    t, m = split(clean(raw('trophy')), 2, gap=30)
    save(fit(t, 192), 'trophy.webp', 90)
    save(fit(m, 96), 'mvp.webp', 90)


def cutin():
    im = raw('cutin').convert('L').resize((1024, 572), Image.LANCZOS)
    save(im.convert('RGB'), 'cutin.webp', 70)


# 옛 꼬리 시트에서 손본 칸: 칸 번호 → (불투명도 배수, 색 배수)
FX_FIX = {20: (1.7, 0.78)}


def punch(cell, boost=1.0, dark=1.0):
    """옅은 꼬리를 진하게: 불투명도 × boost, 색 × dark"""
    if dark != 1.0:
        r, g, b, a = cell.split()
        cell = Image.merge('RGBA', (*[ch.point(lambda v: round(v * dark)) for ch in (r, g, b)], a))
    if boost != 1.0:
        cell.putalpha(cell.getchannel('A').point(lambda v: min(255, round(v * boost))))
    return cell


def shotfx():
    sheet = Image.new('RGBA', (FX_CELL * 9, FX_CELL * 3), (0, 0, 0, 0))
    for s in range(3):
        im = clean(raw(f'fx{s + 1}'))
        cw, ch = im.width / 3, im.height / 3
        for r in range(3):
            for c in range(3):
                cell = im.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
                i = s * 9 + r * 3 + c
                # 판에서 거의 안 보이던 칸 (2026-12-18 캡처 확인): 추적슛의 옅은 발자국 → 칸에 꽉 채우고 진하게
                cell = fx_cell(punch(cell, *FX_FIX[i])) if i in FX_FIX else cell.resize((FX_CELL, FX_CELL), Image.LANCZOS)
                sheet.alpha_composite(cell, ((i % 9) * FX_CELL, (i // 9) * FX_CELL))
    save(sheet, 'shotfx.webp', 84)


# ---------------------------------------------------------------- 2026-12-18: 요괴 22명 동작 · 요괴 필살슛 꼬리 · 숙이기 아이콘

# pair<n>.png (두 명 × 4칸, 오른쪽을 봄): (선수 id, 열두길 그림, 쓸 줄 번호). 줄이 더 그려진 장은 좋은 줄을 고른다
PAIRS = {
    1: [('acorn', 'e-acorn', 0), ('mud', 'e-mud', 2)],
    2: [('club', 'e-club', 0), ('wisp2', 'e-wisp-elite', 1)],
    3: [('bomber', 'e-bomber', 1)],  # 불수레는 흰 테두리가 불꽃에 남아 따로 다시 그렸다 (SOLO)
    4: [('catfish', 'e-catfish', 0), ('toad', 'e-toad', 1)],
    5: [('ferryman', 'e-ferryman', 0), ('lynx', 'e-lynx', 1)],
    6: [('fox2', 'e-fox-elite', 0), ('spirit', 'e-spirit', 1)],
    7: [('skeleton2', 'e-skeleton-elite', 0), ('shade', 'e-shade', 1)],
    8: [('sleeper', 'e-sleeper', 0), ('guard2', 'e-guard-elite', 1)],
    9: [('yaksha', 'e-yaksha', 0), ('bamboo', 'e-bamboo', 1)],
    10: [('spirit2', 'e-spirit-elite', 0), ('lynx2', 'e-lynx-elite', 1)],
    11: [('reaper', 'b-reaper', 0), ('tiger2', 'b-jangsanbeom', 1)],
}
# 한 명만 그린 장 (원본 이름 = 선수 id .png, 한 줄 4칸)
SOLO = {'firecart': 'e-firecart'}
# 그림에 같이 그려진 던진 물건 (원본 px 상자) — 지운다
ERASE = {1: [(728, 150, 812, 240)]}
# 흰 스티커 테두리가 둘러진 장
HALO = {3}


def dehalo(im, lim=214, depth=9):
    """바깥(투명)에서 이어진 흰 테두리를 지운다 (안쪽 흰색은 그대로). depth = 테두리 두께 한도 px"""
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    cur = []
    for y in range(h):
        for x in range(w):
            if px[x, y][3] < 40:
                seen[y * w + x] = 1
                cur.append((x, y))
    for _ in range(depth):
        nxt = []
        for x, y in cur:
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                    r, g, b, a = px[nx, ny]
                    if min(r, g, b) > lim and max(r, g, b) - min(r, g, b) < 28:
                        seen[ny * w + nx] = 1
                        px[nx, ny] = (r, g, b, 0)
                        nxt.append((nx, ny))
        cur = nxt
    return im


def split_cc(im, n):
    """가로로 늘어선 n 개를 이어진 덩어리로 나눈다 (자세끼리 가로로 겹쳐도 잘리지 않는다). 큰 덩어리 n 개가 몸, 작은 조각은 가장 가까운 몸에 붙인다.
    몸끼리 붙어 있으면 split() 으로"""
    w, h = im.size
    a = im.getchannel('A').tobytes()
    lab = [0] * (w * h)
    comps = []  # [넓이, x0, y0, x1, y1]
    for i0 in range(w * h):
        if a[i0] <= 40 or lab[i0]:
            continue
        cid = len(comps) + 1
        lab[i0] = cid
        st = [i0]
        box = [0, w, h, 0, 0]
        while st:
            i = st.pop()
            x, y = i % w, i // w
            box[0] += 1
            if x < box[1]: box[1] = x
            if y < box[2]: box[2] = y
            if x > box[3]: box[3] = x
            if y > box[4]: box[4] = y
            for j in (i - 1 if x else -1, i + 1 if x < w - 1 else -1, i - w, i + w):
                if 0 <= j < w * h and a[j] > 40 and not lab[j]:
                    lab[j] = cid
                    st.append(j)
        comps.append(box)
    order = sorted(range(len(comps)), key=lambda k: -comps[k][0])
    if len(order) < n or comps[order[n - 1]][0] < comps[order[0]][0] * 0.25 or (len(order) > n and comps[order[n]][0] > comps[order[0]][0] * 0.25):
        return split(im, n)
    mains = sorted(order[:n], key=lambda k: comps[k][1] + comps[k][3])
    owner = {k: i for i, k in enumerate(mains)}

    def dist(p, q):
        dx = max(q[1] - p[3], p[1] - q[3], 0)
        dy = max(q[2] - p[4], p[2] - q[4], 0)
        return dx * dx + dy * dy
    for k in order[n:]:
        owner[k] = min(range(n), key=lambda i: dist(comps[k], comps[mains[i]]))
    out = []
    px = im.load()
    for i in range(n):
        ks = [k for k, o in owner.items() if o == i]
        x0 = min(comps[k][1] for k in ks); y0 = min(comps[k][2] for k in ks)
        x1 = max(comps[k][3] for k in ks) + 1; y1 = max(comps[k][4] for k in ks) + 1
        o = Image.new('RGBA', (x1 - x0, y1 - y0), (0, 0, 0, 0))
        op = o.load()
        mine = {k + 1 for k in ks}
        for y in range(y0, y1):
            for x in range(x0, x1):
                c = lab[y * w + x]
                if c in mine or (c == 0 and a[y * w + x]):
                    # 옅은 가장자리(40 이하)는 덩어리 번호가 없다 → 그 자리 그대로 둔다 (이웃 몸과는 떨어져 있다)
                    if c or any(lab[j] in mine for j in (y * w + x - 1, y * w + x + 1, (y - 1) * w + x, (y + 1) * w + x) if 0 <= j < w * h):
                        op[x - x0, y - y0] = px[x, y]
        out.append(o)
    return out


# 한 칸만 작게 그려져 나온 것 (2026-12-18 검토: 수문장 대장의 던지기 · 맞음이 서기 · 달리기보다 한 치수 작아 던질 때 몸이 줄어들었다): 선수 id → {칸: 배수}
CAP_CELL_K = {'guard2': {2: 1.12, 3: 1.12}}


def cap_sheet(poses, art, cid):
    """4칸 (오른쪽을 보는 달리기 1 · 달리기 2 · 던지기 · 맞음) → 왼쪽을 보는 시트. 크기는 원래 한 장 그림이 화면에 그려지는 키에 맞춘다"""
    poses = [p.transpose(Image.FLIP_LEFT_RIGHT) for p in poses]
    o = Image.open(WORLD / 'games' / 'twelve' / 'public' / 'art' / f'{art}.png').convert('RGBA')
    bx = o.getbbox()
    ow, oh = bx[2] - bx[0], bx[3] - bx[1]
    hd = min(1 / oh, 1.2 / ow) * oh
    run_h = (poses[0].height + poses[1].height) / 2
    k = hd * UNIT * 0.98 / run_h
    k = min(k, (CELL_W - 6) / max(p.width for p in poses), (FEET - 4) / max(p.height for p in poses))
    sheet = Image.new('RGBA', (CELL_W * 4, CELL_H), (0, 0, 0, 0))
    for i, p in enumerate(poses):
        ki = k * CAP_CELL_K.get(cid, {}).get(i, 1)
        p = p.resize((max(1, round(p.width * ki)), max(1, round(p.height * ki))), Image.LANCZOS)
        sheet.alpha_composite(p, (i * CELL_W + (CELL_W - p.width) // 2, FEET - p.height))
    save(sheet, f'cap-{cid}.webp')


def caps2():
    for cid, art in SOLO.items():
        if not (RAW / f'{cid}.png').exists():
            continue
        im = clean(raw(cid))
        # 발밑에 그어진 바닥 선 (가로로 거의 끝까지 이어진 줄)을 지운다
        px = im.load()
        for y in range(im.height):
            if sum(1 for x in range(im.width) if px[x, y][3] > 40) > im.width * 0.9:
                for x in range(im.width):
                    px[x, y] = (0, 0, 0, 0)
        y0, y1 = max(runs(rows(im), 10), key=lambda b: b[1] - b[0])
        cap_sheet(split_cc(im.crop((0, y0, im.width, y1)), 4), art, cid)
    for n, who in PAIRS.items():
        if not (RAW / f'pair{n}.png').exists():
            continue
        im = clean(raw(f'pair{n}'))
        for box in ERASE.get(n, []):
            im.paste((0, 0, 0, 0), box)
        if n in HALO:
            im = clean(dehalo(im))
        bands = [b for b in runs(rows(im), 10) if b[1] - b[0] > 60]
        for cid, art, row in who:
            y0, y1 = bands[row]
            cap_sheet(split_cc(im.crop((0, y0, im.width, y1)), 4), art, cid)


# 요괴 필살슛 꼬리: YOKAI 순서 × (걸음슛, 점프슛) → (yfx 장, 칸 1~9). None = 이름이 십이지 것과 같아 그 꼬리를 쓴다 (빈칸)
YFX = [
    (1, 1), (7, 9),  # imp 방망이슛 · 뚝딱슛
    (1, 3), (1, 4),  # acorn 데굴슛 · 꿀밤슛
    (1, 5), (1, 6),  # mud 철퍽슛 · 진흙탕슛
    (1, 7), (1, 8),  # club 뚝딱 방망이슛 · 금 나와라슛
    (1, 9), (2, 1),  # wisp 도깨비불슛 · 푸른 불꽃슛
    (2, 2), (2, 3),  # wisp2 불꽃 회오리슛 · 불덩이슛
    (2, 4), (2, 5),  # firecart 불바퀴슛 · 불수레 돌진슛
    (2, 6), (2, 7),  # bomber 펑펑슛 · 대폭발슛
    (2, 8), (2, 9),  # water 물결슛 · 소용돌이슛
    (3, 1), (3, 2),  # catfish 수염 채찍슛 · 흙탕물슛
    (3, 3), (3, 4),  # toad 개굴 점프슛 · 혀 낚시슛
    (3, 5), (3, 6),  # ferryman 노 젓기슛 · 물안개슛
    (3, 7), (7, 8),  # fox 여우불슛 · 홀림슛
    (3, 9), (4, 1),  # lynx 할퀴기슛 · 덮치기슛
    (4, 2), (4, 3),  # fox2 여우 분신슛 · 여우 구슬슛
    (4, 4), (4, 5),  # spirit 나뭇잎슛 · 바람슛
    (4, 6), (4, 7),  # skeleton 뼈다귀슛 · 뼈 부수기슛
    (4, 8), (4, 9),  # skeleton2 해골 대포슛 · 저승 낙하슛
    (5, 1), (5, 2),  # shade 그림자슛 · 어둠 꼬임슛
    (5, 3), (5, 4),  # sleeper 하품슛 · 졸음슛
    (5, 5), (5, 6),  # guard 창 찌르기슛 · 성벽슛
    (7, 7), (5, 8),  # guard2 문지기슛 · 철벽슛
    (5, 9), (6, 1),  # yaksha 야차 연타슛 · 야차 회오리슛
    (6, 2), (6, 3),  # bamboo 죽창슛 · 대숲슛
    (6, 4), (6, 5),  # spirit2 꽃보라슛 · 나무뿌리슛
    None, (6, 6),    # lynx2 번개 발톱슛(고양이 것) · 맹수 덮치기슛
    (6, 7), (6, 8),  # gumiho 아홉 꼬리 분신슛 · 여우 구슬 폭발슛
    (6, 9), (7, 1),  # yeomra 저승 심판슛 · 지옥불 폭발슛
    (7, 2), (7, 3),  # reaper 명부슛 · 저승길슛
    (7, 4), (7, 5),  # tiger2 흰 털 회오리슛 · 산울림슛
]
# 옅게 나온 꼬리 (원본 장, 칸): (불투명도 배수, 색 배수)
YFX_BOOST = {(3, 1): (2.6, 0.7), (3, 6): (1.25, 1), (7, 4): (1.35, 1), (7, 5): (1.3, 1), (4, 5): (1.2, 1)}


def fx_cell(cell, boost=1.0, dark=1.0):
    """꼬리 한 칸을 160 칸에 맞춘다: 머리(오른쪽 끝)를 칸 오른쪽 · 세로 가운데에 — 화면에서 공이 머리에 얹힌다"""
    cell = punch(cell.crop(cell.getbbox()), boost, dark)
    lim = FX_CELL - 8
    k = min(lim / cell.width, lim / cell.height)
    cell = cell.resize((max(1, round(cell.width * k)), max(1, round(cell.height * k))), Image.LANCZOS)
    # 머리 높이 = 오른쪽 1/4 의 무게 중심
    a = cell.getchannel('A')
    px = a.load()
    x0 = round(cell.width * 0.75)
    sw = sy = 0
    for y in range(cell.height):
        v = sum(px[x, y] for x in range(x0, cell.width))
        sw += v
        sy += v * y
    hy = sy / sw if sw else cell.height / 2
    top = round(FX_CELL / 2 - hy)
    top = max(2, min(FX_CELL - 2 - cell.height, top))
    o = Image.new('RGBA', (FX_CELL, FX_CELL), (0, 0, 0, 0))
    o.alpha_composite(cell, (FX_CELL - 4 - cell.width, top))
    return o


def shotfx2():
    if not all((RAW / f'yfx{s}.png').exists() for s in range(1, 8)):
        return
    src = {s: clean(raw(f'yfx{s}')) for s in range(1, 8)}
    rows_n = (len(YFX) + 8) // 9
    sheet = Image.new('RGBA', (FX_CELL * 9, FX_CELL * rows_n), (0, 0, 0, 0))
    for i, pick in enumerate(YFX):
        if not pick:
            continue
        s, n = pick
        im = src[s]
        cw, ch = im.width / 3, im.height / 3
        c, r = (n - 1) % 3, (n - 1) // 3
        cell = im.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
        sheet.alpha_composite(fx_cell(cell, *YFX_BOOST.get(pick, (1.0, 1.0))), ((i % 9) * FX_CELL, (i // 9) * FX_CELL))
    save(sheet, 'shotfx2.webp', 84)


def duck():
    if not (RAW / 'duck.png').exists():
        return
    # 두 가지 안이 나란히: 오른쪽(아래 화살표 + 눌린 용수철 — 점프 아이콘과 짝)을 쓴다
    save(fit(split(clean(raw('duck')), 2, gap=30)[1], 96), 'ic-duck.webp', 90)


# ---------------------------------------------------------------- 2026-12-18 (2차): 요괴 서기 · 받기 · 점프 · 숙이기 · 맞음 효과

# 칸 (assets.ts ACT 과 같아야 한다): 점프 칸이 키보다 커서 달리기 시트(CELL_H 240)보다 높다
ACT_W, ACT_H, ACT_FEET = 288, 300, 288
# act-<원본>.png (오른쪽을 봄, 한 줄 4칸 = 서기 · 받기 · 점프 · 숙이기): (선수 id, 쓸 줄, 칸 순서). 같은 요괴가 두 줄 그려진 장은 동작이 맞는 줄을 고른다
ACTS = {
    'pair1': [('acorn', 0), ('mud', 1)],
    'pair2': [('club', 0), ('wisp2', 2)],
    'pair4': [('catfish', 0), ('toad', 2)],
    'pair5': [('ferryman', 0), ('lynx', 1)],
    'pair6': [('fox2', 0), ('spirit', 1)],
    'pair7': [('skeleton2', 0), ('shade', 1)],
    'pair8': [('sleeper', 0), ('guard2', 1)],
    'pair9': [('yaksha', 0), ('bamboo', 2)],
    'pair10': [('spirit2', 0), ('lynx2', 1)],
    'pair11': [('reaper', 0), ('tiger2', 1, (1, 2, 0, 3))],  # 장산범: 네 발로 선 칸을 서기로, 일어선 칸을 점프로
    'imp': [('imp', 0)], 'bomber': [('bomber', 0)], 'firecart': [('firecart', 0)], 'wisp': [('wisp', 0)], 'water': [('water', 0)],
    'fox': [('fox', 0)], 'skeleton': [('skeleton', 0)], 'guard': [('guard', 0)], 'gumiho': [('gumiho', 0)], 'yeomra': [('yeomra', 0)],
}
# 두 줄이 붙어 그려진 장: 줄 나누는 y 를 직접 적는다 (원본 px)
ACT_BANDS = {'pair2': [(30, 338), (406, 0), (0, 978)]}  # 0 = 그 사이(600~760)에서 가장 빈 가로줄
# 크기 손보기 (캡처로 확인): 선수 id → 배수
ACT_K = {'fox2': 1.12}


def acts():
    for src, who in ACTS.items():
        if not (RAW / f'act-{src}.png').exists():
            continue
        im = clean(raw(f'act-{src}'))
        # 발밑에 그어진 바닥 선 (가로로 거의 끝까지 이어진 줄)을 지운다
        px = im.load()
        for y in range(im.height):
            if sum(1 for x in range(im.width) if px[x, y][3] > 40) > im.width * 0.9:
                for x in range(im.width):
                    px[x, y] = (0, 0, 0, 0)
        bands = [b for b in runs(rows(im), 10) if b[1] - b[0] > 60]
        if src in ACT_BANDS:
            a = im.getchannel('A')
            cut = min(range(600, 760), key=lambda y: sum(1 for x in range(im.width) if a.getpixel((x, y)) > 40))
            bands = [(y0 or cut, y1 or cut) for y0, y1 in ACT_BANDS[src]]
        for cid, row, *order in who:
            y0, y1 = bands[row]
            poses = split_cc(im.crop((0, y0, im.width, y1)), 4)
            poses = [poses[i].transpose(Image.FLIP_LEFT_RIGHT) for i in (order[0] if order else (0, 1, 2, 3))]
            # 이미 있는 달리기 칸과 같은 크기로: 서기 키 = 달리기 칸의 키
            cap = Image.open(OUT / f'cap-{cid}.webp').convert('RGBA')
            run_h = sum(cap.crop((i * CELL_W, 0, (i + 1) * CELL_W, CELL_H)).getbbox()[3] - cap.crop((i * CELL_W, 0, (i + 1) * CELL_W, CELL_H)).getbbox()[1] for i in (0, 1)) / 2
            k = run_h / poses[0].height * ACT_K.get(cid, 1)
            k = min(k, (ACT_W - 6) / max(p.width for p in poses), (ACT_FEET - 4) / max(p.height for p in poses))
            sheet = Image.new('RGBA', (ACT_W * 4, ACT_H), (0, 0, 0, 0))
            for i, p in enumerate(poses):
                p = p.resize((max(1, round(p.width * k)), max(1, round(p.height * k))), Image.LANCZOS)
                sheet.alpha_composite(p, (i * ACT_W + (ACT_W - p.width) // 2, ACT_FEET - p.height))
            save(sheet, f'act-{cid}.webp')


HIT_CELL = 192


def hitfx():
    """맞음 별 · 탈락 먼지 · 받기 반짝: 4칸 × 3줄. 한 줄은 같은 배율 (커졌다 흩어지는 모양이 살게)"""
    if not (RAW / 'hitfx.png').exists():
        return
    im = clean(raw('hitfx'), 12)
    cw, ch = im.width / 4, im.height / 3
    sheet = Image.new('RGBA', (HIT_CELL * 4, HIT_CELL * 3), (0, 0, 0, 0))
    for r in range(3):
        cells = []
        for c in range(4):
            cell = im.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
            cells.append(cell.crop(cell.getbbox()))
        k = (HIT_CELL - 6) / max(max(c.size) for c in cells)
        for c, cell in enumerate(cells):
            cell = cell.resize((max(1, round(cell.width * k)), max(1, round(cell.height * k))), Image.LANCZOS)
            sheet.alpha_composite(cell, (c * HIT_CELL + (HIT_CELL - cell.width) // 2, r * HIT_CELL + (HIT_CELL - cell.height) // 2))
    save(sheet, 'hitfx.webp', 88)


# ---------------------------------------------------------------- 2026-12-18 (3차): 필살 맞음 효과 · 요괴 걷기


def fx_rows(im, rows_n, out_rows):
    """4칸 × rows_n 줄 원본에서 out_rows 줄을 뽑아 칸 192 로. 한 줄은 같은 배율. 칸이 고른 간격이 아니라서 빈틈으로 나눈다 (고른 격자로 자르면 옆 칸 조각이 묻어 온다)"""
    bands = bands_n(im, rows_n)
    out = []
    for r in out_rows:
        y0, y1 = bands[r]
        cells = split(im.crop((0, y0, im.width, y1)), 4)
        k = (HIT_CELL - 6) / max(max(c.size) for c in cells)
        row = Image.new('RGBA', (HIT_CELL * 4, HIT_CELL), (0, 0, 0, 0))
        for c, cell in enumerate(cells):
            cell = cell.resize((max(1, round(cell.width * k)), max(1, round(cell.height * k))), Image.LANCZOS)
            row.alpha_composite(cell, (c * HIT_CELL + (HIT_CELL - cell.width) // 2, (HIT_CELL - cell.height) // 2))
        out.append(row)
    return out


def spfx():
    """필살 맞음 효과: spfx1 = 폭발 · 땅울림 · 기절, spfx2 = 얼음 · 물보라 (셋째 줄 불꽃 꼬리는 안 씀 — 꼬리는 shotfx 가 이미 그린다)"""
    if not (RAW / 'spfx1.png').exists() or not (RAW / 'spfx2.png').exists():
        return
    rows_ = fx_rows(clean(raw('spfx1'), 12), 3, (0, 1, 2)) + fx_rows(clean(raw('spfx2'), 12), 3, (0, 1))
    sheet = Image.new('RGBA', (HIT_CELL * 4, HIT_CELL * len(rows_)), (0, 0, 0, 0))
    for i, r in enumerate(rows_):
        sheet.alpha_composite(r, (0, i * HIT_CELL))
    save(sheet, 'spfx.webp', 88)


# walk<n>.png: 열두길 요괴의 서기 칸(act-<id>.webp)을 위에서 아래로 붙여 올린 그림을 reference 로, 한 줄 = 한 명 × 걷기 4칸 (왼쪽을 봄)
WALKS = {
    'walk1': ['imp', 'acorn', 'mud', 'club'], 'walk2': ['wisp', 'wisp2', 'firecart', 'bomber'], 'walk3': ['water', 'catfish', 'toad', 'ferryman'],
    'walk4': ['fox', 'lynx', 'fox2', 'spirit'], 'walk5': ['skeleton', 'skeleton2', 'shade', 'sleeper'], 'walk6': ['guard', 'guard2', 'yaksha', 'bamboo'],
    'walk7': ['spirit2', 'lynx2', 'gumiho', 'yeomra'], 'walk8': ['reaper', 'tiger2'],
}
# 크기 손보기 (캡처로 확인): 선수 id → 배수
WALK_K = {}
# 오른쪽을 보고 그려진 줄 (뒤집어 쓴다). 2026-12-18 검토: 숲 정령 spirit · 염라대왕 yeomra 도 걷는 동안만 반대쪽을 보고 있었다
WALK_FLIP = {'gumiho', 'spirit', 'yeomra'}
# 한 줄 안에서 몇 칸만 오른쪽을 보고 그려진 것 (그 칸만 뒤집는다 — 걷는 동안 8틱마다 좌우로 뒤집혀 보였다): 선수 id → 칸
WALK_FLIP_CELLS = {'lynx2': (1, 2, 3), 'spirit2': (1, 2, 3), 'toad': (3,)}


def bands_n(im, n):
    """세로로 쌓인 n 줄. 줄끼리 닿아 있으면 같은 간격 자리 근처의 가장 빈 가로줄에서 자른다"""
    b = [x for x in runs(rows(im), 4) if x[1] - x[0] > 60]
    if len(b) == n:
        return b
    a = im.getchannel('A')
    px = a.load()
    cnt = [sum(1 for x in range(a.width) if px[x, y] > 40) for y in range(a.height)]
    ink = [y for y in range(a.height) if cnt[y]]
    y0, y1 = ink[0], ink[-1] + 1
    step = (y1 - y0) / n
    cuts = [y0]
    for i in range(1, n):
        lo, hi = round(y0 + step * (i - 0.2)), round(y0 + step * (i + 0.2))
        cuts.append(min(range(lo, hi), key=lambda y: cnt[y]))
    cuts.append(y1)
    return list(zip(cuts[:-1], cuts[1:]))


def walks():
    for src, who in WALKS.items():
        if not (RAW / f'{src}.png').exists():
            continue
        im = clean(raw(src))
        for cid, (y0, y1) in zip(who, bands_n(im, len(who))):
            poses = split_cc(im.crop((0, y0, im.width, y1)), 4)
            if cid in WALK_FLIP:
                poses = [p.transpose(Image.FLIP_LEFT_RIGHT) for p in poses]
            poses = [p.transpose(Image.FLIP_LEFT_RIGHT) if i in WALK_FLIP_CELLS.get(cid, ()) else p for i, p in enumerate(poses)]
            # 서 있는 키 = act 시트의 서기 칸 키 (같은 요괴가 걷다 서도 크기가 안 바뀌게)
            act = Image.open(OUT / f'act-{cid}.webp').convert('RGBA').crop((0, 0, ACT_W, ACT_H))
            bx = act.getbbox()
            k = (bx[3] - bx[1]) / (sum(p.height for p in poses) / 4) * WALK_K.get(cid, 1)
            k = min(k, (CELL_W - 6) / max(p.width for p in poses), (FEET - 4) / max(p.height for p in poses))
            sheet = Image.new('RGBA', (CELL_W * 4, CELL_H), (0, 0, 0, 0))
            for i, p in enumerate(poses):
                p = p.resize((max(1, round(p.width * k)), max(1, round(p.height * k))), Image.LANCZOS)
                sheet.alpha_composite(p, (i * CELL_W + (CELL_W - p.width) // 2, FEET - p.height))
            save(sheet, f'walk-{cid}.webp')


if __name__ == '__main__':
    if (RAW / 'card.png').exists():
        card(); bgs(); ball(); caps(); icons(); cutin()
    if (RAW / 'fx1.png').exists():
        shotfx()
    caps2(); shotfx2(); duck(); acts(); hitfx(); spfx(); walks()
