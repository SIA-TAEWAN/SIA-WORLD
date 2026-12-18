"""시아보글 전용 동작 가운데 얼굴이 반쯤 앞을 보던 칸만 다시 굽기 (2026-12-18 2차).

  python art/spritecook/bubble/fix_hero.py [id ...] [--view <모아 보기.png>]      (저장소 맨 위에서. Pillow + numpy)

art/spritecook/bubble/raw/fix-<id>.png = SpriteCook 원본 (1024×1024, 왼쪽 = 만세 · 오른쪽 = 어질어질, 둘 다 완전 옆모습 · 눈 하나).
raw 는 git 에 없다 — asset id 는 games/bubble/spritecook-assets.json.
games/bubble/public/art/hero/<id>.webp (768×192, 칸 192 × 4 = 불기 · 만세 · 어질어질 · 앉기) 에서 FIX 에 적힌 칸만 새 그림으로 바꾼다.
나머지 칸(불기 · 앉기 등)은 build_hero.py 가 구운 그대로 둔다. build_hero.py 를 다시 돌린 캐릭터는 이 스크립트도 다시 돌린다
(처음 돌릴 때 바꾸기 전 시트를 raw/hero-before-<id>.png 로 남겨 두고 늘 거기서 다시 만든다 → 여러 번 돌려도 같은 결과).

크기: 새 칸의 머리가 공용 옆모습 시트와 같게 — 만세는 키 = 공용 '서기' 칸의 키 × CHEER_H, 어질어질은 예전 칸의 폭에 맞춘다. 발끝 · 가로 자리는 build_hero.py 와 같다.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_hero import BOTTOM, CELL, IDLE, MAX, OUT, clean_alpha, resize, side_cell  # noqa: E402

RAW = Path(__file__).resolve().parent / 'raw'
# 바꿀 칸: 1 = 만세, 2 = 어질어질
FIX = {
    'rat': [1], 'ox': [1], 'tiger': [1], 'rabbit': [1], 'dragon': [1], 'dog': [1],
    'pig': [2], 'cat': [1, 2],
}
CHEER_H = 1.12   # 팔을 들고 폴짝 뛴 키 ÷ 서 있는 키
SCALE = {('pig', 2): 1.1}       # 캐릭터 · 칸마다 크기 고침 {(id, 칸): 배율}


def halves(im):
    """왼쪽 · 오른쪽 반에서 자세 하나씩 (여백 자르기)"""
    out = []
    for x0 in (0, im.width // 2):
        h = im.crop((x0, 0, x0 + im.width // 2, im.height))
        out.append(h.crop(h.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()))
    return out


def fix(cid):
    before = RAW / f'hero-before-{cid}.png'
    path = OUT / f'{cid}.webp'
    if before.exists():
        sheet = Image.open(before).convert('RGBA')
    else:
        sheet = Image.open(path).convert('RGBA')
        sheet.save(before)
    cheer, dizzy = halves(clean_alpha(Image.open(RAW / f'fix-{cid}.png')))
    ab = side_cell(cid, IDLE).getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()
    for n in FIX[cid]:
        old = sheet.crop((n * CELL, 0, (n + 1) * CELL, CELL))
        ob = old.getchannel('A').point(lambda a: 255 if a > 128 else 0).getbbox()
        p = cheer if n == 1 else dizzy
        k = (ab[3] - ab[1]) * CHEER_H / p.height if n == 1 else (ob[2] - ob[0]) / p.width
        k *= SCALE.get((cid, n), 1)
        r = resize(p, min(k, MAX / p.width, MAX / p.height))
        al = np.array(r)[:, :, 3].astype(np.float32)
        cx = (al.sum(0) * np.arange(r.width)).sum() / al.sum()
        x = max(0, min(CELL - r.width, round(CELL / 2 - cx)))
        y = max(0, BOTTOM[n] - r.height)
        sheet.paste(Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0)), (n * CELL, 0))
        sheet.alpha_composite(r, (n * CELL + x, y))
    sheet.save(path, quality=90, method=6)
    print(cid, FIX[cid], path.stat().st_size)
    return sheet


def main():
    args = sys.argv[1:]
    view = None
    if '--view' in args:
        i = args.index('--view')
        view = args[i + 1]
        del args[i:i + 2]
    ids = args or [i for i in FIX if (RAW / f'fix-{i}.png').exists()]
    sheets = {i: fix(i) for i in ids}
    if view:
        v = Image.new('RGBA', (CELL * 6, CELL * len(ids)), (90, 140, 200, 255))
        for r, i in enumerate(ids):
            v.alpha_composite(side_cell(i, 0), (0, r * CELL))
            v.alpha_composite(side_cell(i, 7), (CELL, r * CELL))
            v.alpha_composite(sheets[i], (2 * CELL, r * CELL))
        v.convert('RGB').save(view)


if __name__ == '__main__':
    main()
