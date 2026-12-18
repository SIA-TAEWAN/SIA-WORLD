"""시아팡팡 정령 · 장애물 · 보드 칸 그림: raw/ (SpriteCook 원본, git 에 넣지 않음) → games/pang/src/game/art/*.webp
   python art/spritecook/pang/build.py   (저장소 맨 위에서)
   시트 한 장에 여러 물건을 받아 투명한 틈으로 잘라, 칸 크기가 같은 한 장(아틀라스)으로 다시 모은다.
   칸 순서는 games/pang/src/game/spirits.js (SPRITE) · src/ui/blocks.js (CELL) 와 같아야 한다."""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

HERE = Path(__file__).parent
RAW = HERE / 'raw'
ROOT = HERE.parents[2]
OUT = ROOT / 'games' / 'pang' / 'src' / 'game' / 'art'
OUT.mkdir(parents=True, exist_ok=True)


def bands(flags, min_gap):
    """True 가 이어진 구간들 (min_gap 보다 좁은 틈은 한 구간으로)"""
    out, start, last = [], None, None
    for i, f in enumerate(flags):
        if not f:
            continue
        if start is None:
            start = i
        elif i - last > min_gap:
            out.append((start, last + 1))
            start = i
        last = i
    if start is not None:
        out.append((start, last + 1))
    return out


def cut(im, cols, rows, alpha=40, boxes=False):
    """cols × rows 로 놓인 물건을 줄 → 칸 차례로 잘라 돌려준다 (투명 여백 없이). boxes=True 면 자른 자리(상자)를 돌려준다"""
    a = im.getchannel('A').point(lambda v: 255 if v > alpha else 0)
    w, h = im.size
    gap = w // 60
    px = a.load()
    rb = bands([any(px[x, y] for x in range(0, w, 2)) for y in range(h)], gap)
    assert len(rb) == rows, f'줄 수가 다르다: {len(rb)} != {rows}'
    out = []
    for y0, y1 in rb:
        cb = bands([any(px[x, y] for y in range(y0, y1, 2)) for x in range(w)], gap)
        assert len(cb) == cols, f'칸 수가 다르다: {len(cb)} != {cols}'
        for x0, x1 in cb:
            box = a.crop((x0, y0, x1, y1)).getbbox()
            b = (x0 + box[0], y0 + box[1], x0 + box[2], y0 + box[3])
            out.append(b if boxes else im.crop(b))
    return out


def blink(open_im, closed_im, box, find=6):
    """뜬 눈 그림의 한 칸(box)에 감은 눈 그림의 눈 둘레만 옮겨 붙인 칸을 돌려준다.
       고쳐 받은 그림은 몸이 1~2px 어긋날 수 있어, 가장 잘 겹치는 자리를 찾은 뒤 달라진 곳(눈)만 부드럽게 덮는다 — 깜빡일 때 몸이 떨리지 않게."""
    a = open_im.crop(box)
    w, h = a.size
    small = a.convert('RGB').resize((w // 4, h // 4))
    best = None
    for dy in range(-find, find + 1, 2):
        for dx in range(-find, find + 1, 2):
            b = closed_im.crop((box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy)).convert('RGB').resize((w // 4, h // 4))
            d = sum(ImageChops.difference(small, b).convert('L').histogram()[40:])
            if best is None or d < best[0]:
                best = (d, dx, dy)
    _, dx, dy = best
    b = closed_im.crop((box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy))
    d = ImageChops.difference(a.convert('RGB'), b.convert('RGB')).convert('L').point(lambda v: 255 if v > 70 else 0)
    # 얼굴 둘레(칸 가운데)만 본다 — 테두리의 자잘한 차이는 버린다
    face = Image.new('L', (w, h), 0)
    ImageDraw.Draw(face).rectangle((int(w * 0.15), int(h * 0.25), int(w * 0.85), int(h * 0.9)), fill=255)
    d = ImageChops.multiply(d, face).filter(ImageFilter.MinFilter(5))
    bb = d.getbbox()
    assert bb, '감은 눈을 못 찾았다'
    pad = w // 28
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((bb[0] - pad, bb[1] - pad, bb[2] + pad, bb[3] + pad), pad, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(pad / 2))
    out = a.copy()
    out.paste(b.convert('RGB'), (0, 0), mask)   # 색만 옮긴다 (투명도는 뜬 눈 그림 그대로)
    return out, (dx, dy), bb


def atlas(parts, cols, cell, pad=4, stretch=()):
    """칸 크기 cell 인 한 장으로 모은다. 물건은 비율 그대로 칸 가운데에, stretch 에 든 번호는 칸을 꽉 채운다 (바닥 타일)"""
    rows = (len(parts) + cols - 1) // cols
    sheet = Image.new('RGBA', (cols * cell, rows * cell), (0, 0, 0, 0))
    for i, p in enumerate(parts):
        if i in stretch:
            p = p.resize((cell, cell), Image.LANCZOS)
        else:
            k = (cell - pad * 2) / max(p.size)
            p = p.resize((max(1, round(p.width * k)), max(1, round(p.height * k))), Image.LANCZOS)
        sheet.alpha_composite(p, ((i % cols) * cell + (cell - p.width) // 2, (i // cols) * cell + (cell - p.height) // 2))
    return sheet


def soft_edge(im, keep=0.8):
    """그림에 든 빛무리가 칸 가장자리에서 네모나게 잘려 보이지 않게, 가운데에서 멀어질수록 투명하게 (keep = 그대로 두는 반지름 비율)"""
    w, h = im.size
    m = Image.new('L', (w, h), 0)
    px = m.load()
    cx, cy, R = (w - 1) / 2, (h - 1) / 2, max(w, h) / 2
    for y in range(h):
        for x in range(w):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5 / R
            px[x, y] = 255 if d <= keep else max(0, round(255 * (1 - (d - keep) / (1 - keep))))
    out = im.copy()
    out.putalpha(ImageChops.multiply(im.getchannel('A'), m))
    return out


if __name__ == '__main__':
    # 정령 9종 (불 물 바람 번개 풀 땅 빛 어둠 하트) + 정령왕 구슬 → 5 × 2 칸, 그 아래 두 줄은 같은 차례의 눈 감은 칸 (깜빡임)
    sp_open = Image.open(RAW / 'spirits.png').convert('RGBA')
    sp_closed = Image.open(RAW / 'spirits_blink.png').convert('RGBA')
    boxes = cut(sp_open, 3, 3, boxes=True)
    spirits = [sp_open.crop(b) for b in boxes]
    closed = []
    for i, b in enumerate(boxes):
        im, shift, bb = blink(sp_open, sp_closed, b)
        print('blink', i, 'shift', shift, 'eyes', bb)
        closed.append(im)
    # 빛 정령(6)은 빛무리까지 그림에 있다
    spirits[6], closed[6] = soft_edge(spirits[6]), soft_edge(closed[6])
    blocks = cut(Image.open(RAW / 'blocks.png').convert('RGBA'), 4, 3)
    # blocks: 0 두꺼운 얼음 1 얇은 얼음 2 상자 3 쇠 띠 상자 4 덩굴 5 열매 6 자물쇠 7 안개 8 파란 문 9 보라 문 10 구슬 11 빛 바닥
    atlas(spirits + [blocks[10]] + closed + [blocks[10]], 5, 200).save(OUT / 'spirits.webp', quality=90, method=6)
    atlas([b for i, b in enumerate(blocks) if i != 10], 4, 200, stretch=(0, 1, 10)).save(OUT / 'blocks.webp', quality=90, method=6)
    # 보드 칸 두 색 (기본 테마)
    cells = cut(Image.open(RAW / 'cells.png').convert('RGBA'), 2, 1)
    atlas(cells, 2, 128, stretch=(0, 1)).save(OUT / 'cells.webp', quality=90, method=6)
    # 파는 테마 5종의 칸 (젤리 · 보석 · 원목 · 네온 · 크리스마스 — themes.js THEME_CELL 차례), 윗줄 = 밝은 칸 · 아랫줄 = 어두운 칸
    # 정령이 묻히지 않게 밝은 테마는 조금 어둡게 누른다
    DIM = {0: 0.82, 2: 0.74}
    tc = cut(Image.open(RAW / 'theme_cells.png').convert('RGBA'), 5, 2)
    for i, p in enumerate(tc):
        k = DIM.get(i % 5)
        if k:
            r, g, b, a = p.split()
            p = Image.merge('RGBA', (*ImageEnhance.Brightness(Image.merge('RGB', (r, g, b))).enhance(k).split(), a))
            tc[i] = p
    atlas(tc, 5, 128, pad=0, stretch=range(10)).save(OUT / 'theme-cells.webp', quality=88, method=6)
    for f in ('spirits', 'blocks', 'cells', 'theme-cells'):
        print(f, (OUT / f'{f}.webp').stat().st_size)
    # 로비 카드 (1344×756 → 가운데 1209×756 → 640×400)
    card = RAW / 'card.png'
    if card.exists():
        im = Image.open(card).convert('RGB')
        w = round(im.height * 1.6)
        im = im.crop(((im.width - w) // 2, 0, (im.width - w) // 2 + w, im.height)).resize((640, 400), Image.LANCZOS)
        im.save(ROOT / 'shared' / 'images' / 'card-pang.png', optimize=True)
        im.save(ROOT / 'shared' / 'images' / 'card-pang.webp', quality=86, method=6)
        print('card-pang', (ROOT / 'shared' / 'images' / 'card-pang.png').stat().st_size, (ROOT / 'shared' / 'images' / 'card-pang.webp').stat().st_size)
