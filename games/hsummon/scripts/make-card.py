"""로비 카드 shared/images/card-hsummon.png 를 그린다 (640×400). 저장소에 있는 낮 배경 키 그림 (public/art/ui/key.webp, 720×1080) 의
가운데 띠 (킹 슬라임 · 불 기사 · 슬라임 · 서리 드래곤) 를 잘라 쓰고, 그 위에 이름을 적는다 (새로 만드는 그림 없음).
    py -3 games/hsummon/scripts/make-card.py   →   그 뒤 저장소 루트에서  python scripts/make-webp.py shared/images/card-hsummon.png
글꼴: 윈도우 맑은 고딕 굵게 (없으면 기본 글꼴)."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
KEY = os.path.join(ROOT, 'games', 'hsummon', 'public', 'art', 'ui', 'key.webp')
W, H = 640, 400
TOP = 215  # 키 그림 (가로 720px 기준) 에서 자르는 띠의 위쪽: 720×450 → 640×400

key = Image.open(KEY).convert('RGB')
if key.width != 720:
    key = key.resize((720, round(key.height * 720 / key.width)), Image.LANCZOS)
card = key.crop((0, TOP, 720, TOP + 450)).resize((W, H), Image.LANCZOS).convert('RGBA')

try:
    font = ImageFont.truetype('C:/Windows/Fonts/malgunbd.ttf', 58)
except OSError:
    font = ImageFont.load_default()
d = ImageDraw.Draw(card)
text = '엘리멘탈 소환사'
w = d.textlength(text, font=font)
d.text(((W - w) / 2, 22), text, font=font, fill=(255, 255, 255, 255), stroke_width=6, stroke_fill=(27, 23, 69, 255))
card.convert('RGB').save(os.path.join(ROOT, 'shared', 'images', 'card-hsummon.png'), optimize=True)
print('card-hsummon.png', card.size)
