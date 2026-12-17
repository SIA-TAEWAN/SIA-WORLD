"""손님 · 습격 · 탐험 · 축제 그림을 코드로 그린다 (SpriteCook 크레딧이 없어서, ASSETS.md 6-4 · REDRAW-QUEUE 23).

쓰는 법 (games/village 에서):  python art/fun/draw.py            # 전부 → public/art
                              python art/fun/draw.py guest-fox   # 이름을 준 것만
                              python art/fun/draw.py --out <폴더>  # 다른 폴더에
4배 크기로 그려서 줄인다. 굵은 갈색 외곽선(#2a1a10) · 밝은 색 · 오른쪽 아래 그늘. build.py 처럼 256색 PNG 로 저장한다.
"""
import math
import os
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 4
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'art')


def C(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (a[3] if len(a) > 3 else 255,)


def dark(c, t=0.22):
    return mix(c, (70, 34, 30, 255), t)


def lite(c, t=0.3):
    return mix(c, (255, 250, 232, 255), t)


OL = C('2a1a10')
W1, W2, W3 = C('c98a4b'), C('a0652f'), C('e3b074')      # 나무: 보통 · 어두운 · 밝은
STRAW, STRAW2 = C('efc763'), C('d29f3c')
TILE, TILE2 = C('5f6b7c'), C('46505f')
ST1, ST2, ST3 = C('b9b4a8'), C('98938a'), C('d6d2c6')    # 돌
RED, BLUE, GOLD, GREEN, PINK, WHITE = C('e0503f'), C('3f86d8'), C('f6c63c'), C('6fb552'), C('f59ab0'), C('fff8ea')
YEL, NAVY, PURPLE, TEAL, CREAM = C('ffd95a'), C('34406e'), C('9a6fd0'), C('4fc0b8'), C('fbeecb')
SKIN, SKIN2 = C('ffdcb8'), C('f2c090')
FIVE = [BLUE, RED, YEL, WHITE, NAVY]                     # 오방색 (검정 대신 남색)


def chaikin(p, n):
    for _ in range(n):
        q = []
        for i in range(len(p)):
            a, b = p[i], p[(i + 1) % len(p)]
            q += [(a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25), (a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75)]
        p = q
    return p


def arc(cx, cy, rx, ry, a0, a1, n=28, rot=0):
    """각도는 도, y 는 아래로: -90 위 · 0 오른쪽 · 90 아래 · 180 왼쪽"""
    out = []
    cr, sr = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        x, y = rx * math.cos(a), ry * math.sin(a)
        out.append((cx + x * cr - y * sr, cy + x * sr + y * cr))
    return out


class Cv:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0))

    def paint(s, m, fill, shade, hi, d):
        lay = Image.new('RGBA', s.im.size, fill[:3] + (0,))
        lay.putalpha(m.point(lambda v: v * fill[3] // 255) if fill[3] < 255 else m)
        s.im.alpha_composite(lay)
        for amt, sign, col in ((shade, -1, dark(fill, .30)), (hi, 1, lite(fill, .45))):
            if not amt:
                continue
            sh = Image.new('L', s.im.size, 0)
            sh.paste(m, (round(sign * d * S), round(sign * d * S)))
            band = ImageChops.multiply(ImageChops.subtract(m, sh).filter(ImageFilter.GaussianBlur(S * .9)), m)
            lay = Image.new('RGBA', s.im.size, col[:3] + (0,))
            lay.putalpha(band.point(lambda v: int(v * min(1, amt * 3.2))))
            s.im.alpha_composite(lay)

    def poly(s, pts, fill, ol=3, sm=0, shade=.22, hi=0, d=3.5):
        if sm:
            pts = chaikin(pts, sm)
        P = [(x * S, y * S) for x, y in pts]
        m = Image.new('L', s.im.size, 0)
        ImageDraw.Draw(m).polygon(P, fill=255)
        s.paint(m, fill, shade, hi, d)
        if ol:
            ImageDraw.Draw(s.im).line(P + P[:2], fill=OL, width=round(ol * S), joint='curve')

    def ell(s, cx, cy, rx, ry, fill, rot=0, a0=0, a1=360, **k):
        pts = arc(cx, cy, rx, ry, a0, a1, 40, rot)
        s.poly(pts[:-1] if a1 - a0 >= 360 else pts, fill, **k)

    def rect(s, x0, y0, x1, y1, fill, r=0, **k):
        if r:
            pts = arc(x1 - r, y0 + r, r, r, -90, 0, 5) + arc(x1 - r, y1 - r, r, r, 0, 90, 5) + arc(x0 + r, y1 - r, r, r, 90, 180, 5) + arc(x0 + r, y0 + r, r, r, 180, 270, 5)
        else:
            pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        s.poly(pts, fill, **k)

    def line(s, pts, col, w, ol=0):
        """둥근 끝의 굵은 선. ol 을 주면 외곽선을 두른다"""
        P = [(x * S, y * S) for x, y in pts]
        dr = ImageDraw.Draw(s.im)
        for c, ww in (((OL, w + 2 * ol),) if ol else ()) + ((col, w),):
            dr.line(P, fill=c, width=round(ww * S), joint='curve')
            r = ww * S / 2
            for x, y in (P[0], P[-1]):
                dr.ellipse((x - r, y - r, x + r, y + r), fill=c)

    def dot(s, cx, cy, r, col, ry=None):
        s.ell(cx, cy, r, ry or r, col, ol=0, shade=0)

    def star(s, cx, cy, r, col=None, ol=2, n=4, inner=.36, rot=0):
        pts = []
        for i in range(n * 2):
            a = math.radians(rot - 90 + i * 180 / n)
            rr = r if i % 2 == 0 else r * inner
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        s.poly(pts, col or YEL, ol=ol, shade=0)

    def stamp(s, sub, angle=0, dx=0, dy=0, flip=False):
        im = sub.im
        if flip:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        if angle:
            im = im.rotate(angle, Image.BICUBIC)
        lay = Image.new('RGBA', s.im.size, (0, 0, 0, 0))
        lay.paste(im, (round(dx * S), round(dy * S)))
        s.im.alpha_composite(lay)

    def out(s):
        # 줄일 때 가장자리에 배경색이 번지지 않게 알파를 미리 곱한다 (build.py 와 같다)
        return s.im.convert('RGBa').resize((s.w, s.h), Image.LANCZOS).convert('RGBA')


# ───────── 공통 조각 ─────────

def grain(c, x0, y0, x1, y1, n, col, vert=True, w=1.4):
    for i in range(1, n):
        t = i / n
        if vert:
            x = x0 + (x1 - x0) * t
            c.line([(x, y0 + 3), (x, y1 - 3)], col, w)
        else:
            y = y0 + (y1 - y0) * t
            c.line([(x0 + 3, y), (x1 - 3, y)], col, w)


def bricks(c, xl, xr, y0, y1, rows, col, w=1.8, step=24):
    """돌 쌓은 무늬: xl(y) · xr(y) 사이에 줄눈을 긋는다"""
    for r in range(rows):
        ya, yb = y0 + (y1 - y0) * r / rows, y0 + (y1 - y0) * (r + 1) / rows
        if r:
            c.line([(xl(ya) + 3, ya), (xr(ya) - 3, ya)], col, w)
        ym = (ya + yb) / 2
        x = xl(ym) + step * (.55 if r % 2 else 1)
        while x < xr(ym) - 8:
            c.line([(x, ya + 2), (x, yb - 2)], col, w)
            x += step


def roof(c, cx, yt, yb, wt, wb, kind='tile', col=None, trim=None, lines=7):
    """앞에서 본 한옥 지붕 (처마 끝이 살짝 들린다). kind: tile 기와 · thatch 초가"""
    col = col or (TILE if kind == 'tile' else STRAW)
    h = yb - yt
    pts = [(cx - wb / 2, yb - h * .34), (cx - wb * .40, yb - h * .02), (cx - wb * .18, yb), (cx + wb * .18, yb), (cx + wb * .40, yb - h * .02), (cx + wb / 2, yb - h * .34),
           (cx + wt / 2 + (wb - wt) * .10, yt + h * .55), (cx + wt / 2, yt), (cx - wt / 2, yt), (cx - wt / 2 - (wb - wt) * .10, yt + h * .55)]
    if kind == 'thatch':
        pts = [(cx - wb / 2, yb - h * .12), (cx - wb * .3, yb), (cx + wb * .3, yb), (cx + wb / 2, yb - h * .12), (cx + wt / 2 + (wb - wt) * .16, yt + h * .35), (cx + wt / 2, yt), (cx - wt / 2, yt), (cx - wt / 2 - (wb - wt) * .16, yt + h * .35)]
    c.poly(pts, col, sm=2, d=5, hi=.12)
    dk = dark(col, .28)
    for i in range(-lines, lines + 1):
        t = i / lines
        if abs(t) > .93:
            continue
        xa, xb = cx + t * wt * .46, cx + t * wb * (.40 if kind == 'tile' else .43)
        ya, yb2 = yt + h * .16, yb - h * (.10 + .16 * abs(t) ** 2)
        if kind == 'thatch' and i % 2:
            ya = yt + h * .5
        c.line([(xa, ya), ((xa + xb) / 2 + t * 3, (ya + yb2) / 2 + 2), (xb, yb2)], dk, 1.7)
    if kind == 'tile':
        tc = trim or TILE2
        c.rect(cx - wt / 2 - 7, yt - 7, cx + wt / 2 + 7, yt + 4, tc, r=4, hi=.2)
        for sx in (-1, 1):
            c.ell(cx + sx * (wt / 2 + 7), yt - 3, 5.5, 7, trim or TILE2, shade=.2)
    else:
        c.rect(cx - wt / 2 - 3, yt - 4, cx + wt / 2 + 3, yt + 5, STRAW2, r=4)
        for i in range(3):
            x = cx + (i - 1) * wt * .3
            c.line([(x, yt - 3), (x, yt + 4)], dark(STRAW2, .35), 1.6)


def lantern(c, cx, cy, w, h, col, tassel=6):
    c.line([(cx, cy + h / 2), (cx, cy + h / 2 + tassel)], GOLD, 2.4, ol=1.2) if tassel else None
    c.ell(cx, cy, w / 2, h / 2, col, ol=2.4, hi=.2, d=2.5)
    c.dot(cx - w * .08, cy - h * .04, w * .2, lite(col, .5), ry=h * .26)
    for sx in (-1, 1):
        c.line(arc(cx + sx * w * .04, cy, w * .26, h * .44, -60 if sx > 0 else 240, 60 if sx > 0 else 120, 8), dark(col, .25), 1.2)
    for yy in (cy - h / 2, cy + h / 2):
        c.rect(cx - w * .26, yy - 2.6, cx + w * .26, yy + 2.6, C('4a3323'), r=1.5, ol=2, shade=0)


def pennant(c, x, y, ln, hgt, col, flip=False):
    sx = -1 if flip else 1
    c.poly([(x, y), (x + sx * ln, y + hgt * .32), (x + sx * ln * .72, y + hgt * .55), (x + sx * ln, y + hgt * .9), (x, y + hgt)], col, ol=2.6, d=3)
    c.line([(x + sx * 4, y + hgt * .22), (x + sx * ln * .6, y + hgt * .40)], lite(col, .5), 1.6)


def coin(c, x, y, r=7):
    c.ell(x, y, r, r * .8, GOLD, ol=2, hi=.3, d=1.6)
    c.rect(x - r * .28, y - r * .26, x + r * .28, y + r * .26, dark(GOLD, .35), ol=0, shade=0)


def stone_block(c, x0, y0, x1, y1, col=ST1, rows=2, step=26, taper=0):
    c.poly([(x0 + taper, y0), (x1 - taper, y0), (x1, y1), (x0, y1)], col, sm=1, d=4, hi=.15)
    f = lambda y: (y - y0) / max(1, y1 - y0)
    bricks(c, lambda y: x0 + taper * (1 - f(y)), lambda y: x1 - taper * (1 - f(y)), y0, y1, rows, dark(col, .32), step=step)


# ───────── A. 건물 192×272 (바닥 y=262) ─────────

def target(c, cx, cy, r):
    c.ell(cx, cy, r, r, WHITE, ol=2.2, shade=.1)
    c.dot(cx, cy, r * .62, RED)
    c.dot(cx, cy, r * .28, WHITE)
    c.line([(cx + 1, cy - 1), (cx + r * 1.2, cy - r * 1.3)], W2, 1.8, ol=1)       # 꽂힌 화살
    c.poly([(cx + r * 1.0, cy - r * 1.5), (cx + r * 1.6, cy - r * 1.5), (cx + r * 1.4, cy - r * 1.0)], RED, ol=1.4, shade=0)


def cabin(c, yd, kind, post, rail, half=52, rh=46, flagc=RED):
    """망루 윗부분: 마루 yd 위로 기둥 · 난간 · 과녁 · 지붕"""
    x0, x1 = 96 - half, 96 + half
    c.rect(x0 + 8, yd - 46, x1 - 8, yd, C('5a4030'), ol=0, shade=0)                 # 안쪽 그늘
    for x in (x0 + 4, x1 - 12):                                                   # 기둥
        c.rect(x, yd - 50, x + 8, yd + 2, post, r=2, ol=2.6)
    c.rect(x0 - 2, yd - 24, x1 + 2, yd - 17, rail, r=2, ol=2.6)                   # 난간
    x = x0 + 16
    while x < x1 - 14:
        c.line([(x, yd - 16), (x, yd - 1)], dark(rail, .1), 3, ol=1.6)
        x += 13
    c.rect(x0 - 8, yd, x1 + 8, yd + 12, W1, r=3, hi=.2)                           # 마루
    grain(c, x0 - 8, yd, x1 + 8, yd + 12, 7, W2)
    target(c, 96, yd - 20, 11)
    rb = yd - 46
    roof(c, 96, rb - rh, rb, half * .7, half * 3.1, kind)
    return rb - rh


def tower(look):
    c = Cv(192, 272)
    B = 262
    if look == 1:
        yd = 152
        c.line([(120, B - 2), (120, yd)], dark(W2, .15), 6, ol=2.4)               # 뒤 사다리
        c.line([(140, B - 2), (136, yd)], W2, 5, ol=2.4)
        for i in range(6):
            y = B - 14 - i * 16
            c.line([(120, y), (139 - i * .5, y)], W3, 3.4, ol=1.6)
        for xa, xb in ((56, 62), (136, 130)):                                     # 다리
            c.line([(xa, B - 4), (xb, yd + 8)], W1, 9, ol=3)
        c.line([(60, 236), (130, 178)], W2, 6, ol=2.6)
        c.line([(132, 236), (62, 178)], W2, 6, ol=2.6)
        c.dot(96, 207, 4, GOLD)
        top = cabin(c, yd, 'thatch', W2, W3)
        c.line([(96, top - 2), (96, top - 30)], W2, 3, ol=1.6)
        pennant(c, 97, top - 31, 26, 17, RED)
    elif look == 2:
        yd = 142
        stone_block(c, 40, 212, 152, B, rows=2, taper=7)
        c.rect(54, yd + 8, 138, 214, W1, r=2, hi=.15)                             # 나무 몸통
        grain(c, 54, yd + 8, 138, 214, 6, W2)
        c.rect(50, 176, 142, 184, W2, r=2, ol=2.6)
        c.rect(86, 188, 106, 214, C('4a3323'), r=9, ol=2.6, shade=0)              # 문
        c.rect(88, 158, 104, 171, C('4a3323'), r=2, ol=2.4, shade=0)              # 살창
        c.line([(96, 158), (96, 171)], W3, 2)
        top = cabin(c, yd, 'tile', W2, W3, half=56, rh=44)
        c.line([(96, top - 6), (96, top - 34)], W2, 3, ol=1.6)
        pennant(c, 97, top - 35, 28, 18, BLUE)
    else:
        yd = 152
        for x, col, fl in ((24, RED, False), (168, BLUE, True)):                  # 양옆 깃발
            c.line([(x, B - 3), (x, 122)], W2, 4, ol=2)
            c.poly([(x, 126), (x + (-20 if fl else 20), 128), (x + (-20 if fl else 20), 188), (x + (-10 if fl else 10), 178), (x, 190)], col, ol=2.6)
            c.dot(x + (-10 if fl else 10), 148, 5, GOLD)
            c.ell(x, 120, 4, 4, GOLD, ol=2)
        stone_block(c, 36, 214, 156, B, col=ST3, rows=2, taper=8)
        c.rect(38, 208, 154, 218, GOLD, r=3, hi=.3)                               # 금 띠
        c.rect(54, yd + 8, 138, 210, C('c8523c'), r=2, hi=.12)                    # 붉은 몸통
        c.rect(54, yd + 10, 138, yd + 21, C('3f9d7c'), ol=2.4, shade=.1)          # 단청 띠
        for i in range(6):
            c.dot(62 + i * 13.5, yd + 15.5, 2.6, GOLD)
        c.rect(85, 184, 107, 210, C('4a3323'), r=10, ol=2.6, shade=0)
        c.rect(81, 178, 111, 184, GOLD, r=2, ol=2.2)
        for x in (63, 121):
            c.rect(x, 182, x + 9, 197, C('4a3323'), r=2, ol=2.2, shade=0)
        top = cabin(c, yd, 'tile', C('c8523c'), GOLD, half=58, rh=38)
        # 2층 지붕 + 금 꼭지
        c.rect(78, top - 16, 114, top - 2, C('c8523c'), r=2, ol=2.6)
        c.rect(89, top - 13, 103, top - 5, C('4a3323'), r=2, ol=2, shade=0)
        roof(c, 96, top - 36, top - 13, 26, 104, 'tile', trim=GOLD, lines=5)
        c.ell(96, top - 47, 5.5, 7, GOLD, ol=2.4, hi=.3)
        c.star(150, top - 26, 8)
        c.star(40, top + 6, 6)
        for sx in (-1, 1):                                                        # 처마 금 장식
            c.ell(96 + sx * 86, yd - 59, 5, 5, GOLD, ol=2.2)
    return c


def snare():
    c = Cv(192, 272)
    # 풀 · 낙엽
    for x, y, col in ((30, 250, GREEN), (166, 246, GREEN), (150, 258, C('d9a441'))):
        c.poly([(x - 9, y + 6), (x - 6, y - 8), (x - 1, y + 1), (x + 3, y - 11), (x + 6, y + 1), (x + 10, y - 6), (x + 10, y + 6)], col, ol=2.2, shade=.1)
    # 올가미 (바닥에 놓인 밧줄 고리)
    rope, rope2 = C('d8b377'), C('a67c44')
    ring = arc(96, 240, 50, 14, 0, 360, 40)
    c.line(ring, rope, 6, ol=2.6)
    for i in range(0, 40, 2):
        x, y = ring[i]
        c.line([(x - 2, y - 2), (x + 2, y + 2)], rope2, 1.6)
    # 말뚝 둘
    for x, y in ((24, 236), (168, 240)):
        c.poly([(x - 6, y - 22), (x + 6, y - 24), (x + 5, y + 6), (x, y + 14), (x - 5, y + 6)], W1, ol=2.6, hi=.2)
        c.line([(x - 5, y - 13), (x + 5, y - 15)], rope, 3.4, ol=1.4)
    c.line([(28, 228), (44, 236)], rope, 3.2, ol=1.4)
    # 통나무 세 개를 묶은 삼발이
    c.line([(102, 232), (97, 128)], dark(W2, .2), 9, ol=3)                        # 뒤 다리
    for a, b in (((40, 252), (106, 126)), ((152, 252), (86, 126))):
        c.line([a, b], W1, 10, ol=3)
        c.line([(a[0] * .8 + b[0] * .2 - 2, a[1] * .8 + b[1] * .2), (a[0] * .35 + b[0] * .65 - 2, a[1] * .35 + b[1] * .65)], W3, 2)
    for x, y in ((106, 126), (86, 126), (97, 128)):
        c.ell(x, y, 5, 4, W3, ol=2, shade=0)
    for y in (144, 150, 156):                                                     # 묶은 밧줄
        c.line([(84, y + 2), (108, y - 2)], rope, 4.6, ol=1.8)
    # 매달린 올가미 · 방울
    c.line([(96, 160), (96, 190)], rope, 3.6, ol=1.6)
    c.line(arc(96, 204, 13, 15, -90, 270, 20), rope, 3.8, ol=1.6)
    c.ell(96, 190, 4, 4, rope2, ol=1.8, shade=0)
    c.line([(104, 158), (118, 176)], rope2, 1.8)
    c.ell(119, 181, 6.5, 6.5, GOLD, ol=2.2, hi=.3)
    c.line([(119, 181), (119, 187)], OL, 1.6)
    # 미끼 (떡)
    c.ell(96, 238, 9, 6, WHITE, ol=2.2)
    c.dot(96, 236, 2.4, PINK)
    # 경고 느낌표 팻말
    c.line([(160, 214), (160, 190)], W2, 4, ol=2)
    c.rect(148, 166, 172, 192, YEL, r=4, ol=2.6)
    c.line([(160, 172), (160, 181)], OL, 3.2)
    c.dot(160, 187, 1.9, OL)
    return c


def gourd():
    c = Cv(192, 272)
    G, G2 = C('f4c13a'), C('fbe08a')
    # 빛살
    for a in range(-150, -20, 22):
        r0, r1 = 30, 92
        aa, ab = math.radians(a - 6), math.radians(a + 6)
        c.poly([(96 + r0 * math.cos(aa), 196 + r0 * math.sin(aa)), (96 + r1 * math.cos(aa), 196 + r1 * math.sin(aa)), (96 + r1 * math.cos(ab), 196 + r1 * math.sin(ab)), (96 + r0 * math.cos(ab), 196 + r0 * math.sin(ab))], C('fff1a8', 210), ol=0, shade=0)
    # 뚜껑 반쪽 (뒤로 젖혀짐)
    lid = Cv(192, 272)
    lid.poly(arc(96, 150, 62, 50, 180, 360, 24) + arc(96, 150, 62, 14, 0, 180, 16), G, d=7, hi=.25)
    lid.ell(96, 150, 55, 10, C('fff3c4'), ol=2.4, shade=0)
    lid.poly([(90, 102), (88, 86), (98, 78), (104, 84), (99, 90), (102, 102)], GREEN, ol=2.6, sm=1)   # 꼭지
    lid.line(arc(70, 128, 16, 22, 200, 280, 8), G2, 3)
    c.stamp(lid, angle=22, dx=14, dy=-22)
    c.ell(96, 204, 66, 14, C('fff3c4'), ol=2.6, shade=0)                          # 자른 면
    # 넘치는 금화 · 보석
    for x, y in ((60, 192), (78, 184), (98, 180), (118, 186), (134, 194), (70, 200), (90, 196), (110, 198), (126, 202), (84, 172), (106, 170)):
        coin(c, x, y, 9)
    c.poly([(92, 150), (104, 150), (110, 160), (98, 174), (86, 160)], C('5fd0e6'), ol=2.4, hi=.3)                # 보석
    c.poly([(126, 166), (136, 164), (142, 174), (132, 184), (122, 176)], C('f0608a'), ol=2.4, hi=.3)
    c.ell(64, 178, 7, 7, WHITE, ol=2.2, hi=.3)
    # 아래 반쪽
    c.poly(arc(96, 204, 68, 56, 0, 180, 28), G, d=8, hi=.25)
    c.line(arc(96, 204, 68, 12, 0, 180, 20), OL, 3)
    c.line(arc(96, 206, 62, 12, 15, 165, 20), C('fff3c4'), 3)
    c.line(arc(84, 214, 40, 36, 110, 170, 8), G2, 4)
    for t in (-.5, 0, .5):
        c.line(arc(96 + t * 60, 204, 14, 54, 60, 120, 8), dark(G, .14), 1.6)
    # 덩굴 잎 · 받침 풀
    c.poly([(26, 252), (14, 236), (26, 226), (40, 232), (46, 250)], GREEN, ol=2.6, sm=1)
    c.line([(28, 250), (30, 236)], dark(GREEN, .2), 1.6)
    c.line(arc(160, 244, 9, 9, 180, 520, 20), GREEN, 3, ol=1.6)
    c.star(34, 150, 9)
    c.star(30, 110, 8)
    c.star(60, 108, 6)
    return c


def taegeuk(c, cx, cy, r):
    c.ell(cx, cy, r, r, RED, ol=0, shade=0)
    c.poly(arc(cx, cy, r, r, 0, 180, 20), BLUE, ol=0, shade=0)
    c.dot(cx - r / 2, cy, r / 2, RED)
    c.dot(cx + r / 2, cy, r / 2, BLUE)
    c.line(arc(cx, cy, r, r, 0, 360, 40), OL, 2.4)


def drum():
    c = Cv(192, 272)
    # 받침대
    for sx in (-1, 1):
        c.line([(96 + sx * 60, 258), (96 + sx * 46, 150)], W2, 9, ol=3)
        c.ell(96 + sx * 45, 146, 7, 7, GOLD, ol=2.4)
    c.rect(26, 248, 166, 262, W1, r=4, hi=.2)
    grain(c, 26, 248, 166, 262, 6, W2)
    c.line([(44, 226), (148, 226)], W2, 7, ol=2.6)
    # 북 몸통 (옆으로 살짝 보이는 붉은 통)
    c.ell(104, 150, 62, 64, C('c8402f'), d=6)
    c.ell(92, 150, 62, 64, C('a0652f'), d=5)
    # 북면
    c.ell(92, 150, 53, 55, CREAM, ol=2.6, shade=.12, d=6)
    taegeuk(c, 92, 150, 27)
    for i in range(12):                                                           # 금 못
        a = math.radians(i * 30 + 15)
        c.ell(92 + 57.5 * math.cos(a), 150 + 59.5 * math.sin(a), 3, 3, GOLD, ol=1.6, shade=0)
    # 북채 (붉은 술)
    for x0, y0, x1, y1 in ((22, 244, 62, 196), (170, 244, 136, 200)):
        c.line([(x0, y0), (x1, y1)], W3, 4.6, ol=2)
        c.ell(x1, y1, 6.5, 6.5, RED, ol=2.2, hi=.3)
    # 위 장식: 붉고 푸른 천
    c.line([(52, 92), (96, 78), (140, 92)], RED, 5, ol=2.2)
    c.poly([(48, 90), (58, 90), (60, 116), (53, 110), (46, 116)], BLUE, ol=2.4)
    c.poly([(134, 90), (144, 90), (146, 116), (139, 110), (132, 116)], BLUE, ol=2.4)
    c.ell(96, 78, 8, 8, GOLD, ol=2.4, hi=.3)
    return c


def flame(c, cx, yb, w, h):
    for col, k in ((C('f0642c'), 1), (C('ffa630'), .68), (C('ffe266'), .38)):
        ww, hh = w * k, h * k
        c.poly([(cx, yb - hh), (cx + ww * .22, yb - hh * .62), (cx + ww * .5, yb - hh * .72), (cx + ww * .46, yb - hh * .2), (cx + ww * .25, yb), (cx - ww * .25, yb), (cx - ww * .5, yb - hh * .22), (cx - ww * .44, yb - hh * .55), (cx - ww * .2, yb - hh * .45)],
               col, ol=2.6 if k == 1 else 0, sm=2, shade=0)


def beacon():
    c = Cv(192, 272)
    xl = lambda y: 50 + (262 - y) * .10
    xr = lambda y: 142 - (262 - y) * .10
    # 장작
    c.rect(132, 246, 176, 260, W1, r=6, hi=.2)
    c.ell(174, 253, 5, 7, W3, ol=2.2, shade=0)
    c.rect(138, 234, 172, 247, W2, r=6)
    flame(c, 96, 126, 66, 96)
    c.star(138, 62, 6, C('ffa630'))
    c.star(58, 84, 5, C('ffa630'))
    c.poly([(xl(132), 132), (xr(132), 132), (xr(262), 262), (xl(262), 262)], ST1, d=6, hi=.15, sm=0)
    bricks(c, xl, xr, 134, 262, 6, dark(ST1, .32), step=22)
    # 아궁이
    c.poly([(80, 262)] + arc(96, 232, 16, 18, 180, 360, 12) + [(112, 262)], C('3b2a22'), ol=2.6, shade=0)
    flame(c, 96, 261, 20, 24)
    # 위 테두리 (성가퀴)
    c.rect(54, 124, 138, 140, ST3, r=3, hi=.2)
    for x in (56, 78, 100, 122):
        c.rect(x, 110, x + 15, 127, ST3, r=2, ol=2.6, hi=.2)
    c.line([(58, 140), (134, 140)], dark(ST1, .4), 2)
    return c


def haetae():
    c = Cv(192, 272)
    H, H2, H3 = C('b9c9bd'), C('93a89b'), C('dfe9df')
    stone_block(c, 38, 228, 154, 262, col=ST1, rows=1, step=30, taper=4)
    c.rect(32, 216, 160, 232, ST3, r=4, hi=.2)
    # 꼬리
    c.line(arc(142, 190, 14, 16, 120, -150, 16), H, 9, ol=3)
    c.ell(140, 176, 9, 9, H3, ol=2.6)
    # 몸
    c.ell(96, 186, 42, 36, H, d=7, hi=.2)
    for x in (72, 106):                                                           # 앞발
        c.rect(x, 188, x + 16, 220, H, r=7, hi=.2)
        for i in (1, 2):
            c.line([(x + i * 5.3, 212), (x + i * 5.3, 218)], H2, 1.6)
    for sx in (-1, 1):                                                            # 뒷발
        c.ell(96 + sx * 38, 210, 12, 9, H, ol=2.6)
    # 갈기
    for i in range(11):
        a = math.radians(150 + i * 24)
        c.ell(96 + 42 * math.cos(a), 128 + 38 * math.sin(a), 13, 13, H2, ol=2.6, shade=.15)
    for sx in (-1, 1):                                                            # 귀
        c.poly([(96 + sx * 22, 98), (96 + sx * 38, 84), (96 + sx * 40, 106)], H, ol=2.6, sm=1)
    c.poly([(90, 92), (96, 70), (102, 92)], GOLD, ol=2.6, sm=1, hi=.3)            # 외뿔
    c.ell(96, 130, 38, 35, H, d=7, hi=.25)
    # 얼굴
    for sx in (-1, 1):
        c.ell(96 + sx * 16, 122, 8, 9, WHITE, ol=2.2, shade=0)
        c.dot(96 + sx * 15, 123, 4.4, OL)
        c.dot(96 + sx * 14, 121, 1.6, WHITE)
        c.line([(96 + sx * 8, 108), (96 + sx * 24, 105)], H2, 4, ol=1.4)
        c.dot(96 + sx * 27, 138, 5.5, C('f3a3a0', 170), ry=3.6)
    c.ell(96, 135, 6, 4.4, H2, ol=2.2, shade=0)                                   # 코
    c.poly(arc(96, 142, 19, 13, 0, 180, 14), C('8a3a34'), ol=2.4, shade=0)        # 웃는 입
    for x in (84, 92, 100):
        c.rect(x, 143, x + 7, 149, WHITE, r=1.5, ol=1.6, shade=0)
    # 방울 목걸이
    c.line(arc(96, 160, 30, 9, 10, 170, 14), RED, 4.4, ol=1.8)
    c.ell(96, 172, 8, 8, GOLD, ol=2.4, hi=.3)
    c.line([(96, 172), (96, 178)], OL, 1.8)
    # 몸 소용돌이 무늬
    for sx in (-1, 1):
        c.line(arc(96 + sx * 30, 186, 6, 6, 0, 300, 12), H2, 2)
    return c


def leaf5(c, cx, cy, r, col):
    for a in (-150, -120, -90, -60, -30):
        x, y = cx + r * math.cos(math.radians(a)), cy + r * .8 * math.sin(math.radians(a))
        c.ell((cx + x) / 2, (cy + y) / 2, r * .56, r * .26, col, rot=a, ol=2.2, shade=.14, d=1.5)
        c.line([(cx, cy), (x, y)], dark(col, .2), 1.2)


def ginseng_plant(c, x, yb, h, r=17):
    c.line([(x, yb), (x - 1, yb - h)], C('4f9a3e'), 4.4, ol=2)
    leaf5(c, x - 1, yb - h * .55, r, GREEN)
    for dx, dy in ((-5, 2), (5, 2), (0, -3), (-3, -8), (4, -7), (0, 6)):
        c.ell(x - 1 + dx * 1.3, yb - h - 5 + dy * 1.3, 5.2, 5.2, RED, ol=1.8, hi=.3, d=1)


def ginseng_bed():
    c = Cv(192, 272)
    ginseng_plant(c, 54, 226, 74, 27)
    ginseng_plant(c, 140, 226, 68, 26)
    ginseng_plant(c, 97, 222, 104, 32)
    # 흙
    c.ell(96, 228, 70, 20, C('8a5a3a'), d=4)
    for x, y in ((60, 226), (120, 230), (96, 222), (140, 224)):
        c.dot(x, y, 2.2, C('6b4329'))
    # 흙 밖으로 나온 삼 뿌리
    for x in (66, 122):
        c.poly([(x - 11, 236), (x - 9, 219), (x, 214), (x + 9, 219), (x + 11, 236)], C('f3e2b8'), ol=2.4, sm=1, hi=.2)
        for y in (222, 227):
            c.line([(x - 6, y), (x + 6, y)], C('d2b57e'), 1.4)
    # 돌 화단 (앞 테두리)
    for i, (x, w) in enumerate(((22, 30), (50, 34), (82, 30), (110, 34), (142, 28))):
        c.rect(x, 232 + (i % 2) * 2, x + w, 262, ST1 if i % 2 else ST3, r=9, hi=.2)
    for sx, x in ((-1, 20), (1, 172)):
        c.ell(x, 232, 10, 12, ST2, ol=2.8)
    c.poly([(150, 262), (156, 250), (162, 262)], GREEN, ol=2, shade=0)
    c.star(150, 150, 7)
    c.star(40, 170, 5)
    return c


def scallop(c, cx, yb, r, col, ribs=6, cols=None):
    """세워 둔 부채 모양 조개. yb = 아래 꼭지"""
    pts = [(cx - r * .22, yb), (cx - r * .34, yb - r * .12)]
    n = ribs
    for i in range(n + 1):
        a = math.radians(200 + i * 140 / n)
        pts.append((cx + r * math.cos(a), yb - r * .18 + r * 1.0 * math.sin(a) * 1.0))
        if i < n:
            am = math.radians(200 + (i + .5) * 140 / n)
            pts.append((cx + r * 1.07 * math.cos(am), yb - r * .18 + r * 1.07 * math.sin(am)))
    pts += [(cx + r * .34, yb - r * .12), (cx + r * .22, yb)]
    c.poly(pts, col, sm=1, hi=.25, d=3)
    if cols:                                                                      # 부채살마다 다른 색 (무지개 조개)
        for i in range(n):
            a0, a1 = 200 + i * 140 / n, 200 + (i + 1) * 140 / n
            c.poly([(cx, yb - r * .14)] + arc(cx, yb - r * .18, r * .95, r * .95, a0, a1, 4), cols[i], ol=0, shade=0)
        c.poly(pts, (0, 0, 0, 0), sm=1, shade=0)
    for i in range(1, n):
        a = math.radians(200 + i * 140 / n)
        c.line([(cx + r * .1 * math.cos(a), yb - r * .14), (cx + r * .86 * math.cos(a), yb - r * .18 + r * .86 * math.sin(a))], dark(col, .22), 1.6)


def coral(c, x, yb, h, col, flip=False):
    s = -1 if flip else 1
    for pts in ([(x, yb), (x - s * 2, yb - h * .5), (x + s * 4, yb - h)], [(x - s * 1, yb - h * .35), (x - s * 14, yb - h * .62), (x - s * 13, yb - h * .86)], [(x, yb - h * .5), (x + s * 14, yb - h * .66), (x + s * 17, yb - h * .9)]):
        c.line(pts, col, 6.4, ol=2.6)
    for px, py in ((x + s * 4, yb - h), (x - s * 13, yb - h * .86), (x + s * 17, yb - h * .9)):
        c.dot(px - 1, py, 1.6, lite(col, .6))


def pearl(c, x, y, r, col=None):
    col = col or C('fdf3f6')
    c.ell(x, y, r, r, col, ol=2.4, shade=.25, d=r * .3)
    c.dot(x - r * .3, y - r * .35, r * .28, C('ffffff'))


def shell_tower():
    c = Cv(192, 272)
    coral(c, 34, 256, 62, C('ef6a6a'))
    coral(c, 160, 256, 54, TEAL, flip=True)
    # 바위 받침
    c.poly([(30, 262), (36, 242), (64, 232), (128, 232), (156, 242), (162, 262)], C('8fb7c4'), sm=2, d=5, hi=.2)
    for x, y in ((54, 250), (140, 252), (100, 256)):
        c.dot(x, y, 2.4, C('6c97a6'))
    # 세 층
    scallop(c, 96, 240, 58, C('f7a8bd'), 7)
    pearl(c, 60, 236, 8)
    pearl(c, 132, 236, 8)
    c.rect(72, 168, 120, 180, C('ffe9a8'), r=5, ol=2.6)
    scallop(c, 96, 174, 44, C('bfa2ea'), 6)
    pearl(c, 70, 170, 6.5)
    pearl(c, 122, 170, 6.5)
    c.rect(80, 120, 112, 130, C('ffe9a8'), r=5, ol=2.6)
    scallop(c, 96, 126, 31, C('9bd9e8'), 5)
    # 꼭대기 큰 진주 + 빛
    pearl(c, 96, 78, 15, C('fff6d8'))
    c.star(124, 60, 9)
    c.star(66, 96, 6)
    c.star(150, 150, 6, C('ffffff'))
    # 발치 조개 · 불가사리
    c.star(146, 252, 10, C('ffb25a'), n=5, inner=.5, rot=12)
    scallop(c, 50, 262, 14, C('ffe9a8'), 4)
    return c


def fest_lantern():
    c = Cv(192, 272)
    stone_block(c, 70, 244, 122, 262, col=ST1, rows=1, step=18, taper=4)
    # 등 줄 (기둥 꼭대기 → 양옆 말뚝)
    for sx in (-1, 1):
        c.line([(96, 44), (96 + sx * 46, 120), (96 + sx * 80, 206)], C('8a5a3a'), 2.2)
        c.line([(96 + sx * 82, 262), (96 + sx * 80, 204)], W2, 5, ol=2.2)
    c.rect(91, 40, 101, 250, W1, r=3, hi=.25)                                     # 기둥
    c.rect(89, 150, 103, 157, RED, ol=2.2, shade=0)
    c.rect(89, 200, 103, 207, BLUE, ol=2.2, shade=0)
    for y, hw in ((62, 56), (112, 40)):                                           # 가로대
        c.rect(96 - hw, y - 4, 96 + hw, y + 4, W2, r=3, ol=2.6)
    cols = [RED, YEL, BLUE, GREEN, PINK, PURPLE]
    spots = [(44, 92, 0), (148, 92, 2), (70, 96, 1), (122, 96, 3), (60, 142, 4), (132, 142, 5), (30, 176, 3), (162, 176, 0), (96, 20, 1)]
    for x, y, k in spots[:8]:
        yy = 66 if y < 100 else (116 if y < 150 else y - 22)
        if y < 150:
            c.line([(x, yy), (x, y - 12)], C('8a5a3a'), 1.8)
        lantern(c, x, y + 2, 29, 31, cols[k])
    c.ell(96, 36, 9, 9, GOLD, ol=2.6, hi=.3)                                      # 꼭대기 금 구슬
    c.star(96, 16, 9)
    # 오색 리본
    for i, col in enumerate((RED, BLUE, YEL)):
        c.line([(100, 46), (112 + i * 6, 54 + i * 3), (118 + i * 6, 70 + i * 5)], col, 3.2, ol=1.4)
    return c


def fest_kite():
    c = Cv(192, 272)
    stone_block(c, 66, 246, 118, 262, col=ST1, rows=1, step=18, taper=4)
    c.rect(87, 110, 97, 252, W1, r=3, hi=.25)                                     # 장대
    c.rect(85, 196, 99, 203, RED, ol=2.2, shade=0)
    # 얼레 (실패)
    c.line([(120, 262), (140, 222)], W2, 4, ol=2)
    c.rect(118, 232, 150, 256, W3, r=3, ol=2.6)
    for x in (126, 134, 142):
        c.line([(x, 234), (x, 254)], WHITE, 2.4)
    c.line([(134, 232), (120, 190), (100, 150)], C('fff8ea'), 1.6)                # 연줄
    # 방패연
    k = Cv(192, 272)
    x0, y0, x1, y1 = 40, 22, 148, 158
    k.rect(x0, y0, x1, y1, WHITE, r=3, d=5, shade=.14)
    k.rect(x0, y0, x1, y0 + 30, RED, ol=0, shade=0)                               # 이마
    k.rect(x0, y1 - 44, x0 + 36, y1, BLUE, ol=0, shade=0)                         # 아래 삼색
    k.rect(x0 + 36, y1 - 44, x0 + 72, y1, YEL, ol=0, shade=0)
    k.rect(x0 + 72, y1 - 44, x1, y1, GREEN, ol=0, shade=0)
    k.line([(x0, y0 + 30), (x1, y0 + 30)], OL, 2.2)
    k.line([(x0, y1 - 44), (x1, y1 - 44)], OL, 2.2)
    for sp in ([(x0 + 2, y0 + 2), (x1 - 2, y1 - 2)], [(x1 - 2, y0 + 2), (x0 + 2, y1 - 2)], [(94, y0), (94, y1)]):
        k.line(sp, C('b98a4e'), 2.4)                                              # 대나무 살
    k.ell(94, 84, 17, 17, C('6fc3ea'), ol=2.6, shade=0)                           # 방구멍 (하늘이 비친다)
    k.dot(88, 78, 5, C('c9ecfa'))
    k.ell(94, 37, 9, 9, YEL, ol=2.2, shade=0)                                     # 이마의 해
    k.rect(x0, y0, x1, y1, (0, 0, 0, 0), r=3, shade=0)
    k.line([(x0 + 8, y1), (x0 + 2, y1 + 22)], RED, 3.4, ol=1.4)                   # 발 (꼬리 술)
    k.line([(x1 - 8, y1), (x1 - 2, y1 + 22)], BLUE, 3.4, ol=1.4)
    c.stamp(k, angle=-7, dx=2, dy=-4)
    c.star(160, 40, 7)
    return c


def hahoe(c, cx, cy, s=1.0, kind='yangban'):
    """하회탈. yangban 양반(나무색 · 웃는 초승달 눈 · 따로 달린 턱) · bune 부네(흰 얼굴 · 연지곤지)"""
    if kind == 'yangban':
        F, F2 = C('c98a4b'), C('8f5a2c')
        c.poly([(cx - 13 * s, cy + 15 * s), (cx + 13 * s, cy + 15 * s), (cx + 9 * s, cy + 31 * s), (cx - 9 * s, cy + 31 * s)], F, sm=1, ol=2.4, d=2)      # 턱
        c.poly([(cx - 20 * s, cy - 20 * s), (cx + 20 * s, cy - 20 * s), (cx + 23 * s, cy), (cx + 15 * s, cy + 17 * s), (cx - 15 * s, cy + 17 * s), (cx - 23 * s, cy)], F, sm=2, ol=2.6, hi=.25, d=2.5)
        for sx in (-1, 1):
            c.line(arc(cx + sx * 10 * s, cy - 3 * s, 7 * s, 6 * s, 200, 340, 8), OL, 2.6 * s)
            c.line(arc(cx + sx * 10 * s, cy - 11 * s, 8 * s, 4 * s, 200, 340, 8), F2, 1.8 * s)
            c.line(arc(cx + sx * 16 * s, cy + 4 * s, 5 * s, 5 * s, 20 if sx > 0 else 100, 80 if sx > 0 else 160, 5), F2, 1.6 * s)
        c.poly([(cx - 3 * s, cy - 6 * s), (cx + 3 * s, cy - 6 * s), (cx + 6 * s, cy + 7 * s), (cx - 6 * s, cy + 7 * s)], lite(F, .2), sm=1, ol=2, d=1.5)   # 큰 코
        c.poly(arc(cx, cy + 10 * s, 10 * s, 6 * s, 0, 180, 10), C('5a2c22'), ol=2, shade=0)
    else:
        c.ell(cx, cy - 14 * s, 23 * s, 16 * s, C('2e2a33'), ol=2.6, shade=.1)                       # 머리
        for sx in (-1, 1):
            c.ell(cx + sx * 21 * s, cy - 2 * s, 7 * s, 9 * s, C('2e2a33'), ol=2.4, shade=0)
        c.ell(cx, cy + 3 * s, 19 * s, 24 * s, WHITE, ol=2.6, hi=.2, d=2.5)
        for sx in (-1, 1):
            c.line(arc(cx + sx * 8 * s, cy - 1 * s, 6 * s, 4 * s, 20, 160, 8), OL, 2.2 * s)
            c.dot(cx + sx * 11 * s, cy + 9 * s, 3.6 * s, RED)
        c.dot(cx, cy - 11 * s, 3 * s, RED)
        c.ell(cx, cy + 16 * s, 4 * s, 2.6 * s, RED, ol=1.6, shade=0)
        c.line([(cx, cy + 2 * s), (cx - 2 * s, cy + 9 * s), (cx + 1 * s, cy + 9 * s)], C('d8b79a'), 1.6 * s)


def fest_mask():
    c = Cv(192, 272)
    # 뒤 천
    c.rect(34, 128, 158, 226, CREAM, ol=2.6, shade=.12, d=5)
    for x in (66, 96, 126):
        c.line([(x, 150), (x, 224)], C('ead9ad'), 2)
    # 기둥 · 들보
    for x in (26, 156):
        c.rect(x, 112, x + 10, 232, C('c8523c'), r=2, ol=2.8)
    roof(c, 96, 84, 116, 70, 176, 'tile', lines=7)
    # 오색 드림
    for i in range(10):
        x = 36 + i * 12
        c.poly([(x, 118), (x + 12, 118), (x + 12, 134), (x + 6, 142), (x, 134)], FIVE[i % 5], ol=2.2, shade=.12, d=2)
    # 탈 두 개
    hahoe(c, 70, 174, 1.1, 'yangban')
    hahoe(c, 124, 176, 1.05, 'bune')
    # 무대 마루
    c.rect(16, 226, 176, 240, W3, r=3, hi=.25)
    c.rect(22, 240, 170, 262, W1, r=2)
    grain(c, 22, 240, 170, 262, 8, W2)
    c.rect(86, 244, 106, 262, W2, r=2, ol=2.4)                                    # 계단
    c.line([(88, 253), (104, 253)], W3, 2)
    # 작은 북
    c.ell(150, 220, 12, 10, C('c8402f'), ol=2.4)
    c.ell(150, 217, 12, 6, CREAM, ol=2.2, shade=0)
    c.line([(140, 208), (152, 216)], W3, 3, ol=1.4)
    return c


def fest_arch():
    c = Cv(192, 272)
    path = [(28, 258), (28, 150)] + arc(96, 150, 68, 86, 180, 360, 24) + [(164, 258)]
    # 뒤로 늘어진 긴 천
    for i, t in enumerate((.18, .34, .5, .66, .82)):
        p = arc(96, 150, 68, 86, 180 + 180 * t, 180 + 180 * t, 1)[0]
        ln = 96 + (i % 2) * 22 - abs(i - 2) * 6
        col = FIVE[i]
        c.poly([(p[0] - 9, p[1]), (p[0] + 9, p[1]), (p[0] + 11, p[1] + ln * .5), (p[0] + 8, p[1] + ln), (p[0], p[1] + ln - 9), (p[0] - 8, p[1] + ln), (p[0] - 11, p[1] + ln * .5)], col, ol=2.6, d=3, hi=.2)
        c.line([(p[0] - 3, p[1] + 10), (p[0] - 4, p[1] + ln * .7)], lite(col, .45) if col != WHITE else C('e6dcc4'), 1.8)
    c.line(path, W1, 12, ol=3)                                                    # 아치
    c.line([(32, 250), (32, 152)] + arc(96, 150, 64, 82, 180, 262, 10), W3, 2.4)
    # 아치를 감은 오색 띠
    n = 15
    for i in range(n):
        t = i / (n - 1)
        if t < .2:
            x, y, ang = 28, 250 - t / .2 * 96, 90
        elif t > .8:
            x, y, ang = 164, 154 + (t - .8) / .2 * 96, 90
        else:
            a = 180 + (t - .2) / .6 * 180
            x, y = arc(96, 150, 68, 86, a, a, 1)[0]
            ang = a + 90
        dx, dy = 8.5 * math.cos(math.radians(ang + 60)), 8.5 * math.sin(math.radians(ang + 60))
        c.line([(x - dx, y - dy), (x + dx, y + dy)], FIVE[i % 5], 5.4, ol=1.8)
    # 가운데 꽃 매듭
    for a in range(0, 360, 60):
        c.ell(96 + 11 * math.cos(math.radians(a)), 64 + 11 * math.sin(math.radians(a)), 8, 8, RED if a % 120 else YEL, ol=2.2, shade=.12, d=1.5)
    c.ell(96, 64, 7, 7, GOLD, ol=2.4, hi=.3)
    for x in (28, 164):                                                           # 주춧돌
        c.rect(x - 13, 250, x + 13, 262, ST1, r=4, hi=.2)
    c.star(150, 46, 7)
    c.star(44, 60, 5)
    return c


# ───────── B. 손님 얼굴 192×192 ─────────

def shoulders(c, cloth, git=WHITE, tie=None, skin=SKIN):
    c.rect(82, 118, 110, 146, dark(skin, .12), r=6, ol=3)
    c.poly([(20, 200), (26, 160), (56, 138), (96, 132), (136, 138), (166, 160), (172, 200)], cloth, sm=2, d=7, hi=.15)
    if git:
        c.poly([(118, 134), (108, 130), (84, 164), (92, 172)], git, ol=2.6, shade=.1, d=2)
        c.poly([(74, 134), (84, 130), (110, 168), (101, 176)], git, ol=2.6, shade=.1, d=2)
    if tie:                                                                       # 고름
        c.poly([(100, 170), (108, 166), (122, 200), (108, 200)], tie, ol=2.6, d=2)
        c.poly([(100, 170), (94, 166), (82, 196), (92, 200)], tie, ol=2.6, d=2)
        c.ell(101, 169, 6, 5, tie, ol=2.4)


def head(c, cy=86, skin=SKIN, ears=True, rx=48, ry=45):
    if ears:
        for sx in (-1, 1):
            c.ell(96 + sx * (rx - 1), cy + 6, 8, 10, skin, ol=3, d=2)
    c.ell(96, cy, rx, ry, skin, d=8, ol=3, shade=.18, hi=.0)


def face(c, cy=86, eyes='dot', mouth='smile', brow=None, blush=True, ink=OL):
    ey = cy + 8
    for sx in (-1, 1):
        x = 96 + sx * 20
        if eyes == 'dot':
            c.dot(x, ey, 6, ink, ry=8)
            c.dot(x - 2, ey - 3, 2.4, C('ffffff'))
        elif eyes == 'big':
            c.dot(x, ey, 8, ink, ry=10)
            c.dot(x - 2.5, ey - 4, 3.2, C('ffffff'))
            c.dot(x + 3, ey + 4, 1.6, C('ffffff'))
        elif eyes == 'happy':
            c.line(arc(x, ey + 4, 8, 8, 205, 335, 10), ink, 3.4)
        elif eyes == 'sly':
            c.line([(x - sx * 9, ey + 3), (x - sx * 2, ey - 1), (x + sx * 8, ey - 5), (x + sx * 13, ey - 9)], ink, 3.4)
            c.line([(x - sx * 6, ey + 4), (x + sx * 4, ey + 2)], ink, 2.2)
            c.line([(x + sx * 9, ey - 2), (x + sx * 15, ey - 5)], C('e0503f'), 2.6)
        if brow == 'worry':
            c.line([(x - sx * 8, ey - 20), (x + sx * 8, ey - 15)], ink, 3)
        elif brow == 'thick':
            c.line([(x - sx * 9, ey - 13), (x + sx * 9, ey - 18)], ink, 5)
        elif brow == 'soft':
            c.line(arc(x, ey - 13, 9, 4, 200, 340, 8), ink, 2.6)
        elif brow == 'white':
            c.line(arc(x, ey - 13, 10, 5, 195, 345, 8), WHITE, 6, ol=1.6)
        if blush:
            c.dot(96 + sx * 31, cy + 22, 8, C('ff8f86', 150), ry=5)
    my = cy + 24
    if mouth == 'smile':
        c.line(arc(96, my - 3, 9, 7, 20, 160, 10), ink, 3)
    elif mouth == 'open':
        c.poly(arc(96, my - 2, 11, 11, 0, 180, 12), C('8a3a34'), ol=2.6, shade=0)
        c.dot(96, my + 5, 5, C('f08a8a'), ry=3)
    elif mouth == 'o':
        c.ell(96, my + 1, 4.5, 5.5, C('8a3a34'), ol=2.4, shade=0)
    elif mouth == 'grin':
        c.poly([(80, my - 4)] + arc(96, my - 3, 16, 12, 0, 180, 12), C('8a3a34'), ol=2.6, shade=0)
        c.rect(84, my - 3, 108, my + 2, WHITE, r=1.5, ol=1.6, shade=0)
    elif mouth == 'cat':
        c.line(arc(91, my - 4, 5, 5, 10, 170, 8), ink, 2.8)
        c.line(arc(101, my - 4, 5, 5, 10, 170, 8), ink, 2.8)


def g_dokkaebi():
    c = Cv(192, 192)
    K = C('6fcfc0')
    # 봇짐 (등짐)
    c.rect(118, 70, 184, 176, W1, r=8, d=5, hi=.2)
    c.line([(124, 104), (178, 104)], W2, 3)
    c.line([(124, 138), (178, 138)], W2, 3)
    c.ell(152, 62, 26, 20, PURPLE, ol=3, d=4, hi=.2)                              # 보따리
    c.poly([(146, 44), (140, 30), (152, 38), (162, 28), (158, 46)], PURPLE, ol=2.6, sm=1)
    c.ell(168, 92, 9, 11, GOLD, ol=2.6, hi=.3)                                    # 매단 호리병 · 방울
    c.line([(150, 150), (176, 150)], RED, 4, ol=1.6)
    shoulders(c, C('f0b84a'), git=None, skin=K)
    for x, y, a in ((40, 172, 20), (64, 160, -10), (132, 166, 15), (150, 180, -20), (96, 176, 0)):     # 호피 무늬
        c.ell(x, y, 8, 3.2, C('7a4a22'), rot=a, ol=0, shade=0)
    c.line([(122, 140), (150, 196)], W2, 7, ol=2.6)                               # 멜빵
    # 머리털
    for x, y, r in ((52, 56, 20), (76, 40, 20), (116, 40, 20), (140, 56, 20), (46, 84, 15), (146, 84, 15)):
        c.ell(x, y, r, r, C('4b3f72'), ol=3, d=4)
    head(c, 88, K)
    for x, y, r in ((66, 52, 15), (126, 52, 15)):
        c.ell(x, y, r, r - 3, C('4b3f72'), ol=3, d=3)
    c.poly([(80, 54), (96, 6), (112, 54)], YEL, ol=3, sm=1, hi=.3, d=3)           # 외뿔
    c.line([(88, 42), (104, 42)], dark(YEL, .3), 2)
    c.line([(91, 30), (101, 30)], dark(YEL, .3), 2)
    face(c, 88, eyes='dot', mouth='grin', brow='thick')
    c.poly([(86, 109), (92, 109), (89, 119)], WHITE, ol=1.8, shade=0)             # 송곳니
    c.dot(96, 104, 3.4, dark(K, .3), ry=2.4)
    return c


def g_child():
    c = Cv(192, 192)
    H = C('3a2c28')
    shoulders(c, C('ffd95a'), git=WHITE, tie=RED)
    for i, col in enumerate((RED, BLUE, GREEN, PINK)):                            # 색동 소매
        for sx in (-1, 1):
            c.line([(96 + sx * (58 + i * 6), 150 + i * 6), (96 + sx * (50 + i * 6), 196)], col, 5)
    c.poly([(20, 200), (26, 160), (56, 138), (96, 132), (136, 138), (166, 160), (172, 200)], (0, 0, 0, 0), sm=2, shade=0)
    c.ell(96, 26, 13, 12, H, ol=3)                                                # 꼭지 머리
    c.rect(90, 34, 102, 42, RED, r=2, ol=2.2)
    c.ell(96, 80, 53, 49, H, ol=3, d=5)
    head(c, 90, SKIN, rx=47, ry=42)
    c.poly([(50, 80), (56, 52), (96, 44), (136, 52), (142, 80), (126, 66), (110, 72), (96, 62), (80, 72), (64, 66)], H, ol=3, sm=1, d=3)   # 앞머리
    face(c, 90, eyes='big', mouth='o', brow='worry')
    c.poly([(126, 106), (131, 118), (126, 124), (121, 118)], C('7fd0f5'), ol=2, sm=1, shade=0)       # 눈물
    return c


def g_yeot():
    c = Cv(192, 192)
    H = C('3a2c28')
    # 큰 엿가위 (오른쪽 위로 든)
    for a, b in (((150, 150), (176, 30)), ((170, 150), (146, 34))):
        c.line([a, b], C('8b929c'), 7, ol=2.8)
        c.line([(a[0] * .3 + b[0] * .7 + 1, a[1] * .3 + b[1] * .7), (b[0] + 1, b[1] + 6)], C('c9ced6'), 2)
    c.ell(160, 98, 4.5, 4.5, C('4a4f58'), ol=2, shade=0)
    for x in (148, 172):
        c.line(arc(x, 162, 9, 11, 0, 360, 16), C('3a3d44'), 5, ol=2.4)
    shoulders(c, WHITE, git=C('e6dcc4'))
    c.poly([(20, 200), (26, 160), (50, 140), (66, 200)], C('a0652f'), sm=1, d=3)   # 조끼
    c.poly([(172, 200), (166, 160), (142, 140), (126, 200)], C('a0652f'), sm=1, d=3)
    c.ell(96, 76, 52, 46, H, ol=3, d=5)
    head(c, 88, SKIN2)
    c.poly([(52, 76), (60, 52), (96, 46), (132, 52), (140, 76), (118, 62), (96, 66), (74, 62)], H, ol=3, sm=1, d=3)
    c.poly([(46, 62), (96, 50), (146, 62), (146, 74), (96, 62), (46, 74)], WHITE, ol=3, sm=1, d=2)        # 머리띠
    c.poly([(140, 64), (158, 52), (160, 64), (150, 70), (162, 80), (148, 80)], WHITE, ol=2.6, d=2)       # 매듭
    face(c, 88, eyes='happy', mouth='open', brow='soft')
    # 엿판 (목에 건 나무판)
    c.line([(40, 150), (60, 130)], C('8a5a3a'), 3.4, ol=1.6)
    c.line([(152, 150), (132, 130)], C('8a5a3a'), 3.4, ol=1.6)
    c.rect(22, 148, 170, 188, W1, r=5, d=4, hi=.2)
    c.rect(30, 154, 162, 196, W3, r=3, ol=2.6, shade=.1)
    for i in range(6):
        x = 38 + i * 20
        c.rect(x, 160, x + 15, 192, CREAM if i % 2 else WHITE, r=5, ol=2.4, hi=.2, d=2)
        c.line([(x + 4, 168), (x + 11, 172)], C('ead9ad'), 1.6)
    return c


def g_monk():
    c = Cv(192, 192)
    shoulders(c, C('9aa0a8'), git=C('e6e2d8'))
    c.poly([(60, 138), (84, 132), (150, 200), (112, 200)], C('b0683a'), ol=3, d=4, hi=.15)             # 가사
    head(c, 100, SKIN, rx=46, ry=43)
    face(c, 100, eyes='happy', mouth='smile', brow='soft')
    # 염주
    for i in range(11):
        a = math.radians(20 + i * 14)
        c.ell(96 + 40 * math.cos(a), 140 + 26 * math.sin(a), 5, 5, C('7a4a2a'), ol=2, hi=.3, d=1.2)
    # 삿갓
    hat = [(96, 6), (186, 76), (176, 88), (96, 80), (16, 88), (6, 76)]
    c.poly(hat, C('e8c477'), sm=1, d=6, hi=.2)
    for t in (-.75, -.5, -.25, 0, .25, .5, .75):
        c.line([(96 + t * 10, 16), (96 + t * 104, 80 + abs(t) * 4)], C('c59a48'), 1.8)
    for k in (.35, .62, .86):
        c.line([(96 - 88 * k, 10 + 70 * k), (96, 10 + 66 * k), (96 + 88 * k, 10 + 70 * k)], C('c59a48'), 1.8)
    c.ell(96, 10, 6, 5, C('c59a48'), ol=2.4)
    c.line([(54, 86), (60, 124), (80, 142)], C('8a5a3a'), 2.4)                    # 갓끈
    c.line([(138, 86), (132, 124), (112, 142)], C('8a5a3a'), 2.4)
    return c


def g_singer():
    c = Cv(192, 192)
    H = C('2e2630')
    c.ell(96, 30, 22, 16, H, ol=3, d=3)                                           # 쪽머리 (올린 머리)
    c.line([(66, 28), (128, 22)], C('5fd0b0'), 4.4, ol=1.8)                       # 비녀
    c.ell(130, 22, 5, 5, RED, ol=2)
    shoulders(c, C('f7a8bd'), git=WHITE, tie=C('8d4fb5'))
    c.ell(96, 78, 52, 47, H, ol=3, d=5)
    head(c, 88, SKIN)
    c.poly([(50, 84), (56, 54), (96, 42), (136, 54), (142, 84), (126, 62), (96, 50), (66, 62)], H, ol=3, sm=1, d=3)   # 가르마
    c.line([(96, 46), (96, 58)], C('5a4a5e'), 2)
    face(c, 88, eyes='happy', mouth='open', brow='soft')
    # 부채
    fx, fy = 150, 176
    fan = [(fx, fy)] + arc(fx, fy, 62, 62, 196, 286, 14)
    c.poly(fan, WHITE, ol=3, d=4, shade=.12)
    for i in range(1, 7):
        a = math.radians(196 + i * 90 / 7)
        c.line([(fx + 14 * math.cos(a), fy + 14 * math.sin(a)), (fx + 60 * math.cos(a), fy + 60 * math.sin(a))], C('d9c9a0'), 1.6)
    c.line(arc(fx, fy, 50, 50, 199, 283, 12), RED, 4)
    for a, col in ((222, PINK), (250, PINK)):
        x, y = fx + 34 * math.cos(math.radians(a)), fy + 34 * math.sin(math.radians(a))
        for k in range(5):
            c.dot(x + 5 * math.cos(k * 1.257), y + 5 * math.sin(k * 1.257), 3.4, col)
        c.dot(x, y, 2.4, YEL)
    c.ell(fx - 4, fy - 6, 9, 8, SKIN, ol=2.6, d=2)                                # 손
    # 음표
    c.line([(30, 60), (30, 36), (44, 32), (44, 40)], OL, 3.4)
    c.ell(25, 61, 6.5, 5, OL, ol=0, shade=0, rot=-20)
    c.star(22, 96, 6, YEL)
    return c


def g_traveler():
    c = Cv(192, 192)
    K = C('2f2d36')
    # 괴나리봇짐 (어깨 뒤 막대 + 보따리)
    c.line([(60, 190), (20, 78)], W2, 6, ol=2.6)
    c.ell(26, 86, 24, 21, C('3f6fb5'), ol=3, d=4, hi=.2)
    c.poly([(18, 68), (10, 52), (24, 60), (36, 50), (34, 68)], C('3f6fb5'), ol=2.6, sm=1)
    c.line([(14, 92), (38, 80)], C('2f5590'), 2)
    shoulders(c, C('bfe0ee'), git=WHITE, tie=C('3f6fb5'))
    c.ell(96, 84, 50, 44, C('3a2c28'), ol=3, d=4)
    head(c, 98, SKIN, rx=46, ry=42)
    face(c, 98, eyes='dot', mouth='smile', brow='soft')
    c.line([(84, 118), (96, 115), (108, 118)], C('3a2c28'), 3)                    # 콧수염
    # 갓
    c.rect(68, 60, 124, 68, C('3a2c28'), ol=0, shade=0)                           # 망건
    c.poly([(70, 62), (74, 8), (118, 8), (122, 62)], K, sm=1, d=5, hi=.3)
    c.line([(79, 18), (77, 54)], C('5a5866'), 2.4)
    c.ell(96, 64, 84, 13, K, ol=3, d=3, hi=.3, shade=.1)
    c.line(arc(96, 62, 70, 7, 200, 340, 14), C('5a5866'), 2)
    c.rect(71, 52, 121, 60, C('1f1d24'), ol=0, shade=0)
    # 갓끈 (얼굴 옆으로 늘어진 구슬 끈)
    for sx in (-1, 1):
        for i in range(6):
            t = i / 5
            c.ell(96 + sx * (53 - t * t * 16), 80 + t * 58, 3.4, 3.4, C('e9b44c') if i % 2 else C('c8402f'), ol=1.6, shade=0)
    return c


def g_carpenter():
    c = Cv(192, 192)
    # 톱 (오른쪽에 세워 든)
    c.poly([(140, 30), (176, 22), (172, 150), (150, 150)], C('c9ced6'), ol=3, d=3, hi=.3)
    for i in range(9):
        y = 34 + i * 12.5
        c.poly([(141 + i * 1.1, y), (133 + i * 1.1, y + 6), (142 + i * 1.1, y + 12)], C('c9ced6'), ol=2, shade=0)
    c.line([(166, 40), (163, 132)], C('8b929c'), 2)
    c.rect(144, 144, 180, 186, W1, r=8, d=3, hi=.2)
    c.rect(154, 154, 170, 176, C('6b4329'), r=5, ol=2.4, shade=0)
    shoulders(c, C('b98a5e'), git=C('efe3c8'))
    c.line([(40, 150), (48, 200)], C('8a6a44'), 3)
    head(c, 88, SKIN2)
    for x, y, r in ((50, 96, 13), (142, 96, 13), (48, 76, 11), (144, 76, 11)):    # 옆 흰머리
        c.ell(x, y, r, r, WHITE, ol=2.8, d=2)
    face(c, 88, eyes='happy', mouth=None, brow='white')
    for sx in (-1, 1):                                                            # 주름
        c.line(arc(96 + sx * 37, 98, 5, 6, 30 if sx > 0 else 90, 90 if sx > 0 else 150, 5), C('c99866'), 1.8)
    # 흰 수염
    c.poly([(60, 110), (76, 116), (96, 112), (116, 116), (132, 110), (128, 136), (112, 152), (96, 160), (80, 152), (64, 136)], WHITE, ol=3, sm=2, d=4, shade=.16)
    c.poly(arc(96, 118, 9, 7, 0, 180, 10), C('8a3a34'), ol=2.4, shade=0)
    c.line([(84, 138), (88, 148)], C('d9d2c0'), 1.8)
    c.line([(106, 138), (103, 148)], C('d9d2c0'), 1.8)
    c.dot(96, 106, 4.4, C('e2a878'), ry=3.4)
    # 머리띠
    c.poly([(48, 56), (96, 44), (144, 56), (144, 70), (96, 58), (48, 70)], C('3f6fb5'), ol=3, sm=1, d=2, hi=.2)
    c.poly([(48, 58), (30, 48), (30, 62), (40, 66), (28, 78), (44, 76)], C('3f6fb5'), ol=2.6, d=2)
    c.ell(96, 34, 30, 16, SKIN2, ol=0, shade=0)                                   # 벗겨진 이마 위
    c.line(arc(96, 46, 44, 30, 205, 335, 16), OL, 3)
    c.line([(160, 70), (150, 88)], W3, 5, ol=2)                                   # 귀에 꽂은 연필
    return c


def g_fox():
    c = Cv(192, 192)
    F, F2, TIP = C('fff6ea'), C('e9dcc8'), C('ff9f7a')
    HAIR = C('e6e0f5')
    # 꼬리 일곱 (엉덩이에서 부채처럼)
    for ang, L in ((80, 92), (-80, 92), (54, 108), (-54, 108), (27, 118), (-27, 118)):
        t = Cv(192, 192)
        t.poly([(96, 100), (76, 96 - L * .45), (74, 96 - L * .8), (96, 96 - L), (118, 96 - L * .8), (116, 96 - L * .45)], F, sm=2, d=5, ol=3)
        t.poly([(79, 96 - L * .74), (96, 96 - L * .96), (113, 96 - L * .74), (104, 96 - L * .64), (96, 96 - L * .72), (88, 96 - L * .64)], TIP, sm=1, ol=0, shade=0)
        c.stamp(t, angle=ang, dx=0, dy=34)
    shoulders(c, C('a67ad8'), git=WHITE, tie=RED)
    for sx in (-1, 1):                                                            # 옆으로 내린 긴 머리
        c.poly([(96 + sx * 30, 60), (96 + sx * 54, 80), (96 + sx * 55, 128), (96 + sx * 44, 146), (96 + sx * 36, 120)], HAIR, sm=2, d=4, ol=3)
    c.ell(96, 84, 52, 46, HAIR, ol=3, d=4)
    for sx in (-1, 1):                                                            # 여우 귀
        c.poly([(96 + sx * 16, 54), (96 + sx * 46, 10), (96 + sx * 56, 66)], F, ol=3, sm=1, d=3)
        c.poly([(96 + sx * 28, 52), (96 + sx * 44, 26), (96 + sx * 49, 58)], C('ffb0b8'), ol=0, sm=1, shade=0)
    head(c, 90, SKIN, ears=False, rx=46, ry=42)
    c.poly([(50, 92), (54, 60), (96, 46), (138, 60), (142, 92), (128, 68), (104, 62), (96, 74), (88, 62), (64, 68)], HAIR, ol=3, sm=1, d=3)   # 앞머리
    face(c, 90, eyes='dot', mouth='cat', brow=None)
    for sx in (-1, 1):                                                            # 붉은 눈꼬리
        c.line([(96 + sx * 27, 96), (96 + sx * 35, 90)], RED, 3)
    c.dot(96, 78, 3, RED)                                                         # 곤지
    c.poly([(101, 112), (105, 112), (103, 118)], WHITE, ol=1.6, shade=0)          # 작은 송곳니
    # 머리 꽃 장식
    for k in range(5):
        c.ell(140 + 7 * math.cos(k * 1.257), 62 + 7 * math.sin(k * 1.257), 5, 5, C('ff8fa8'), ol=1.8, shade=0)
    c.dot(140, 62, 3, YEL)
    c.star(26, 150, 7, C('b9e6ff'))
    c.star(168, 140, 6, C('b9e6ff'))
    return c


# ───────── C. 보물 아이콘 96×96 · D. 메뉴 아이콘 ─────────

def t_ginseng():
    c = Cv(96, 96)
    R, R2 = C('f1dcab'), C('cfae72')
    c.line([(50, 36), (52, 18)], C('4f9a3e'), 3.4, ol=1.8)
    leaf5(c, 52, 30, 22, GREEN)
    for dx, dy in ((-5, 0), (4, 1), (0, -5)):
        c.ell(52 + dx, 13 + dy, 4.4, 4.4, RED, ol=1.8, hi=.3, d=1)
    for pts in ([(40, 50), (22, 58), (12, 70)], [(58, 50), (76, 56), (86, 68)], [(42, 70), (35, 81), (31, 88)], [(54, 70), (62, 81), (69, 87)]):   # 팔 · 다리 뿌리
        c.line(pts, R, 8, ol=2.8)
    c.poly([(36, 40), (48, 32), (62, 40), (64, 60), (56, 78), (42, 78), (34, 60)], R, sm=2, d=4, hi=.25)
    for y in (46, 54, 62):
        c.line(arc(49, y - 6, 12, 8, 40, 140, 6), R2, 1.8)
    for a, b in (((12, 70), (6, 76)), ((86, 68), (91, 75)), ((31, 88), (26, 90)), ((69, 87), (75, 89))):
        c.line([a, b], R2, 2)
    return c


def t_mushroom():
    c = Cv(96, 96)
    M, M2 = C('b5472f'), C('7c2c1e')
    for cx, cy, s, stem in ((60, 34, .72, (62, 80)), (40, 52, 1.0, (44, 90))):
        c.line([(cx + 2, cy + 6 * s), stem], C('5a2c22'), 9 * s, ol=2.8)
        c.poly(arc(cx, cy, 34 * s, 22 * s, 170, 370, 18) + [(cx + 22 * s, cy + 12 * s), (cx, cy + 8 * s), (cx - 24 * s, cy + 13 * s)], M, sm=1, d=4, hi=.0)
        c.line(arc(cx, cy + 2 * s, 33 * s, 20 * s, 185, 355, 16), C('f6d79a'), 3.4 * s)
        c.line(arc(cx, cy + 6 * s, 24 * s, 16 * s, 195, 345, 14), M2, 2 * s)
        c.line(arc(cx, cy + 9 * s, 14 * s, 11 * s, 200, 340, 10), M2, 2 * s)
        c.line(arc(cx - 8 * s, cy - 2 * s, 14 * s, 10 * s, 200, 260, 6), C('ee8a66'), 3 * s)
    c.poly([(20, 92), (30, 82), (46, 86), (60, 80), (78, 92)], C('7a5a3c'), sm=1, d=2)     # 나무 밑동
    c.star(84, 18, 6)
    return c


def t_feather():
    c = Cv(96, 96)
    spine = [(18, 90), (34, 64), (52, 40), (74, 16)]
    c.poly([(26, 78), (18, 52), (34, 28), (60, 10), (86, 6), (88, 30), (74, 54), (52, 72)], C('f0642c'), sm=2, d=4, hi=.0)
    c.poly([(34, 66), (30, 48), (44, 30), (64, 16), (80, 14), (80, 32), (68, 50), (50, 64)], C('ffa630'), sm=2, ol=0, shade=0)
    c.poly([(46, 52), (46, 42), (58, 28), (72, 20), (74, 32), (64, 44)], C('ffe266'), sm=2, ol=0, shade=0)
    c.ell(70, 24, 8, 10, TEAL, rot=40, ol=2.2, shade=0)                           # 눈꼴 무늬
    c.dot(70, 24, 3.6, NAVY)
    c.line(spine, CREAM, 3, ol=1.6)
    for t in (.25, .45, .62):                                                     # 깃 갈라짐
        x, y = 18 + (74 - 18) * t, 90 - 74 * t
        c.line([(x + 2, y - 4), (x - 10, y - 14)], C('c8402f'), 1.8)
        c.line([(x + 4, y), (x + 18, y - 2)], C('c8402f'), 1.8)
    c.star(16, 22, 7)
    c.star(84, 70, 5)
    return c


def t_mask():
    c = Cv(96, 96)
    c.line([(16, 36), (6, 56), (10, 70)], RED, 3.4, ol=1.6)                        # 끈
    c.line([(80, 36), (90, 56), (86, 70)], RED, 3.4, ol=1.6)
    hahoe(c, 48, 38, 1.5, 'yangban')
    c.line([(64, 10), (60, 17), (65, 22)], C('6b4329'), 1.8)                      # 금 간 자국 (옛 탈)
    return c


def t_shell():
    c = Cv(96, 96)
    rb = [C('ff8fa8'), C('ffb25a'), C('ffe266'), C('8fdc7a'), C('6fc3ea'), C('b79af0')]
    scallop(c, 48, 88, 43, C('fff1d6'), 6, cols=rb)
    c.line(arc(48, 80, 30, 30, 215, 255, 6), C('ffffff'), 3)
    c.poly([(34, 80), (62, 80), (58, 90), (38, 90)], C('fff1d6'), sm=1, ol=2.8, d=2)
    c.ell(48, 70, 6.5, 6.5, C('fdf3f6'), ol=2, shade=.2, d=1.5)
    c.dot(46, 68, 2, C('ffffff'))
    c.star(86, 14, 6)
    c.star(10, 22, 5)
    return c


def t_pearl():
    c = Cv(96, 96)
    for a in (-140, -95, -50):                                                    # 불꽃 기운
        x, y = 46 + 34 * math.cos(math.radians(a)), 52 + 34 * math.sin(math.radians(a))
        c.poly([(x - 7, y + 8), (x - 2, y - 14), (x + 8, y + 6)], C('ffa630'), ol=2.4, sm=1, shade=0)
        c.poly([(x - 3, y + 6), (x, y - 5), (x + 4, y + 5)], C('ffe266'), ol=0, sm=1, shade=0)
    c.ell(46, 54, 32, 32, C('4fb7e6'), d=7, ol=3, hi=.0)
    c.ell(42, 50, 22, 22, C('8fdcf5'), ol=0, shade=0)
    c.dot(34, 42, 7, C('ffffff'), ry=5)
    c.line(arc(46, 54, 25, 25, 20, 80, 8), C('2f86c0'), 3)
    # 깨진 자리 (조각)
    hole = [(66, 18), (92, 20), (92, 52), (80, 50), (74, 44), (80, 38), (68, 34), (72, 26)]
    m = Image.new('L', c.im.size, 0)
    ImageDraw.Draw(m).polygon([(x * S, y * S) for x, y in hole], fill=255)
    c.im.paste((0, 0, 0, 0), (0, 0), m)
    c.line([(69, 22), (72, 26), (68, 34), (80, 38), (74, 44), (79, 49)], OL, 3)
    c.line([(48, 54), (58, 60), (54, 70)], C('2f86c0'), 1.8)
    c.poly([(80, 70), (90, 74), (86, 86), (76, 82)], C('4fb7e6'), ol=2.4, hi=.3, d=2)      # 떨어진 조각
    c.star(86, 30, 7)
    c.star(12, 80, 5)
    return c


def t_club():
    c = Cv(96, 96)
    s = Cv(96, 96)
    s.rect(42, 60, 54, 92, C('7a4a2a'), r=4, d=2)                                 # 손잡이
    for y in (66, 73, 80):
        s.line([(42, y), (54, y + 3)], RED, 3)
    s.ell(48, 92, 8, 4.4, GOLD, ol=2.4)
    s.poly([(38, 62), (30, 22), (36, 8), (48, 4), (60, 8), (66, 22), (58, 62)], C('b97a3f'), sm=2, d=5, hi=.2)
    for x, y in ((40, 22), (56, 22), (48, 34), (38, 44), (57, 44), (48, 12), (48, 54)):   # 금 돌기
        s.ell(x, y, 4.6, 4.6, GOLD, ol=2, hi=.4, d=1.2)
    for x, y, dx in ((30, 24, -9), (66, 24, 9), (32, 42, -8), (64, 42, 8)):       # 옆 뿔
        s.poly([(x, y - 5), (x + dx, y), (x, y + 5)], GOLD, ol=2.2, shade=0)
    c.stamp(s, angle=-32, dx=2, dy=0)
    c.star(16, 18, 7)
    c.star(82, 80, 5)
    return c


def t_mirror():
    c = Cv(96, 96)
    Bz, Bz2, Pa = C('c79a4a'), C('8f6a2c'), C('5fae98')
    c.line([(48, 16), (40, 4), (30, 8)], RED, 3.6, ol=1.6)                        # 끈 · 술
    c.line([(48, 16), (58, 5), (68, 10)], RED, 3.6, ol=1.6)
    c.ell(48, 54, 38, 38, Bz, d=6, hi=.25)
    c.line(arc(48, 54, 31, 31, 0, 360, 36), Bz2, 2.4)
    for i in range(12):                                                           # 둘레 무늬
        a = math.radians(i * 30)
        c.dot(48 + 25 * math.cos(a), 54 + 25 * math.sin(a), 2.6, Bz2)
    c.ell(48, 54, 18, 18, C('dfeee6'), ol=2.4, shade=.15, d=3)                     # 거울면
    c.line([(40, 48), (50, 44)], C('ffffff'), 3)
    c.line([(42, 55), (47, 53)], C('ffffff'), 2)
    for x, y, r in ((22, 70, 6), (74, 36, 5), (66, 80, 4)):                       # 푸른 녹
        c.dot(x, y, r, Pa, ry=r * .7)
    c.ell(48, 17, 5, 5, Bz, ol=2.2)
    c.star(84, 78, 6)
    return c


def menu_events():
    c = Cv(96, 96)
    c.line([(20, 8), (48, 14), (70, 8)], C('8a5a3a'), 2.6, ol=1.2)                # 줄
    for i, col in enumerate((BLUE, YEL, GREEN, PINK)):                            # 작은 깃발
        x = 16 + i * 6 if i < 2 else 58 + (i - 2) * 8
        y = 8 + (i if i < 2 else 3 - i) * 1.5
        c.poly([(x, y), (x + 7, y + 1), (x + 3.5, y + 10)], col, ol=1.8, shade=0)
    c.line([(48, 14), (48, 22)], C('8a5a3a'), 2.6, ol=1.2)
    # 청사초롱풍 큰 등
    c.rect(34, 20, 62, 28, C('4a3323'), r=3, ol=2.6, shade=0)
    c.ell(48, 50, 28, 25, RED, d=5, hi=.2)
    c.poly(arc(48, 50, 28, 25, 20, 160, 16), BLUE, ol=0, shade=.2, d=5)
    c.line(arc(48, 50, 28, 9, 20, 160, 12), OL, 2.4)
    c.ell(48, 50, 28, 25, (0, 0, 0, 0), shade=0)
    c.dot(40, 42, 8, C('ffb09a'), ry=10)
    for sx in (-1, 1):
        c.line(arc(48 + sx * 2, 50, 13, 23, -75 if sx > 0 else 255, 75 if sx > 0 else 105, 10), dark(RED, .3), 1.6)
    c.rect(36, 72, 60, 79, C('4a3323'), r=3, ol=2.6, shade=0)
    for x, col in ((42, GOLD), (48, RED), (54, GOLD)):
        c.line([(x, 80), (x, 90)], col, 3, ol=1.4)
    # 알림 별 (느낌표)
    c.star(74, 26, 17, YEL, ol=2.6, n=8, inner=.72)
    c.line([(74, 18), (74, 27)], OL, 3.6)
    c.dot(74, 33, 2.2, OL)
    return c


ITEMS = {
    'b-watchtower-1': lambda: tower(1), 'b-watchtower-2': lambda: tower(2), 'b-watchtower-3': lambda: tower(3),
    'b-snare-1': snare, 'b-prize_gourd-1': gourd, 'b-prize_drum-1': drum, 'b-prize_beacon-1': beacon, 'b-prize_haetae-1': haetae,
    'b-prize_ginseng-1': ginseng_bed, 'b-prize_shell-1': shell_tower,
    'b-fest_lantern-1': fest_lantern, 'b-fest_kite-1': fest_kite, 'b-fest_mask-1': fest_mask, 'b-fest_arch-1': fest_arch,
    'guest-dokkaebi': g_dokkaebi, 'guest-child': g_child, 'guest-yeot': g_yeot, 'guest-monk': g_monk,
    'guest-singer': g_singer, 'guest-traveler': g_traveler, 'guest-carpenter': g_carpenter, 'guest-fox': g_fox,
    'tre-ginseng': t_ginseng, 'tre-mushroom': t_mushroom, 'tre-feather': t_feather, 'tre-mask': t_mask,
    'tre-shell': t_shell, 'tre-pearl': t_pearl, 'tre-club': t_club, 'tre-mirror': t_mirror,
    'menu-events': menu_events,
}
SIZES = {'b-': (192, 272), 'guest-': (192, 192), 'tre-': (96, 96), 'menu-': (96, 96)}
# 2026-12-17: 31장 모두 SpriteCook 그림으로 바뀌었다 (art/sheets/funA~C · guests · treasures → art/build.py).
# 그래서 이름 없이 돌리면 아무것도 그리지 않는다 — public/art 의 SpriteCook 그림을 덮어쓰지 않게. 견주어 보려면 이름과 --out 을 준다
SPRITECOOK = set(ITEMS)


def main(argv):
    out = OUT
    if '--out' in argv:
        i = argv.index('--out')
        out = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    names = argv or [n for n in ITEMS if n not in SPRITECOOK]
    if not names:
        print('모두 SpriteCook 그림입니다 (art/build.py). 코드 그림이 필요하면 이름과 --out <폴더> 를 주세요')
    os.makedirs(out, exist_ok=True)
    for name in names:
        im = ITEMS[name]().out()
        # 스스로 검사: 크기 · 비어 있지 않음 · 건물은 바닥 가까이 서 있음
        size = next(v for k, v in SIZES.items() if name.startswith(k))
        box = im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
        assert im.size == size and box, name
        if name.startswith('b-'):
            assert 256 <= box[3] <= 268, (name, box)
        im.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(out, name + '.png'), optimize=True)
        print(name, box)


if __name__ == '__main__':
    main(sys.argv[1:])
