"""계절 꾸미기 그림: raw/ (SpriteCook 원본, git 에 넣지 않음) → shared/images/season · games/nyang/public/art/world.
   python art/spritecook/season/build.py   (저장소 맨 위에서)"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
RAW = HERE / 'raw'
ROOT = HERE.parents[2]
OUT = ROOT / 'shared' / 'images' / 'season'
NYANG = ROOT / 'games' / 'nyang' / 'public' / 'art' / 'world'
OUT.mkdir(parents=True, exist_ok=True)

# 4계절 + 기념일 (발렌타인데이 · 화이트데이 · 빼빼로데이 · 신년 · 추석). raw 가 없는 것은 건너뛴다 (지금 그림 그대로)
for s in ['spring', 'summer', 'autumn', 'winter', 'valentine', 'white', 'pepero', 'newyear', 'chuseok']:
    if not (RAW / f'banner-{s}.png').exists() or not (RAW / f'prop-{s}.png').exists():
        print('raw 없음, 건너뜀:', s)
        continue
    # 로비 배너: 16:9 원본에서 2.5:1 (2048x1152 기준 y137 부터 — 크리스마스 배너와 같은 자리, 다른 크기는 비율대로) → 1200x480
    im = Image.open(RAW / f'banner-{s}.png').convert('RGB')
    k = im.width / 2048
    top = round(137 * k)
    im.crop((0, top, im.width, top + round(819 * k))).resize((1200, 480), Image.LANCZOS).save(OUT / f'banner-{s}.webp', quality=85)
    # 소품: 투명 여백을 자르고 높이 512
    im = Image.open(RAW / f'prop-{s}.png').convert('RGBA')
    im = im.crop(im.getbbox())
    im.resize((round(im.width * 512 / im.height), 512), Image.LANCZOS).save(OUT / f'prop-{s}.webp', quality=85)

for s in ['spring', 'summer', 'autumn']:
    for t in ['day', 'night']:
        if not (RAW / f'view-{t}-{s}.png').exists():
            continue
        # 시아집사 창밖 풍경 (겨울은 view-*-snow)
        Image.open(RAW / f'view-{t}-{s}.png').convert('RGB').resize((300, 300), Image.LANCZOS).save(NYANG / f'view-{t}-{s}.webp', quality=84)
print('ok')
