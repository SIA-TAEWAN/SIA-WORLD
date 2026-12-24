"""엘리멘탈 듀얼 그림 준비: 원작(elemental-knights, 읽기만)에서 키우기(games/idle)에 없는 보스 옆모습 3장을 256px WebP 로 가져온다.
  python scripts/copy-art.py <elemental-knights 폴더>
나머지 그림(기사 뼈대 · 층 보스 6종 · 화면 틀 · 아이콘 · 글꼴)은 games/idle/public 것을 빌드 때 그대로 가져다 쓴다 (복사하지 않는다)."""
import sys
from pathlib import Path
from PIL import Image

src = Path(sys.argv[1]) / 'game' / 'art'
out = Path(__file__).resolve().parent.parent / 'public' / 'art' / 'units'
out.mkdir(parents=True, exist_ok=True)
for name, rel in {'b_tower_3': 'tower/boss_side.png', 'b_giant_3': 'wboss/boss_side.png', 'b_guardian_3': 'raid/boss_side.png'}.items():
    im = Image.open(src / rel).convert('RGBA')
    box = im.getbbox()
    im = im.crop(box)
    side = max(im.size)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, side - im.height))  # 발을 바닥에
    sq = sq.resize((256, 256), Image.LANCZOS)
    sq.save(out / f'{name}.webp', quality=90, method=6)
    print(name, im.size)
