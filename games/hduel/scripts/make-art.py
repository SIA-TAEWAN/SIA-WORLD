"""엘리멘탈 듀얼 유닛 그림 넣기: Scenario에서 받은 1024px PNG를 256px WebP로 바꿔 public/art/units 에 넣는다.
  python scripts/make-art.py <원본 PNG 폴더>
원본 이름: <유닛>_<별>.png (옆모습) · front_<유닛>.png (대표 그림 → <유닛>_face.webp). 원본은 저장소에 두지 않는다 (ASSETS.md 의 asset id 로 다시 받는다)."""
import sys
from pathlib import Path
from PIL import Image

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / 'public' / 'art' / 'units'
out.mkdir(parents=True, exist_ok=True)
n = 0
for p in sorted(src.glob('*.png')):
    name = f'{p.stem[6:]}_face' if p.stem.startswith('front_') else p.stem
    im = Image.open(p).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox()  # 흐린 티끌은 빼고 잰다
    im = im.crop(box)
    side = max(im.size)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im, ((side - im.width) // 2, side - im.height))  # 발을 바닥에
    sq.resize((256, 256), Image.LANCZOS).save(out / f'{name}.webp', quality=90, method=6)
    n += 1
print(n, '장')
