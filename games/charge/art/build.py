"""SpriteCook 원본(art/*.png) → 게임이 쓰는 그림(public/art/*.png). 시아디펜스 art/build.py 와 같은 방식.

쓰는 법 (games/charge 에서):  python art/build.py
- 투명 여백을 잘라 내고 아래 SIZES 의 칸(너비×높이, 화면 크기의 2배) 가운데에 맞춰 놓는다.
  칸의 크기는 src/scenes/art.ts 의 ART_SIZE × 2 와 같아야 한다.
- 문 틀(gate)은 늘여 쓰므로 칸을 꽉 채운다 (비율 무시).
- 길 바닥(road-*)은 이어 붙이는 그림이라 자르지 않고 TILES 의 크기로 줄이기만 한다.
- 2026-12-17 에 더한 그림(fx-warn · edge-*)의 원본은 저장소에 넣지 않았다: 다시 만들 때만 spritecook-assets.json 의
  asset id 로 받아 art/ 에 두면 된다 (원본이 없는 이름은 건너뛴다). main · card 원본은 256색으로 줄여 두었다.
- 256색 팔레트 PNG 로 저장해 용량을 줄이고, spritecook-assets.json 의 sha12 를 새로 적는다.
- 만든 다음 src/scenes/art.ts 의 ART_FILES 에 이름을 적어야 게임이 쓴다.
"""
import hashlib
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'art')
MANIFEST = os.path.join(HERE, '..', 'spritecook-assets.json')
FIT = 0.96

SIZES = {
    'gate': (256, 140),
    'o-log': (280, 104),
    'o-blade': (240, 240),
    'o-pit': (360, 140),
    'crate': (184, 148),
    'h-water': (400, 140),
    'h-bamboo': (400, 100),
    'main': (1080, 600),
    # 길가 장식 (지역 바닥마다 2종) · 불길
    'd-field-1': (160, 160),
    'd-field-2': (160, 160),
    'd-bamboo-1': (160, 160),
    'd-bamboo-2': (160, 160),
    'd-palace-1': (160, 160),
    'd-palace-2': (160, 160),
    'd-underworld-1': (160, 160),
    'd-underworld-2': (160, 160),
    'fx-fire': (128, 152),
    # 보스 내려찍기 예고 표시 (2026-12-17)
    'fx-warn': (192, 192),
}
# 길 테두리 (2026-12-17): 위에서 아래로 곧게 뻗은 띠 한 장. 여백을 자르고 위아래로 뒤집은 것을 이어 붙여
# (이은 자리가 보이지 않는다) EDGE 크기로 줄인다. 화면에서는 30px 폭(art.ts 의 ART_SIZE)으로 세로로 이어 깐다.
EDGES = ('edge-field', 'edge-bamboo', 'edge-palace', 'edge-underworld')
EDGE = (64, 1024)
# 띠의 가운데 이만큼만 쓴다 (통째로 줄이면 돌 · 대나무가 너무 잘아서 지저분해 보인다. 잘린 옆면은 코드가 갈색 선으로 덮는다)
EDGE_KEEP = 0.55
STRETCH = {'gate'}
# 이어 붙이는 길 바닥 (배경 포함 · 여백 자르지 않고 통째로 512×512 로 줄인다)
TILES = {
    'road-field': 512,
    'road-bamboo': 512,
    'road-palace': 512,
    'road-underworld': 512,
}
# 길 바닥은 대원·요괴가 잘 보이도록 밝은 색을 섞어 차분하게 만든다: (섞을 색, 섞는 정도 0~1)
TONE = {
    'road-field': ((0xEE, 0xE2, 0xC8), 0.5),
    'road-bamboo': ((0xEE, 0xE2, 0xC8), 0.4),
    'road-underworld': ((0xE2, 0xD3, 0xB5), 0.45),
}


def sha12(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()[:12]


def trim(src):
    src = src.convert('RGBA')
    box = src.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    return src.crop(box) if box else src


def fit(src, w, h, stretch):
    src = trim(src)
    if stretch:
        return src.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')
    s = min(w * FIT / src.width, h * FIT / src.height)
    nw, nh = max(1, round(src.width * s)), max(1, round(src.height * s))
    small = src.convert('RGBa').resize((nw, nh), Image.LANCZOS).convert('RGBA')
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    canvas.paste(small, ((w - nw) // 2, (h - nh) // 2))
    return canvas


def wide(src, w, h):
    """배경이 있는 그림(main · 로비 카드): 가운데를 w:h 비율로 잘라 w×h 로 줄인다 (디펜스 build.py 와 같은 방식)"""
    src = src.convert('RGB')
    if src.width / src.height > w / h:
        cw = round(src.height * w / h)
        x = (src.width - cw) // 2
        src = src.crop((x, 0, x + cw, src.height))
    else:
        ch = round(src.width * h / w)
        y = (src.height - ch) // 2
        src = src.crop((0, y, src.width, y + ch))
    return src.resize((w, h), Image.LANCZOS)


def gate_panel(im, alpha=150):
    """문 틀 가운데 흰 판을 반투명하게 (뒤의 대원·요괴가 비쳐 보이게). 가운데에서 밝은 칸만 채워 나간다"""
    im = im.copy()
    px = im.load()
    w, h = im.size
    seen = set()
    stack = [(w // 2, h // 2)]
    while stack:
        x, y = stack.pop()
        if (x, y) in seen or not (0 <= x < w and 0 <= y < h):
            continue
        seen.add((x, y))
        r, g, b, a = px[x, y]
        if a < 200 or min(r, g, b) < 200:
            continue
        px[x, y] = (r, g, b, alpha)
        stack.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    return im


WIDE = {'main'}
# 로비 · 게임은 이 PNG 옆의 같은 이름 .webp 를 받는다 → 다시 만들면 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-charge.png (scripts/check-webp.mjs 가 확인)
CARD_OUT = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-charge.png')


def main():
    manifest = json.load(open(MANIFEST, encoding='utf-8'))
    made = []
    for name, (w, h) in SIZES.items():
        path = os.path.join(HERE, name + '.png')
        if not os.path.exists(path):
            continue
        out = os.path.join(OUT, name + '.png')
        if name in WIDE:
            # 메인 그림(불투명 1080x600)은 webp (png 의 약 1/3 크기, src/assets.ts 의 WEBP_ART)
            im = wide(Image.open(path), w, h)
            im.convert('RGB').save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=88, method=6)
        else:
            im = fit(Image.open(path), w, h, name in STRETCH)
            if name == 'gate':
                im = gate_panel(im)
            im.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(out, optimize=True)
        for a in manifest['assets']:
            if a.get('label', '').startswith(name + ' '):
                a['sha12'] = sha12(path)
        made.append(name)
    for name, size in TILES.items():
        path = os.path.join(HERE, name + '.png')
        if not os.path.exists(path):
            continue
        im = Image.open(path).convert('RGB').resize((size, size), Image.LANCZOS)
        if name in TONE:
            colour, amount = TONE[name]
            im = Image.blend(im, Image.new('RGB', im.size, colour), amount)
        im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(os.path.join(OUT, name + '.png'), optimize=True)
        for a in manifest['assets']:
            if a.get('label', '').startswith(name + ' '):
                a['sha12'] = sha12(path)
        made.append(name)
    for name in EDGES:
        path = os.path.join(HERE, name + '.png')
        if not os.path.exists(path):
            continue
        src = trim(Image.open(path))
        # 위아래 끝은 잘려서 그려진 조각이 있을 수 있어 조금 버린다
        cut = src.height // 25
        side = round(src.width * (1 - EDGE_KEEP) / 2)
        src = src.crop((side, cut, src.width - side, src.height - cut))
        both = Image.new('RGBA', (src.width, src.height * 2), (0, 0, 0, 0))
        both.paste(src, (0, 0))
        both.paste(src.transpose(Image.FLIP_TOP_BOTTOM), (0, src.height))
        im = both.convert('RGBa').resize(EDGE, Image.LANCZOS).convert('RGBA')
        im.quantize(128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(os.path.join(OUT, name + '.png'), optimize=True)
        made.append(name)
    card =os.path.join(HERE, 'card.png')
    if os.path.exists(card):
        wide(Image.open(card), 640, 400).quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(CARD_OUT, optimize=True)
        for a in manifest['assets']:
            if a.get('label', '').startswith('card '):
                a['sha12'] = sha12(card)
        print('로비 카드: shared/images/card-charge.png (640x400)')
    json.dump(manifest, open(MANIFEST, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    open(MANIFEST, 'a', encoding='utf-8').write('\n')
    print('만듦:', ', '.join(made) or '(원본 없음)')
    print("src/scenes/art.ts 의 ART_FILES 에 적을 것:", made)


if __name__ == '__main__':
    main()
