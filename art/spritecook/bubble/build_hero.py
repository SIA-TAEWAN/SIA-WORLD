"""시아보글 전용 캐릭터 동작 (거품 불기 · 만세 · 어질어질 · 웅크려 앉기) 굽기.

  python art/spritecook/bubble/build_hero.py <raw 폴더> [id ...] [--view <모아 보기.png>]

raw 폴더의 hero-<id>.png = SpriteCook 에서 받은 원본 (2752×1536, 윗줄에 자세 4개 — 쥐만 5개: 첫 칸 '숨 들이쉬기'는 버린다.
참고 시트를 따라 아랫줄을 더 그려 오기도 한다 → 쓸 자세는 PICK 에 (줄, 칸) 으로 적는다).
asset id 는 games/bubble/spritecook-assets.json. 원본은 git 에 넣지 않는다.
결과: games/bubble/public/art/hero/<id>.webp — 768×192, 칸 192 × 4 (blow · cheer · dizzy · sit), 오른쪽을 봄.

크기는 공용 옆모습 시트(shared/images/side/<id>.png)에 맞춘다: '거품 불기' 칸의 키 = 공용 시트 '서기' 칸의 키 × BLOW_H
(캐릭터마다 SCALE 로 조금 고칠 수 있다) → 그 배율을 네 칸에 똑같이. 발끝은 공용 시트와 같은 y=186, 가로는 알파 무게중심을 칸 가운데로.
필요: Pillow, numpy
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[3]
SIDE = ROOT / 'shared' / 'images' / 'side'
OUT = ROOT / 'games' / 'bubble' / 'public' / 'art' / 'hero'
IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat']
CELL = 192
BASE_Y = 186
MAX = 188
IDLE = 0  # 공용 시트의 서기 칸
BLOW_H = 0.97
# 원본에서 쓸 자세 자리 (줄, 칸) × 4 = blow · cheer · dizzy · sit. 없으면 윗줄 0~3. 쥐는 다섯 자세 시트의 2~5번째
PICK = {
    'rat': [(0, 1), (0, 2), (0, 3), (0, 4)],
    'dragon': [(0, 0), (0, 1), (1, 2), (0, 4)],
    'snake': [(0, 0), (0, 1), (1, 2), (1, 4)],
    'sheep': [(0, 0), (0, 1), (0, 3), (0, 4)],
    'dog': [(0, 0), (0, 1), (0, 2), (0, 4)],
    'pig': [(0, 0), (0, 1), (1, 2), (0, 4)],
}
# 캐릭터마다 크기 고침 (모아 보기에서 머리 크기가 공용 시트와 같아지게)
SCALE = {}
# 한 칸만 작게 그려 온 것 (자세 순서 blow · cheer · dizzy · sit): 머리 크기가 다른 칸과 같아지게
FRAME_SCALE = {
    'rabbit': {2: 1.2, 3: 1.1}, 'ox': {2: 1.1}, 'dragon': {2: 1.1}, 'horse': {2: 1.12}, 'rooster': {2: 1.15},
}
# '거품 불기' 칸의 눈에 파란 빛이 들어간 캐릭터 (공용 시트의 눈은 검정 + 흰 빛) → 파란 점을 먹색으로
BLUE_EYE = {'ox', 'dragon', 'horse', 'monkey'}


def fix_blue(im):
    a = np.array(im).astype(np.int32)
    blue = (a[:, :, 2] > a[:, :, 0] + 14) & (a[:, :, 2] > a[:, :, 1] + 4) & (a[:, :, :3].sum(2) < 600) & (a[:, :, 3] > 0)
    out = a.astype(np.uint8)
    out[blue, 0], out[blue, 1], out[blue, 2] = 42, 26, 16
    return Image.fromarray(out, 'RGBA')
# 칸마다: 바닥 y (발끝 · 엉덩이). 어질어질은 공중 자세라 조금 띄운다
BOTTOM = [BASE_Y, BASE_Y, BASE_Y - 8, BASE_Y]


def clean_alpha(im):
    a = np.array(im.convert('RGBA')).astype(np.float32)
    al = np.clip((a[:, :, 3] - 60) * 255 / (190 - 60), 0, 255)
    # 먼지 지우기: 굵기 5px 이상인 덩어리에서 16px 안쪽만 남긴다 (1/4 로 줄인 그림에서 넓힌다 — 큰 필터는 느리다)
    solid = Image.fromarray(((al > 128) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))
    small = solid.resize((solid.width // 4, solid.height // 4), Image.BOX).point(lambda v: 255 if v > 0 else 0).filter(ImageFilter.MaxFilter(9))
    near = small.resize(solid.size, Image.NEAREST)
    al[np.array(near) == 0] = 0
    a[:, :, 3] = al
    a[al == 0] = 0
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


def runs(v, min_len):
    r, s = [], None
    for i, x in enumerate(v):
        if x and s is None:
            s = i
        if not x and s is not None:
            r.append((s, i))
            s = None
    if s is not None:
        r.append((s, len(v)))
    return [x for x in r if x[1] - x[0] >= min_len]


def poses(im):
    """가로줄마다 세로 빈틈으로 자세를 나눈다 → [줄][칸]"""
    m = np.array(im)[:, :, 3] > 128
    out = []
    for y0, y1 in runs(m.sum(1) > 0, 80):
        band = m[y0:y1]
        row = []
        for x0, x1 in runs(band.sum(0) > 0, 80):
            ys = np.where(band[:, x0:x1].sum(1) > 0)[0]
            row.append(im.crop((x0, y0 + ys[0], x1, y0 + ys[-1] + 1)))
        out.append(row)
    return out


def resize(im, k):
    """알파를 미리 곱해 줄인다 (가장자리에 어두운 테가 생기지 않게)"""
    a = np.array(im).astype(np.float32)
    a[:, :, :3] *= a[:, :, 3:4] / 255
    p = Image.fromarray(a.astype(np.uint8), 'RGBA').resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    b = np.array(p).astype(np.float32)
    al = np.maximum(b[:, :, 3:4], 1)
    b[:, :, :3] = np.clip(b[:, :, :3] * 255 / al, 0, 255)
    return Image.fromarray(b.astype(np.uint8), 'RGBA')


def side_cell(cid, n):
    im = Image.open(SIDE / f'{cid}.png').convert('RGBA')
    return im.crop(((n % 5) * CELL, (n // 5) * CELL, (n % 5 + 1) * CELL, (n // 5 + 1) * CELL))


def build(raw, cid):
    ps = poses(clean_alpha(Image.open(raw / f'hero-{cid}.png')))
    pick = PICK.get(cid, [(0, 0), (0, 1), (0, 2), (0, 3)])
    print(cid, '찾은 자세', [len(r) for r in ps])
    ps = [ps[r][c] for r, c in pick]
    ab = side_cell(cid, IDLE).getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()
    k = (ab[3] - ab[1]) * BLOW_H * SCALE.get(cid, 1) / ps[0].height
    sheet = Image.new('RGBA', (CELL * 4, CELL), (0, 0, 0, 0))
    for i, p in enumerate(ps):
        if i == 0 and cid in BLUE_EYE:
            p = fix_blue(p)
        kf = k * FRAME_SCALE.get(cid, {}).get(i, 1)
        kk = min(kf, MAX / p.width, MAX / p.height)
        r = resize(p, kk)
        al = np.array(r)[:, :, 3].astype(np.float32)
        cx = (al.sum(0) * np.arange(r.width)).sum() / al.sum()
        x = round(CELL / 2 - cx)
        x = max(0, min(CELL - r.width, x))
        y = max(0, BOTTOM[i] - r.height)
        sheet.alpha_composite(r, (i * CELL + x, y))
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / f'{cid}.webp', quality=90, method=6)
    print(cid, 'k=%.3f' % k, (OUT / f'{cid}.webp').stat().st_size)
    return sheet


def main():
    args = sys.argv[1:]
    view = None
    if '--view' in args:
        i = args.index('--view')
        view = args[i + 1]
        del args[i:i + 2]
    raw = Path(args[0])
    ids = args[1:] or [i for i in IDS if (raw / f'hero-{i}.png').exists()]
    sheets = {i: build(raw, i) for i in ids}
    if view:
        # 모아 보기: 공용 시트의 서기 · 공격 · 맞음 옆에 새 네 칸
        v = Image.new('RGBA', (CELL * 7, CELL * len(ids)), (90, 140, 200, 255))
        for r, i in enumerate(ids):
            for c, n in enumerate((0, 8, 7)):
                v.alpha_composite(side_cell(i, n), (c * CELL, r * CELL))
            v.alpha_composite(sheets[i], (3 * CELL, r * CELL))
            for c in range(7):
                for x in range(0, CELL, 4):
                    v.putpixel((c * CELL + x, r * CELL + BASE_Y), (255, 255, 255, 255))
        v.convert('RGB').save(view)


if __name__ == '__main__':
    main()
