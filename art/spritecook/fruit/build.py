"""시아과일 그림: raw/ (SpriteCook 원본, git 에 넣지 않음) → games/fruit/assets/art/*.webp
   python art/spritecook/fruit/build.py   (저장소 맨 위에서). 자산 id 는 games/fruit/spritecook-assets.json
   과일 11장(assets/fruits/default)은 주인이 만든 그림이라 여기서 다루지 않는다."""
from pathlib import Path
from PIL import Image, ImageEnhance

HERE = Path(__file__).parent
RAW = HERE / 'raw'
OUT = HERE.parents[2] / 'games' / 'fruit' / 'assets' / 'art'
OUT.mkdir(parents=True, exist_ok=True)

# 나무 상자 안 (기본 테마 '나무 상자' 바탕): 상자는 400×560 (5:7). 9:16 원본의 아래쪽(짚이 깔린 바닥)을 남기고 자른다.
# 귤 · 감 · 배 같은 누런 과일이 묻히지 않게 색을 조금 빼고 흰색을 섞어 밝게 한다
im = Image.open(RAW / 'box.png').convert('RGB')
h = round(im.width * 7 / 5)
im = im.crop((0, im.height - h, im.width, im.height)).resize((600, 840), Image.LANCZOS)
im = ImageEnhance.Color(im).enhance(1.05)
im = Image.blend(im, Image.new('RGB', im.size, (255, 246, 222)), 0.38)
im.save(OUT / 'box.webp', quality=84, method=6)

# 화면 바탕 (기본 테마): 과수원 하늘
im = Image.open(RAW / 'back.png').convert('RGB').resize((720, 1290), Image.LANCZOS)
im.save(OUT / 'back.webp', quality=80, method=6)

# 합쳐질 때 효과 4조각 (2×2 원본) → 가로 한 줄 4칸 (칸 160): 과즙 얼룩 · 방울 · 반짝이 · 잎. 흰 조각은 화면에서 과일 색을 입힌다
CELL = 160
im = Image.open(RAW / 'fx.png').convert('RGBA')
half = im.width // 2
sheet = Image.new('RGBA', (CELL * 4, CELL), (0, 0, 0, 0))
for i, (cx, cy) in enumerate([(0, 0), (1, 0), (0, 1), (1, 1)]):
    c = im.crop((cx * half, cy * half, (cx + 1) * half, (cy + 1) * half))
    a = c.getchannel('A').point(lambda v: 0 if v < 24 else v)  # 배경 지우다 남은 옅은 찌꺼기
    c.putalpha(a)
    c = c.crop(a.point(lambda v: 255 if v > 60 else 0).getbbox())
    k = (CELL - 4) / max(c.size)
    c = c.resize((max(1, round(c.width * k)), max(1, round(c.height * k))), Image.LANCZOS)
    sheet.alpha_composite(c, (i * CELL + (CELL - c.width) // 2, (CELL - c.height) // 2))
sheet.save(OUT / 'fx.webp', quality=90, method=6)
for n in ['box', 'back', 'fx']:
    print(n, (OUT / f'{n}.webp').stat().st_size)
