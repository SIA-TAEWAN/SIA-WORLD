"""
시아의탑 — SpriteCook 에 올리는 '자리 틀' (2026-12-18, 1~5구역을 밑그림 없이 새로 그릴 때).

  python games/tower/art/guide.py <폴더>     # enemy-guide-<n>.png (구역 1~5) · tiles-guide.png 를 그 폴더에 만든다

밑그림(손그림)을 주지 않고 **칸의 자리와 크기만** 알려 주는 그림이다: 자홍(#ff00ff) 바탕에 조금 어두운 자홍(#d800d8) 네모.
네모 색도 build.py 의 key() 가 배경으로 지우므로 받은 시트에 남아 있어도 된다. 256×144 를 8배(2048×1152)로 키워 올리고
generate_game_art(edit_asset_id=틀, width=256, height=144, aspect_ratio=16:9, resolution=2K, bg_mode=include, smart_crop=false) 로 받는다.
적: 32px 칸 가로 8 (왼쪽 4칸 · 오른쪽 4칸이 한 마리씩), 줄마다 네모 크기 = 그 적의 칸 크기(16 · 24 · 32).
타일: 16px 네모를 20px 간격으로 12개씩 4줄 (43칸).
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

BG, BOX = (255, 0, 255), (216, 0, 216)
ROW_Y = [4, 38, 72, 108]
# 구역마다 줄 · 반쪽에 놓는 적의 칸 크기 (build.py 의 ENEMY_SHEETS 'new1'~'new5' 와 같은 차례)
ENEMY_LAYOUT = {
    1: [(16, 16), (16, 16), (24, None), (32, None)],
    2: [(16, 16), (16, 16), (24, None), (32, None)],
    3: [(16, 16), (16, 16), (16, 24), (32, None)],
    4: [(16, 16), (16, 16), (24, None), (32, None)],
    5: [(16, 16), (16, 16), (16, 24), (32, None)],
}


def enemy_guide(zone):
    im = Image.new('RGB', (256, 144), BG)
    d = ImageDraw.Draw(im)
    for r, sizes in enumerate(ENEMY_LAYOUT[zone]):
        for half, size in enumerate(sizes):
            if not size:
                continue
            for f in range(4):
                cx = (half * 4 + f) * 32 + 16
                s = min(size, 30)
                d.rectangle([cx - s // 2, ROW_Y[r] + 32 - s - (1 if size == 32 else 0), cx + s // 2 - 1, ROW_Y[r] + 31 - (1 if size == 32 else 0)], fill=BOX)
    return im.resize((2048, 1152), Image.NEAREST)


def tiles_guide(n=43):
    im = Image.new('RGB', (256, 144), BG)
    d = ImageDraw.Draw(im)
    for i in range(n):
        x, y = 10 + (i % 12) * 20, 14 + (i // 12) * 32
        d.rectangle([x, y, x + 15, y + 15], fill=BOX)
    return im.resize((2048, 1152), Image.NEAREST)


def small_guide(rows=4):
    """16px 적만 모은 시트: 가로 12칸(한 줄에 세 마리 × 4칸) — 8칸 틀에서는 16px 적이 26px 쯤으로 크게 나와 줄이면 뭉개졌다"""
    im = Image.new('RGB', (256, 144), BG)
    d = ImageDraw.Draw(im)
    for r in range(rows):
        for c in range(12):
            x = 4 + c * 21 - (c // 4) * 0 + (c // 4) * 2
            y = 12 + r * 33
            d.rectangle([x, y, x + 15, y + 15], fill=BOX)
    return im.resize((2048, 1152), Image.NEAREST)


def char_sheet(raw, out):
    """SpriteCook 원본(2752×1536, 자홍 바탕)을 캐릭터 시트 규격(512 너비, 배경 투명)으로: python games/tower/art/guide.py --char <원본> <나올 파일>"""
    import numpy as np
    im = Image.open(raw).convert('RGB')
    im = im.resize((512, round(im.height * 512 / im.width)), Image.LANCZOS)
    a = np.array(im).astype(np.int32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    bg = (r > 110) & (b > 110) & (g < 0.5 * np.minimum(r, b)) & (abs(r - b) < 56)
    rgba = np.dstack([a, np.where(bg, 0, 255)]).astype(np.uint8)
    rgba[bg] = 0
    Image.fromarray(rgba, 'RGBA').save(out)


if __name__ == '__main__':
    if sys.argv[1] == '--char':
        char_sheet(sys.argv[2], sys.argv[3])
        sys.exit()
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    for z in ENEMY_LAYOUT:
        enemy_guide(z).save(out / f'enemy-guide-{z}.png')
    tiles_guide().save(out / 'tiles-guide.png')
    small_guide().save(out / 'small-guide.png')
