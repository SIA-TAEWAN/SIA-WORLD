"""
시아집사 고양이 무늬(턱시도 · 삼색) 그림 → 게임용 사본.

  python art/pattern-build.py            # public/art/cat/<무늬>/<자세>.webp 를 다시 만든다
  python art/pattern-build.py tuxedo/walk-4   # 그 그림만
  python art/pattern-build.py --check    # 원본과 겹쳐 본 그림(art/spritecook/patterns/_raw/_check-<무늬>.png)도 만든다
  python art/pattern-build.py --raw <폴더>   # 받은 원본을 _raw 대신 그 폴더에서 읽는다 (<폴더>/<무늬>/<자세>.png)

무늬 그림은 흰 고양이 자세(art/spritecook/poses/<자세>.png)를 SpriteCook 에서 '털 색만' 고친 것이다 (asset id: patterns/assets.json).
받은 원본(art/spritecook/patterns/_raw/<무늬>/<자세>.png)은 git 에 넣지 않는다 — 다시 만들 때는 asset id 로 내려받는다.

맞추기: 받은 그림은 캔버스 크기 · 여백이 흰 고양이 원본과 조금 다를 수 있어서
 1) 받은 그림의 불투명 범위(bbox)를 흰 고양이 원본의 bbox 에 맞춰 늘리고 옮긴 뒤,
 2) ±6px 안에서 윤곽(알파)이 가장 잘 겹치는 자리를 찾고,
 3) 알파는 흰 고양이 원본 것을 그대로 쓴다 (윤곽이 픽셀까지 같다 → 자세 · 무늬를 바꿔도 고양이가 튀지 않는다).
    원본은 불투명한데 받은 그림이 비어 있는 가장자리 픽셀은 원본 색(외곽선)으로 채운다.
그 다음은 art/build.py 와 똑같이 줄인다 (K × scale, PAD) — 크기 · 기준점은 src/data/poses.gen.ts 의 흰 고양이 값과 같다.
겹침(IoU)이 MIN_IOU 보다 낮으면 멈춘다 (자세가 달라진 그림 — 다시 그려야 한다).

걷기 8칸(walk-a0~7) · 츄르 핥기 8칸(lick-0~7)은 2026-12-18 추가: 흰 고양이의 애니메이션 칸(../walk · ../churu, 640×640)을
SpriteCook 에 올려(assets.json 의 white_frames) 털 색만 고친 그림이 바탕이다. 크기 · 배율은 art/build.py 의 같은 칸과 같다
(걷기 = poses/assets.json 의 walk_anim.scale, 핥기 = assets-world.json 의 churu/lick-N scale).
칸마다 따로 그리면 얼룩이 칸마다 달라 일렁이므로, 기준 칸(assets.json 의 anim.<묶음>.ref) 한 장의 얼룩을 나머지 칸으로 옮겨 칠한다
(art/pattern_anim.py — 받은 그림이 없는 칸도 그렇게 만든다: 삼색 walk-a6 · 핥기 1~7).
  python art/pattern-build.py tuxedo/walk        # 그 묶음(8칸)만
"""
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pattern_anim  # noqa: E402

HERE = Path(__file__).resolve().parent
POSES = HERE / 'spritecook' / 'poses'
PAT = HERE / 'spritecook' / 'patterns'
RAW = Path(sys.argv[sys.argv.index('--raw') + 1]) if '--raw' in sys.argv else PAT / '_raw'
OUT = HERE.parent / 'public' / 'art' / 'cat'
K = 0.36
PAD = 6
MIN_IOU = 0.93
UNUSED_ON = 'walk-2'   # 흰 고양이가 안 쓰는 걷기 칸(walk-3 · walk-4)을 올려 둘 캔버스
total = 0
bad: list[str] = []
CHECK = '--check' in sys.argv
ONLY = [a for a in sys.argv[1:] if '/' in a]   # 예: tuxedo/walk-4 — 그 그림만 다시

meta = json.loads((POSES / 'assets.json').read_text(encoding='utf8'))
pats = json.loads((PAT / 'assets.json').read_text(encoding='utf8'))
world = json.loads((HERE / 'spritecook' / 'assets-world.json').read_text(encoding='utf8'))


def base_of(name: str):
    """자세 이름 → (흰 고양이 원본 파일, 배율). 걷기 8칸 · 핥기 8칸은 애니메이션 칸"""
    if name.startswith('walk-a'):
        wa = meta['walk_anim']
        return POSES / wa['frames'][int(name[6:])]['file'], wa['scale']
    if name.startswith('lick-'):
        a = world['assets'][f'churu/{name}']
        return HERE / 'spritecook' / a['file'], a['scale']
    p = meta['poses'].get(name) or meta['unused'][name]
    return POSES / p['file'], p['scale']


def bbox(a: np.ndarray):
    ys, xs = np.where(a > 96)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def align(base: Image.Image, raw: Image.Image, patch: bool = False):
    """raw 를 base 캔버스에 맞춘 RGBA 배열과 윤곽 겹침(IoU)"""
    ba = np.array(base)[..., 3]
    bx0, by0, bx1, by1 = bbox(ba)
    rx0, ry0, rx1, ry1 = bbox(np.array(raw)[..., 3])
    crop = raw.crop((rx0, ry0, rx1, ry1)).resize((bx1 - bx0, by1 - by0), Image.LANCZOS)

    def place(dx: int, dy: int) -> np.ndarray:
        cv = Image.new('RGBA', base.size, (0, 0, 0, 0))
        cv.paste(crop, (bx0 + dx, by0 + dy))
        return np.array(cv)

    bm = ba > 96
    m0 = place(0, 0)[..., 3] > 96
    best = (-1.0, 0, 0)
    for dy in range(-6, 7, 2):
        for dx in range(-6, 7, 2):
            m = np.roll(m0, (dy, dx), (0, 1))
            iou = (m & bm).sum() / max(1, (m | bm).sum())
            if iou > best[0] + 1e-4 or (dx == 0 and dy == 0 and iou >= best[0] - 1e-4):
                best = (iou, dx, dy)
    iou, dx, dy = best
    out = place(dx, dy).astype(np.float32)
    b = np.array(base).astype(np.float32)
    # 받은 그림이 비어 있는(반투명한) 곳은 원본 색으로 채운다 → 알파는 원본 그대로
    w = (out[..., 3:4] / 255) ** 0.5
    out[..., :3] = out[..., :3] * w + b[..., :3] * (1 - w)
    if patch:
        # 받은 그림의 다리 모양이 원본과 다른 곳(윤곽이 어긋난 덩어리)과 그 둘레는 흰 고양이 원본으로 덮는다.
        # 삼색의 다리처럼 그 자리가 흰 털일 때만 쓴다 (assets.json 의 patch_from_base)
        diff = Image.fromarray((((out[..., 3] > 96) != bm) * 255).astype(np.uint8))
        diff = diff.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(9))   # 가는 테두리 차이는 버린다
        mask = np.array(diff.filter(ImageFilter.MaxFilter(75)).filter(ImageFilter.GaussianBlur(6)), np.float32)[..., None] / 255
        out[..., :3] = out[..., :3] * (1 - mask) + b[..., :3] * mask
    out[..., 3] = b[..., 3]
    return np.clip(out, 0, 255).astype(np.uint8), iou


ANIM = {'walk': [f'walk-a{i}' for i in range(8)], 'lick': [f'lick-{i}' for i in range(8)]}
ANIM_NAMES = {n for names in ANIM.values() for n in names}


def save(pat: str, name: str, im: Image.Image, scale: float, tiles: list):
    """art/build.py 와 같은 배율 · 여백으로 줄여 public/art/cat/<무늬>/<자세>.webp 로 (걷기 8칸 · 핥기 8칸)"""
    global total
    k = K * scale
    w, h = round(im.width * k), round(im.height * k)
    canvas = Image.new('RGBA', (w + PAD * 2, h + PAD * 2), (0, 0, 0, 0))
    canvas.paste(im.resize((w, h), Image.LANCZOS), (PAD, PAD))
    canvas.save(OUT / pat / f'{name}.webp', 'WEBP', quality=92, alpha_quality=100, method=6)
    total += (OUT / pat / f'{name}.webp').stat().st_size
    if CHECK:
        bg = Image.new('RGB', (256, 256), (236, 226, 210))
        t = canvas.resize((256 * canvas.width // max(canvas.size), 256 * canvas.height // max(canvas.size)), Image.LANCZOS)
        bg.paste(t, ((256 - t.width) // 2, 256 - t.height), t)
        tiles.append(bg)


for pat, info in pats['patterns'].items():
    (OUT / pat).mkdir(parents=True, exist_ok=True)
    tiles = []
    # 애니메이션 묶음: 기준 칸의 얼룩을 8칸에 옮겨 칠한다
    for group, names in ANIM.items():
        cfg = info.get('anim', {}).get(group)
        if not cfg or (ONLY and f'{pat}/{group}' not in ONLY):
            continue
        whites, patterns, ok = [], [], True
        for name in names:
            base_file, scale = base_of(name)
            base = Image.open(base_file).convert('RGBA')
            whites.append(np.array(base))
            src = RAW / pat / f'{name}.png'
            if name not in info['poses']:
                patterns.append(None)      # 받은 그림이 없는 칸 — 기준 칸에서 옮겨 칠한다
                continue
            if not src.exists():
                sys.exit(f'{src} 없음 — patterns/assets.json 의 asset id 로 내려받아 넣는다')
            arr, iou = align(base, Image.open(src).convert('RGBA'))
            print(f'{pat:8s}{name:10s} IoU {iou:.3f}')
            if iou < MIN_IOU:
                bad.append(f'{pat}/{name}: 윤곽이 원본과 다르다 (IoU {iou:.3f} < {MIN_IOU})')
                ok = False
            patterns.append(arr)
        if not ok:
            continue
        frames, agree = pattern_anim.harmonize(whites, patterns, names.index(cfg['ref']), info['colors'], cfg.get('legs'))
        print(f'{pat:8s}{group:10s} 옮긴 얼룩 = 자기 그림: ' + ' '.join('  -  ' if a is None else f'{a:.3f}' for a in agree))
        for name, fr in zip(names, frames):
            save(pat, name, Image.fromarray(fr, 'RGBA'), base_of(name)[1], tiles)
    for name in info['poses']:
        if name in ANIM_NAMES or name in info.get('unused', []) or (ONLY and f'{pat}/{name}' not in ONLY):
            continue
        base_file, scale = base_of(name)
        src = RAW / pat / f'{name}.png'
        if not src.exists():
            sys.exit(f'{src} 없음 — patterns/assets.json 의 asset id 로 내려받아 넣는다')
        base = Image.open(base_file).convert('RGBA')
        arr, iou = align(base, Image.open(src).convert('RGBA'), name in info.get('patch_from_base', []))
        print(f'{pat:8s}{name:10s} IoU {iou:.3f}')
        if iou < MIN_IOU:
            bad.append(f'{pat}/{name}: 윤곽이 원본과 다르다 (IoU {iou:.3f} < {MIN_IOU})')
            continue
        im = Image.fromarray(arr, 'RGBA')
        k = K * scale
        w, h = round(im.width * k), round(im.height * k)
        ox = oy = 0
        if name in meta['unused']:
            # walk-3 · walk-4 는 poses.gen.ts 에 없다 → walk-2 의 캔버스 · 발 기준점에 맞춰 넣는다 (화면은 walk-2 의 크기 · 기준점으로 그린다)
            p = meta['unused'][name]
            q = meta['poses'][UNUSED_ON]
            assert abs(q['scale'] - p['scale']) < 1e-6
            ox, oy = round(q['foot'][0] * k) - round(p['foot'][0] * k), round(q['foot'][1] * k) - round(p['foot'][1] * k)
            cw, ch = round(q['size'][0] * k), round(q['size'][1] * k)
        else:
            cw, ch = w, h
        canvas = Image.new('RGBA', (cw + PAD * 2, ch + PAD * 2), (0, 0, 0, 0))
        canvas.paste(im.resize((w, h), Image.LANCZOS), (PAD + ox, PAD + oy))
        # 털 색 바꾸기를 거치지 않는 그림이라 손실 압축으로 충분하다 (알파는 그대로)
        canvas.save(OUT / pat / f'{name}.webp', 'WEBP', quality=92, alpha_quality=100, method=6)
        total += (OUT / pat / f'{name}.webp').stat().st_size
        if CHECK:
            bg = Image.new('RGB', (256, 256), (236, 226, 210))
            t = canvas.resize((256 * canvas.width // max(canvas.size), 256 * canvas.height // max(canvas.size)), Image.LANCZOS)
            bg.paste(t, ((256 - t.width) // 2, 256 - t.height), t)
            tiles.append(bg)
    if CHECK and tiles:
        cols = 6
        sheet = Image.new('RGB', (256 * cols, 256 * ((len(tiles) + cols - 1) // cols)), (236, 226, 210))
        for i, t in enumerate(tiles):
            sheet.paste(t, (256 * (i % cols), 256 * (i // cols)))
        sheet.save(RAW / f'_check-{pat}.png')
print(f'-> {OUT} ({total // 1024} KB)')
if bad:
    sys.exit('\n'.join(bad))   # 그 그림은 만들지 않았다 — 다시 그린다
