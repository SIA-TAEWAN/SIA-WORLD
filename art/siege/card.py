"""시아공성전 로비 카드 (640x400) — 있는 그림을 모아 만든다 (SpriteCook 으로 다시 그릴 때까지).

배경 = 공용 지역 배경 r05, 왼쪽 = 십이지 성(코드 그림), 오른쪽 = 요괴 성(코드 그림) + 구미호,
가운데 = 공용 옆모습 시트의 영웅들이 오른쪽으로 달린다, 요괴들이 왼쪽으로.
실행: python art/siege/card.py  (저장소 맨 위에서)
"""
from PIL import Image, ImageDraw, ImageFilter

W, H = 640, 400
GROUND = 318

bg = Image.open('shared/images/regions/r05.webp').convert('RGBA')
# 높이 400 에 맞게 줄이고 가운데 자르기 (아래 띠는 땅)
k = 470 / bg.height
bg = bg.resize((int(bg.width * k), 470), Image.LANCZOS)
x0 = (bg.width - W) // 2
card = bg.crop((x0, 0, x0 + W, H))

d = ImageDraw.Draw(card)
# 땅
d.rectangle((0, GROUND, W, H), fill=(118, 86, 52, 255))
d.rectangle((0, GROUND, W, GROUND + 6), fill=(92, 150, 70, 255))
for i in range(0, W, 22):
    d.ellipse((i, GROUND + 22 + (i * 7) % 30, i + 9, GROUND + 26 + (i * 7) % 30), fill=(96, 68, 40, 255))

INK = (42, 26, 16, 255)


def castle(cx, roof, wall, flag, mirror=False):
    """성 한 채: 돌벽 + 망루 2 + 기와 지붕"""
    bw = 150
    left = cx - bw // 2
    top = GROUND - 150
    # 몸통
    d.rectangle((left, top + 40, left + bw, GROUND), fill=wall, outline=INK, width=3)
    # 돌 줄
    for y in range(top + 56, GROUND, 18):
        d.line((left + 3, y, left + bw - 3, y), fill=(0, 0, 0, 60), width=2)
    # 망루
    for tx in (left - 6, left + bw - 34):
        d.rectangle((tx, top + 4, tx + 40, top + 60), fill=wall, outline=INK, width=3)
        d.polygon([(tx - 10, top + 8), (tx + 20, top - 22), (tx + 50, top + 8)], fill=roof, outline=INK)
    # 가운데 큰 지붕
    d.polygon([(left - 14, top + 44), (cx, top - 2), (left + bw + 14, top + 44)], fill=roof, outline=INK)
    # 문
    d.rounded_rectangle((cx - 24, GROUND - 58, cx + 24, GROUND), radius=20, fill=(60, 36, 22, 255), outline=INK, width=3)
    # 깃발
    fx = left + bw - 14 if not mirror else left + 14
    d.line((fx, top - 22, fx, top - 70), fill=INK, width=3)
    pts = [(fx, top - 70), (fx + (30 if not mirror else -30), top - 60), (fx, top - 50)]
    d.polygon(pts, fill=flag, outline=INK)


castle(70, (196, 64, 52, 255), (222, 206, 176, 255), (255, 200, 60, 255))
castle(W - 70, (74, 52, 110, 255), (120, 112, 128, 255), (150, 220, 120, 255), mirror=True)


def paste(im, cx, foot, h, flip=False):
    k = h / im.height
    im = im.resize((max(1, int(im.width * k)), h), Image.LANCZOS)
    if flip:
        im = im.transpose(Image.FLIP_LEFT_RIGHT)
    shadow = Image.new('RGBA', card.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse((cx - im.width * 0.3, foot - 6, cx + im.width * 0.3, foot + 6), fill=(0, 0, 0, 70))
    card.alpha_composite(shadow)
    card.alpha_composite(im, (int(cx - im.width / 2), int(foot - im.height)))


def side(id_, frame):
    sh = Image.open(f'shared/images/side/{id_}.png').convert('RGBA')
    c = 192
    cell = sh.crop(((frame % 5) * c, (frame // 5) * c, (frame % 5) * c + c, (frame // 5) * c + c))
    return cell


# 보스 (요괴 성 앞)
paste(Image.open('games/defense/public/art/b-gumiho.png').convert('RGBA'), 500, GROUND + 4, 150)
# 요괴들
for x, id_, h in ((405, 'club', 70), (440, 'imp', 58), (372, 'skeleton', 64)):
    paste(Image.open(f'games/defense/public/art/e-{id_}.png').convert('RGBA'), x, GROUND + 6, h)
paste(Image.open('games/defense/public/art/e-fox.png').convert('RGBA'), 420, 200, 56)
# 영웅들 (오른쪽 보기)
for x, id_, fr, h in ((300, 'tiger', 8, 104), (245, 'ox', 2, 110), (195, 'rabbit', 3, 92), (150, 'dragon', 1, 100)):
    paste(side(id_, fr), x, GROUND + 12, int(h * 1.14))
paste(side('rooster', 5), 330, 230, 92)

# 테두리 살짝 어둡게
vig = Image.new('L', card.size, 0)
ImageDraw.Draw(vig).rectangle((0, 0, W, H), outline=110, width=26)
vig = vig.filter(ImageFilter.GaussianBlur(18))
dark = Image.new('RGBA', card.size, (20, 12, 6, 255))
dark.putalpha(vig)
card.alpha_composite(dark)

card.convert('RGB').quantize(colors=256, method=Image.Quantize.MEDIANCUT).save('shared/images/card-siege.png', optimize=True)
print('saved shared/images/card-siege.png')
