"""시아팡팡 정령 · 장애물 · 보드 칸 그림: raw/ (SpriteCook 원본, git 에 넣지 않음) → games/pang/src/game/art/*.webp
   python art/spritecook/pang/build.py   (저장소 맨 위에서)
   시트 한 장에 여러 물건을 받아 투명한 틈으로 잘라, 칸 크기가 같은 한 장(아틀라스)으로 다시 모은다.
   칸 순서는 games/pang/src/game/spirits.js (SPRITE) · src/ui/blocks.js (CELL) 와 같아야 한다."""
from pathlib import Path
from PIL import Image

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


def cut(im, cols, rows, alpha=40):
    """cols × rows 로 놓인 물건을 줄 → 칸 차례로 잘라 돌려준다 (투명 여백 없이)"""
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
            out.append(im.crop((x0 + box[0], y0 + box[1], x0 + box[2], y0 + box[3])))
    return out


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


if __name__ == '__main__':
    # 정령 9종 (불 물 바람 번개 풀 땅 빛 어둠 하트) + 정령왕 구슬 → 5 × 2 칸
    spirits = cut(Image.open(RAW / 'spirits.png').convert('RGBA'), 3, 3)
    blocks = cut(Image.open(RAW / 'blocks.png').convert('RGBA'), 4, 3)
    # blocks: 0 두꺼운 얼음 1 얇은 얼음 2 상자 3 쇠 띠 상자 4 덩굴 5 열매 6 자물쇠 7 안개 8 파란 문 9 보라 문 10 구슬 11 빛 바닥
    atlas(spirits + [blocks[10]], 5, 200).save(OUT / 'spirits.webp', quality=90, method=6)
    atlas([b for i, b in enumerate(blocks) if i != 10], 4, 200, stretch=(0, 1, 10)).save(OUT / 'blocks.webp', quality=90, method=6)
    # 보드 칸 두 색 (기본 테마)
    cells = cut(Image.open(RAW / 'cells.png').convert('RGBA'), 2, 1)
    atlas(cells, 2, 128, stretch=(0, 1)).save(OUT / 'cells.webp', quality=90, method=6)
    for f in ('spirits', 'blocks', 'cells'):
        print(f, (OUT / f'{f}.webp').stat().st_size)
