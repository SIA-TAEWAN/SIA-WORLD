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

# 0 바닥 1 밝은 바닥 2 벽(앞면 보임) 3 벽 윗면 4 닫힌 상자 5 열린 상자 6 뚜껑 7 둥지
tiles = cut(Image.open(RAW / 'tiles.png').convert('RGBA'), 4, 2)
atlas(tiles, 4, 200, pad=2, stretch=(0, 1, 2, 3)).save(OUT / 'tiles.webp', quality=90, method=6)
# 화면 바탕 (밤의 정령 창고): 756×1344 → 540×960
Image.open(RAW / 'bg.png').convert('RGB').resize((540, 960), Image.LANCZOS).save(OUT / 'bg.webp', quality=78, method=6)
for f in ('tiles', 'bg'):
    print(f, (OUT / f'{f}.webp').stat().st_size)
