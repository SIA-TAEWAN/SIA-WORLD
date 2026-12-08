"""SpriteCook 원본(art/*.png) → 게임이 쓰는 그림(public/art/*) + 로비 카드. 시아돌격대 art/build.py 와 같은 방식.

쓰는 법 (games/volleyball 에서):  python art/build.py
- bg-0~2 (2048×2048, 배경 포함): 땅 윗선(원본 y≈GROUND_Y)이 경기장 바닥 선(y 776/840)에 오도록 6:7 로 잘라
  1440×1680 webp 로 줄인다. 땅 위 풍경은 HAZE 로 옅게 한다. 세 장 모두 땅 높이가 같다 (bg-0 을 참고 그림으로 넣어 만들었다).
- props (1024×1024, 투명 배경, 소품 5개 한 장): 아래 PROPS 의 칸에서 투명 여백을 잘라 내 낱장으로 만든다.
  공은 원이 칸을 거의 채우게, 네트는 칸(48×432)에 꽉 채워(비율 무시) 넣는다. 256색 PNG.
- card (1376×768): 가운데를 16:10 으로 잘라 shared/images/card-volleyball.png (640×400, 256색) 로.
- spritecook-assets.json 의 sha12 를 새로 적는다 (label 이 '<이름> ' 으로 시작하는 줄).
- 만든 이름은 src/scenes/art.ts 의 ART_FILES 에 적혀 있어야 게임이 쓴다.
"""
import hashlib
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'art')
MANIFEST = os.path.join(HERE, '..', 'spritecook-assets.json')
# 로비 · 게임은 이 PNG 옆의 같은 이름 .webp 를 받는다 → 다시 만들면 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-volleyball.png (scripts/check-webp.mjs 가 확인)
CARD_OUT = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-volleyball.png')

# 경기장 720×840, 바닥 선 y 776 (src/game/constants.ts). 그림은 2배
BG_W, BG_H, FLOOR = 1440, 1680, 776 / 840
GROUND_Y = 1804  # 원본에서 땅 윗선(갈색 외곽선 가운데)의 y. 세 장 모두 같다
# 땅 위 풍경(울타리·언덕·집)은 캐릭터·공이 잘 보이도록 하늘빛을 섞어 멀리 있는 것처럼 차분하게:
# 이름 → (섞을 색, 섞는 정도 0~1, 섞기 시작하는 원본 y). 시작 줄에서 FADE 줄에 걸쳐 서서히 짙어지고 땅 윗선 바로 위에서 끝난다
HAZE = {
    'bg-0': ((0xD6, 0xF1, 0xFF), 0.38, 1380),
    'bg-1': ((0xFF, 0xD2, 0x9E), 0.42, 1340),
    'bg-2': ((0x5B, 0x96, 0xD6), 0.22, 1380),
}
FADE = 160

# 소품: 이름 → (원본에서 찾을 칸 x0,y0,x1,y1 · 만들 크기 w,h · 채우는 정도 · 비율 무시)
PROPS = {
    'net': ((0, 0, 170, 1024), (48, 432), 1.0, True),
    'ball': ((190, 190, 610, 610), (192, 192), 0.93, False),
    'star': ((640, 230, 1000, 570), (128, 128), 0.96, False),
    'dust': ((270, 650, 550, 920), (96, 96), 0.96, False),
    'spark': ((600, 720, 1000, 870), (128, 64), 0.98, False),
}


def sha12(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()[:12]


def trim(src):
    box = src.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    return src.crop(box) if box else src


def prop(sheet, box, size, fill, stretch):
    src = trim(sheet.crop(box))
    w, h = size
    if stretch:
        return src.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')
    s = min(w * fill / src.width, h * fill / src.height)
    nw, nh = max(1, round(src.width * s)), max(1, round(src.height * s))
    small = src.convert('RGBa').resize((nw, nh), Image.LANCZOS).convert('RGBA')
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    canvas.paste(small, ((w - nw) // 2, (h - nh) // 2))
    return canvas


def haze(src, color, amount, start):
    end = GROUND_Y - 6  # 땅 외곽선은 그대로
    mask = Image.new('L', src.size, 0)
    px = mask.load()
    for y in range(start, end):
        v = round(255 * amount * min(1, (y - start) / FADE))
        for x in range(src.width):
            px[x, y] = v
    return Image.composite(Image.new('RGB', src.size, color), src, mask)


def backdrop(src, name):
    src = src.convert('RGB')
    if name in HAZE:
        src = haze(src, *HAZE[name])
    ch = min(int(GROUND_Y / FLOOR), src.height)  # 위는 원본 맨 위부터
    top = round(GROUND_Y - ch * FLOOR)
    cw = round(ch * BG_W / BG_H)
    left = (src.width - cw) // 2
    return src.crop((left, top, left + cw, top + ch)).resize((BG_W, BG_H), Image.LANCZOS)


def card(src, w=640, h=400):
    src = src.convert('RGB')
    cw = round(src.height * w / h)
    x = (src.width - cw) // 2
    return src.crop((x, 0, x + cw, src.height)).resize((w, h), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = json.load(open(MANIFEST, encoding='utf-8'))
    made = []

    def mark(name, path):
        for a in manifest['assets']:
            if a.get('label', '').startswith(name + ' '):
                a['sha12'] = sha12(path)
        made.append(name)

    for n in range(3):
        path = os.path.join(HERE, f'bg-{n}.png')
        if os.path.exists(path):
            backdrop(Image.open(path), f'bg-{n}').save(os.path.join(OUT, f'bg-{n}.webp'), quality=86, method=6)
            mark(f'bg-{n}', path)
    path = os.path.join(HERE, 'props.png')
    if os.path.exists(path):
        sheet = Image.open(path).convert('RGBA')
        for name, (box, size, fill, stretch) in PROPS.items():
            im = prop(sheet, box, size, fill, stretch)
            im.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(OUT, name + '.png'), optimize=True)
        mark('props', path)
    path = os.path.join(HERE, 'card.png')
    if os.path.exists(path):
        card(Image.open(path)).quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(CARD_OUT, optimize=True)
        mark('card', path)
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print('만든 그림:', ', '.join(made))


if __name__ == '__main__':
    main()
