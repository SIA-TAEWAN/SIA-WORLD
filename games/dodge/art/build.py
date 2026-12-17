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


def shotfx():
    sheet = Image.new('RGBA', (FX_CELL * 9, FX_CELL * 3), (0, 0, 0, 0))
    for s in range(3):
        im = clean(raw(f'fx{s + 1}'))
        cw, ch = im.width / 3, im.height / 3
        for r in range(3):
            for c in range(3):
                cell = im.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
                cell = cell.resize((FX_CELL, FX_CELL), Image.LANCZOS)
                i = s * 9 + r * 3 + c
                sheet.alpha_composite(cell, ((i % 9) * FX_CELL, (i // 9) * FX_CELL))
    save(sheet, 'shotfx.webp', 84)


if __name__ == '__main__':
    card(); bgs(); ball(); caps(); icons(); cutin(); shotfx()
