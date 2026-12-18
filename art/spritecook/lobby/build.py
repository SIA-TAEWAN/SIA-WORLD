"""로비 묶음 카드 그림: raw/ (SpriteCook 원본 group-<묶음>.png — 내용이 JPEG 이어도 그대로 읽는다, git 에 넣지 않음) → shared/images/group-<묶음>.webp (16:10 가운데 자르기, 640x400).
   python art/spritecook/lobby/build.py   (저장소 맨 위에서). shared/games.js GROUPS 의 image 가 이 그림을 가리킨다."""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
RAW = HERE / 'raw'
OUT = HERE.parents[2] / 'shared' / 'images'

for g in ['landscape', 'cards', 'rpg', 'action', 'sports', 'puzzle', 'grow']:
    src = RAW / f'group-{g}.png'
    if not src.exists():
        print('raw 없음, 건너뜀:', g)
        continue
    im = Image.open(src).convert('RGB')
    w = round(im.height * 1.6)
    x = (im.width - w) // 2
    im.crop((x, 0, x + w, im.height)).resize((640, 400), Image.LANCZOS).save(OUT / f'group-{g}.webp', quality=88, method=6)
print('ok')
