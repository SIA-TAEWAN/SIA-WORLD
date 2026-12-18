"""시아돌격대 대원 · 대장이 뛰는 모습 (뒷모습 4칸) 굽기 — 2026-12-18.

  python art/build_run.py [id ...] [--view 모아보기.png]      (games/charge 에서. Pillow + numpy)

art/raw/run-<id>.png = SpriteCook 원본 (1024×1024, 2×2 로 네 칸: 왼발 차기 · 웅크림 · 오른발 차기 · 폴짝). raw 는 git 에 없다 —
asset id 는 spritecook-assets.json (다시 받을 때 그 id 의 그림을 art/raw/run-<id>.png 로 둔다).
결과: public/art/run-<id>.png — 512×128 (칸 128 × 4, 256색 팔레트). 네 칸 모두 같은 배율, 발끝 y=124, 가로는 알파 무게중심을 칸 가운데로.
칸 크기는 src/scenes/art.ts 의 RUN_FRAME 과 같아야 한다.
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
RAW = HERE / 'raw'
OUT = HERE.parent / 'public' / 'art'
MANIFEST = HERE.parent / 'spritecook-assets.json'
IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat']
CELL = 128
BASE_Y = 124
FIT_H = 118   # 가장 큰 칸의 키
FIT_W = 124


def clean_alpha(im):
    """옅은 안개(알파 1~60)를 지우고 가장자리를 다시 편다. 몸에서 떨어진 먼지도 지운다 (보글 build_hero.py 와 같은 방식)"""
    a = np.array(im.convert('RGBA')).astype(np.float32)
    al = np.clip((a[:, :, 3] - 150) * 255 / (225 - 150), 0, 255)
    solid = Image.fromarray(((al > 128) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))
    small = solid.resize((solid.width // 4, solid.height // 4), Image.BOX).point(lambda v: 255 if v > 0 else 0).filter(ImageFilter.MaxFilter(9))
    al[np.array(small.resize(solid.size, Image.NEAREST)) == 0] = 0
    a[:, :, 3] = al
    a[al == 0] = 0
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


def resize(im, k):
    a = np.array(im).astype(np.float32)
    a[:, :, :3] *= a[:, :, 3:4] / 255
    p = Image.fromarray(a.astype(np.uint8), 'RGBA').resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    b = np.array(p).astype(np.float32)
    b[:, :, :3] = np.clip(b[:, :, :3] * 255 / np.maximum(b[:, :, 3:4], 1), 0, 255)
    return Image.fromarray(b.astype(np.uint8), 'RGBA')


def label(im, step=4):
    """이어진 덩어리마다 번호 (1/4 로 줄인 알파에서 센다 — 그 크기면 순수 파이썬으로도 금방이다)"""
    m = im.getchannel('A').point(lambda v: 255 if v > 128 else 0)
    small = np.array(m.resize((m.width // step, m.height // step), Image.BOX)) > 0
    lab = np.zeros(small.shape, np.int32)
    n = 0
    for sy, sx in zip(*np.where(small)):
        if lab[sy, sx]:
            continue
        n += 1
        lab[sy, sx] = n
        stack = [(sy, sx)]
        while stack:
            y, x = stack.pop()
            for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= yy < lab.shape[0] and 0 <= xx < lab.shape[1] and small[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = n
                    stack.append((yy, xx))
    return np.array(Image.fromarray(lab).resize(m.size, Image.NEAREST))


def biggest(im, lab, quarter):
    """그 칸에서 가장 큰 덩어리 하나만 (옆 칸에서 넘어온 귀 끝 · 떨어진 조각은 버린다). 덩어리가 칸 밖으로 조금 나가도 통째로 가져온다"""
    x0, y0, x1, y1 = quarter
    part = lab[y0:y1, x0:x1]
    ids, counts = np.unique(part[part > 0], return_counts=True)
    keep = lab == ids[counts.argmax()]
    ys, xs = np.where(keep)
    a = np.array(im)
    a[~keep] = 0
    return Image.fromarray(a, 'RGBA').crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def build(cid):
    im = clean_alpha(Image.open(RAW / f'run-{cid}.png'))
    w, h = im.size
    lab = label(im)
    frames = []
    for qy in (0, 1):
        for qx in (0, 1):
            frames.append(biggest(im, lab, (qx * w // 2, qy * h // 2, (qx + 1) * w // 2, (qy + 1) * h // 2)))
    k = min(FIT_H / max(f.height for f in frames), FIT_W / max(f.width for f in frames))
    sheet = Image.new('RGBA', (CELL * 4, CELL), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        r = resize(f, k)
        al = np.array(r)[:, :, 3].astype(np.float32)
        cx = (al.sum(0) * np.arange(r.width)).sum() / al.sum()
        x = max(0, min(CELL - r.width, round(CELL / 2 - cx)))
        sheet.alpha_composite(r, (i * CELL + x, BASE_Y - r.height))
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f'run-{cid}.png'
    sheet.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(out, optimize=True)
    print(cid, 'k=%.3f' % k, out.stat().st_size)
    return sheet


def main():
    args = sys.argv[1:]
    view = None
    if '--view' in args:
        i = args.index('--view')
        view = args[i + 1]
        del args[i:i + 2]
    ids = args or [i for i in IDS if (RAW / f'run-{i}.png').exists()]
    sheets = {i: build(i) for i in ids}
    manifest = json.load(open(MANIFEST, encoding='utf-8'))
    for a in manifest['assets']:
        for i in ids:
            if a.get('label', '').startswith(f'run-{i} '):
                a['sha12'] = hashlib.sha256((RAW / f'run-{i}.png').read_bytes()).hexdigest()[:12]
    json.dump(manifest, open(MANIFEST, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    open(MANIFEST, 'a', encoding='utf-8').write('\n')
    if view:
        v = Image.new('RGBA', (CELL * 4, CELL * len(ids)), (150, 190, 110, 255))
        for r, i in enumerate(ids):
            v.alpha_composite(sheets[i], (0, r * CELL))
        v.convert('RGB').save(view)


if __name__ == '__main__':
    main()
