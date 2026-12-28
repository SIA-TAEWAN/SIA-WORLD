"""로비 카드(shared/images/card-edungeon.png)와 첫 화면 그림(src/art/title-{p,l,d}.webp)을 그린 원본에서 만든다 (2026-12-29 부터 — 그 전에는 card.mjs 가 3D 모델을 찍었다).
원본은 저장소 밖 C:\\Claude\\edungeon-art\\keyart\\ (c1 카드 · p2 세로 · l2 가로 · d2 덜 넓은 가로(태블릿 · PC), asset id 는 ASSETS.md).
    py -3 games/edungeon/scripts/key-art.py [원본 폴더]   →   그 뒤 저장소 루트에서  python scripts/make-webp.py shared/images/card-edungeon.png
카드에는 다른 엘리멘탈 카드처럼 이름을 적는다 (글꼴: 주아 games/hsummon/src/fonts). 첫 화면 그림에는 글자가 없다 (화면이 얹는다)."""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..'))
SRC = sys.argv[1] if len(sys.argv) > 1 else r'C:\Claude\edungeon-art\keyart'
ART = os.path.join(HERE, '..', 'src', 'art')


def fit(name, w, h, top=0.5):
    """가운데(세로는 top 비율)를 w:h 로 잘라 w×h 로 줄인다."""
    im = Image.open(os.path.join(SRC, name)).convert('RGB')
    r = w / h
    if im.width / im.height > r:
        cw = round(im.height * r); x = (im.width - cw) // 2; im = im.crop((x, 0, x + cw, im.height))
    else:
        ch = round(im.width / r); y = round((im.height - ch) * top); im = im.crop((0, y, im.width, y + ch))
    return im.resize((w, h), Image.LANCZOS)


# 첫 화면: 세로 780×1600 · 가로 1600×760 (전과 같은 크기) · 덜 넓은 가로 1296×864 (가로:세로가 7:4 보다 좁은 화면 — style.css)
for name, out, w, h in [('p2.png', 'title-p.webp', 780, 1600), ('l2.png', 'title-l.webp', 1600, 760), ('d2.png', 'title-d.webp', 1296, 864)]:
    p = os.path.join(ART, out); fit(name, w, h).save(p, 'WEBP', quality=78, method=6); print(out, os.path.getsize(p) // 1024, 'KB')

# 로비 카드 640×400: 위쪽을 살짝 눌러 이름을 적는다
W, H = 640, 400
card = fit('c1.png', W, H).convert('RGBA')
shade = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(shade)
for y in range(120):
    d.line([(0, y), (W, y)], fill=(24, 8, 48, round(150 * (1 - y / 120) ** 1.5)))
card = Image.alpha_composite(card, shade); d = ImageDraw.Draw(card)
font = ImageFont.truetype(os.path.join(ROOT, 'games', 'hsummon', 'src', 'fonts', FONT := [f for f in os.listdir(os.path.join(ROOT, 'games', 'hsummon', 'src', 'fonts')) if f.lower().startswith('jua')][0]), 54)
text = '원소의 심연'; w = d.textlength(text, font=font)
d.text(((W - w) / 2, 24), text, font=font, fill=(255, 231, 174, 255), stroke_width=6, stroke_fill=(60, 18, 48, 255))
p = os.path.join(ROOT, 'shared', 'images', 'card-edungeon.png'); card.convert('RGB').save(p, optimize=True); print('card-edungeon.png', os.path.getsize(p) // 1024, 'KB')
