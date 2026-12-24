"""로비 카드 shared/images/card-hsummon.png 를 그린다 (640×400). 저장소에 있는 그림만 쓴다 (새로 만드는 그림 없음).
    py -3 games/hsummon/scripts/make-card.py   →   그 뒤 저장소 루트에서  python scripts/make-webp.py shared/images/card-hsummon.png
글꼴: 윈도우 맑은 고딕 굵게 (없으면 기본 글꼴)."""
import os
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
IDLE = os.path.join(ROOT, 'games', 'idle', 'public', 'art')
DUEL = os.path.join(ROOT, 'games', 'hduel', 'public', 'art')
W, H = 640, 400

def load(path, h, flip=False):
    im = Image.open(path).convert('RGBA')
    im = im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
    return im.transpose(Image.FLIP_LEFT_RIGHT) if flip else im

bg = Image.open(os.path.join(DUEL, 'fields', 'tower.webp')).convert('RGB')
s = W / bg.width
bg = bg.resize((W, round(bg.height * s)), Image.LANCZOS)
top = round(bg.height * 0.3)
card = ImageEnhance.Brightness(bg.crop((0, top, W, top + H))).enhance(0.8).convert('RGBA')

# 소환진
ring = load(os.path.join(IDLE, 'fx', 'rune_circle.webp'), 300)
ring = ring.resize((460, 150), Image.LANCZOS)
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
glow.paste(ring, (W // 2 - 230, 268), ring)
card = Image.alpha_composite(card, glow.filter(ImageFilter.GaussianBlur(6)))
card = Image.alpha_composite(card, glow)

def put(im, cx, foot):
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((cx - im.width * 0.32, foot - 10, cx + im.width * 0.32, foot + 8), fill=(0, 0, 0, 90))
    card.alpha_composite(sh.filter(ImageFilter.GaussianBlur(4)))
    card.alpha_composite(im, (round(cx - im.width / 2), foot - im.height))

put(load(os.path.join(DUEL, 'units', 'b_dragon_1.webp'), 210, True), 500, 330)
put(load(os.path.join(DUEL, 'units', 'b_slime_1.webp'), 130), 120, 345)
put(load(os.path.join(IDLE, 'mobs', 'rabbit.webp'), 84), 228, 372)
put(load(os.path.join(IDLE, 'mobs', 'imp.webp'), 90, True), 420, 376)
put(load(os.path.join(DUEL, 'units', 'k_light_1.webp'), 150, True), 400, 352) if os.path.exists(os.path.join(DUEL, 'units', 'k_light_1.webp')) else None
put(load(os.path.join(IDLE, 'knights', 'fire.webp'), 170), 310, 362)

try:
    font = ImageFont.truetype('C:/Windows/Fonts/malgunbd.ttf', 58)
except OSError:
    font = ImageFont.load_default()
d = ImageDraw.Draw(card)
text = '해피소환사'
w = d.textlength(text, font=font)
d.text(((W - w) / 2, 22), text, font=font, fill=(255, 255, 255, 255), stroke_width=6, stroke_fill=(27, 23, 69, 255))
card.convert('RGB').save(os.path.join(ROOT, 'shared', 'images', 'card-hsummon.png'), optimize=True)
print('card-hsummon.png', card.size)
