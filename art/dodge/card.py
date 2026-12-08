"""시아피구 로비 카드 shared/images/card-dodge.png (640×400, 팔레트 PNG — card-walk.png 와 같은 규격).

임시 카드: 코드로 그린 체육관 코트(나무 바닥 · 가운데 선 · 빨간 피구공) 위에
공용 옆모습 시트 shared/images/side/<id>.png (960×384, 192px 칸 5×2, 오른쪽을 본다) 의 캐릭터를 얹는다.
칸 0 대기 · 5 점프 · 8 공격(던지기). 오른쪽 팀은 좌우를 뒤집는다.
SpriteCook 으로 다시 그릴 목록: art/spritecook/REDRAW-QUEUE.md

  python art/dodge/card.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SIDE = ROOT / 'shared/images/side'
OUT = ROOT / 'shared/images/card-dodge.png'
W, H = 640, 400
CELL = 192


def cell(cid: str, n: int, flip: bool = False, size: int = 200) -> Image.Image:
    sheet = Image.open(SIDE / f'{cid}.png').convert('RGBA')
    x, y = (n % 5) * CELL, (n // 5) * CELL
    im = sheet.crop((x, y, x + CELL, y + CELL))
    if flip:
        im = im.transpose(Image.FLIP_LEFT_RIGHT)
    return im.resize((size, size), Image.LANCZOS)


def shadow(img: Image.Image, cx: int, cy: int, w: int) -> None:
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse((cx - w // 2, cy - w // 8, cx + w // 2, cy + w // 8), fill=(60, 30, 10, 90))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(3)))


def main() -> None:
    img = Image.new('RGBA', (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(img)
    # 체육관 벽 (위) — 따뜻한 크림색 + 아래 띠
    wall_h = 150
    for y in range(wall_h):
        t = y / wall_h
        d.line([(0, y), (W, y)], fill=(int(255 - 25 * t), int(236 - 30 * t), int(200 - 40 * t)))
    d.rectangle((0, wall_h - 22, W, wall_h), fill=(64, 120, 200))
    d.rectangle((0, wall_h - 26, W, wall_h - 22), fill=(42, 26, 16))
    # 높은 창문
    for x in range(40, W, 150):
        d.rounded_rectangle((x, 20, x + 90, 90), 8, fill=(190, 228, 255), outline=(42, 26, 16), width=3)
        d.line([(x + 45, 20), (x + 45, 90)], fill=(42, 26, 16), width=3)
        d.line([(x, 55), (x + 90, 55)], fill=(42, 26, 16), width=3)
    # 나무 바닥 (원근: 위로 갈수록 판자가 좁다)
    floor_top = wall_h
    for i, y in enumerate(range(floor_top, H, 1)):
        t = (y - floor_top) / (H - floor_top)
        d.line([(0, y), (W, y)], fill=(int(214 + 20 * t), int(150 + 18 * t), int(88 + 10 * t)))
    y, step = floor_top, 6.0
    while y < H:
        d.line([(0, int(y)), (W, int(y))], fill=(180, 118, 62), width=1)
        y += step
        step *= 1.18
    # 코트 선 (사다리꼴) · 가운데 선
    top_l, top_r, bot_l, bot_r = (90, 175), (550, 175), (-40, 392), (680, 392)
    line = (255, 255, 255)
    d.line([top_l, top_r], fill=line, width=4)
    d.line([top_l, bot_l], fill=line, width=4)
    d.line([top_r, bot_r], fill=line, width=4)
    d.line([(320, 175), (320, 400)], fill=line, width=5)
    d.ellipse((320 - 70, 260 - 26, 320 + 70, 260 + 26), outline=line, width=4)

    # 왼쪽 팀: 던지는 호랑이 + 뒤에 쥐 / 오른쪽 팀(뒤집음): 피하는 토끼 + 소
    people = [
        ('rat', 0, False, 150, 70, 300),
        ('ox', 0, True, 160, 560, 300),
        ('tiger', 8, False, 230, 150, 395),
        ('rabbit', 5, True, 220, 480, 370),
    ]
    for cid, n, flip, size, cx, foot in people:
        shadow(img, cx, foot - 4, int(size * 0.45))
        c = cell(cid, n, flip, size)
        img.alpha_composite(c, (cx - size // 2, foot - int(size * 186 / 192)))

    # 빨간 피구공 + 속도 선
    bx, by, r = 340, 205, 26
    d2 = ImageDraw.Draw(img)
    for k, dy in enumerate((-14, 0, 14)):
        d2.line([(bx - 34, by + dy), (bx - 110 + abs(dy) * 2, by + dy + 6)], fill=(255, 255, 255), width=4 - k % 2)
    d2 = ImageDraw.Draw(img)
    d2.ellipse((bx - r, by - r, bx + r, by + r), fill=(226, 52, 44), outline=(42, 26, 16), width=4)
    d2.arc((bx - r + 6, by - r + 6, bx + r - 6, by + r - 6), 200, 260, fill=(255, 170, 160), width=5)
    d2.line([(bx - r + 4, by + 4), (bx + r - 4, by - 4)], fill=(150, 28, 24), width=3)
    # 반짝이 별
    for sx, sy in ((bx + 38, by - 30), (bx + 30, by + 34)):
        d2.polygon([(sx, sy - 9), (sx + 3, sy - 3), (sx + 9, sy), (sx + 3, sy + 3), (sx, sy + 9), (sx - 3, sy + 3), (sx - 9, sy), (sx - 3, sy - 3)],
                   fill=(255, 211, 77), outline=(42, 26, 16))

    img.convert('RGB').quantize(colors=256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG).save(OUT, optimize=True)
    print(f'{OUT.relative_to(ROOT)} {W}x{H}')


if __name__ == '__main__':
    main()
