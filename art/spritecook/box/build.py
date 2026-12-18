"""시아상자 판 그림 (기본 테마): raw/ (SpriteCook 원본, git 에 넣지 않음) → games/box/src/ui/art/*.webp
   python art/spritecook/box/build.py   (저장소 맨 위에서)
   칸 순서는 games/box/src/ui/sprites.ts (CELL) 와 같아야 한다."""
import sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'pang'))
from build import atlas, cut  # noqa: E402  (자르기 · 모으기는 팡팡 것과 같다)

RAW = HERE / 'raw'
OUT = HERE.parents[2] / 'games' / 'box' / 'src' / 'ui' / 'art'
OUT.mkdir(parents=True, exist_ok=True)

if (RAW / 'tiles.png').exists():   # 기본 테마 원본이 있을 때만 다시 만든다
    # 0 바닥 1 밝은 바닥 2 벽(앞면 보임) 3 벽 윗면 4 닫힌 상자 5 열린 상자 6 뚜껑 7 둥지
    tiles = cut(Image.open(RAW / 'tiles.png').convert('RGBA'), 4, 2)
    atlas(tiles, 4, 200, pad=2, stretch=(0, 1, 2, 3)).save(OUT / 'tiles.webp', quality=90, method=6)
    # 화면 바탕 (밤의 정령 창고): 756×1344 → 540×960
    Image.open(RAW / 'bg.png').convert('RGB').resize((540, 960), Image.LANCZOS).save(OUT / 'bg.webp', quality=78, method=6)
    for f in ('tiles', 'bg'):
        print(f, (OUT / f'{f}.webp').stat().st_size)

# ---------- 파는 테마 5종 (2026-12-18 2차): raw/<id>.png (4×2 시트, 기본 시트와 같은 차례) · raw/bg-<id>.png ----------
# tiles-<id>.webp 는 200px 칸 4×2: 바닥 · 밝은 바닥 · 벽 앞면 · 벽 윗면(칸을 꽉 채움) / 닫힌 상자 · 열린 상자(같은 배율, 칸 아래에 붙임) · 뚜껑 · 빈칸.
# 둥지(8번째)는 모든 테마가 기본 시트 것을 쓰므로 넣지 않는다.
CELL, PAD = 200, 3


def theme_sheet(name):
    p = cut(Image.open(RAW / f'{name}.png').convert('RGBA'), 4, 2)
    sheet = Image.new('RGBA', (4 * CELL, 2 * CELL), (0, 0, 0, 0))
    for i in range(4):
        sheet.alpha_composite(p[i].resize((CELL, CELL), Image.LANCZOS), (i * CELL, 0))
    # 닫힌 · 열린 상자는 같은 배율로 (열린 뚜껑이 붙은 보석함처럼 키가 달라도 몸통 크기가 같게), 아래 가운데에 맞춘다
    k = (CELL - PAD * 2) / max(p[4].width, p[4].height, p[5].width, p[5].height)
    for i in (4, 5):
        q = p[i].resize((round(p[i].width * k), round(p[i].height * k)), Image.LANCZOS)
        sheet.alpha_composite(q, ((i - 4) * CELL + (CELL - q.width) // 2, 2 * CELL - PAD - q.height))
        print(name, 'box' if i == 4 else 'open', 'w', round(q.width / CELL, 3), 'h', round(q.height / CELL, 3))
    k = (CELL - PAD * 2) / max(p[6].size)
    q = p[6].resize((round(p[6].width * k), round(p[6].height * k)), Image.LANCZOS)
    sheet.alpha_composite(q, (2 * CELL + (CELL - q.width) // 2, CELL + (CELL - q.height) // 2))
    sheet.save(OUT / f'tiles-{name}.webp', quality=88, method=6)
    print(name, (OUT / f'tiles-{name}.webp').stat().st_size)


def theme_bg(name, out=OUT):
    im = Image.open(RAW / f'bg-{name}.png').convert('RGB')
    if name == 'neon':
        # 왼쪽 간판에 글자처럼 보이는 무늬가 있어 오른쪽 절반을 뒤집어 왼쪽에 쓴다
        half = im.crop((im.width // 2, 0, im.width, im.height))
        im.paste(half.transpose(Image.FLIP_LEFT_RIGHT), (0, 0))
    im.resize((540, 968), Image.LANCZOS).save(out / f'bg-{name}.webp', quality=78, method=6)
    print('bg', name, (out / f'bg-{name}.webp').stat().st_size)


for t in ('jelly', 'gem', 'wood', 'neon', 'xmas'):
    if (RAW / f'{t}.png').exists():
        theme_sheet(t)
    if (RAW / f'bg-{t}.png').exists():
        theme_bg(t)
