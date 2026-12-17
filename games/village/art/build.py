"""SpriteCook 원본 시트(art/sheets/*.png) → 게임이 쓰는 그림(public/art/*.png, shared/images/card-village.png).

쓰는 법 (games/village 에서):  python art/build.py
- 시트를 칸(가로 3칸 한 줄 · 3×2 · 2×2 · 한 장)으로 나눠 칸마다 투명 여백을 잘라 낸다.
- 건물 그림의 크기(ASSETS.md): 1×1 = 192×272, 2×2 = 384×544. 그림은 아래쪽 가운데에 붙여 놓는다 (칸의 아래 변 = 건물 바닥).
- 줄일 때는 알파를 미리 곱해서 가장자리에 배경색이 번지지 않게 한다. 256색 팔레트 PNG 로 저장해 용량을 줄인다.
- 수확 방울(bubble-*)은 흰 말풍선(코드 그림과 같은 모양)에 자원 아이콘을 얹어 만든다.
art/sheets 의 원본은 저장소 용량 때문에 256색으로 줄여 둔 것이다 (처음 받은 그대로는 spritecook-assets.json 의 asset id 로 다시 받는다).
"""
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SHEETS = os.path.join(HERE, 'sheets')
OUT = os.path.join(HERE, '..', 'public', 'art')
CARD_OUT = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-village.png')
OUTLINE = (42, 26, 16, 255)

# 시트 → 칸마다 이름 (None = 쓰지 않는 칸). row3: 가로 3칸, g32: 3×2, g22: 2×2, one: 한 장
B = lambda t: [f'b-{t}-1', f'b-{t}-2', f'b-{t}-3']
SHEET = {
    'hall2': ('row3', B('hall')), 'house2': ('row3', B('house')), 'paddy': ('row3', B('paddy')), 'lumber': ('row3', B('lumber')),
    'storage': ('row3', B('storage')), 'market': ('row3', B('market')), 'quarry': ('row3', B('quarry')), 'mill': ('row3', B('mill')),
    'jar': ('row3', B('jar')), 'pavilion': ('row3', B('pavilion')), 'feast': ('row3', B('feast')), 'shrine': ('row3', B('shrine')),
    'decoA': ('g32', ['b-tree-1', 'b-haystack-1', 'b-flower-1', 'b-scarecrow-1', 'b-bench-1', 'b-stonewall-1']),
    'decoB': ('g32', ['b-lantern-1', 'b-well-1', 'b-jangseung-1', 'b-sotdae-1', 'b-pond-1', 'b-stonetower-1']),
    'giftA': ('g32', ['b-gift_rat-1', 'b-gift_ox-1', 'b-gift_tiger-1', 'b-gift_rabbit-1', 'b-gift_dragon-1', 'b-gift_snake-1']),
    'giftB': ('g32', ['b-gift_horse-1', 'b-gift_sheep-1', 'b-gift_monkey-1', 'b-gift_rooster-1', 'b-gift_dog-1', 'b-gift_pig-1']),
    'monA': ('g32', ['b-mon_tank1-1', 'b-mon_tank10-1', 'b-mon_volley1-1', 'b-mon_volley10-1', 'b-mon_race1-1', 'b-mon_race2-1']),
    'monB': ('g32', ['b-mon_surv_field-1', 'b-mon_surv_bamboo-1', 'b-mon_surv_palace-1', 'b-mon_surv_underworld-1', 'b-mon_def3-1', 'b-mon_def6-1']),
    'monC': ('g22', ['b-mon_def9-1', 'b-mon_def12-1', 'b-mon_matgo-1', 'b-mon_casino-1']),
    # 돌격대 · 핑거 기념물
    'monD': ('g32', ['b-mon_charge30-1', 'b-mon_charge100-1', 'b-mon_charge_road-1', 'b-mon_finger30-1', 'b-mon_finger100-1', 'b-mon_finger_tower-1']),
    # 열두길 · 오늘의 도전 기념물 (도전 달력 칸은 일곱 칸이 아니라서 monF 의 것을 쓴다)
    'monE': ('g32', ['b-mon_twelve_keys-1', 'b-mon_twelve_final-1', 'b-mon_twelve_hard-1', 'b-mon_twelve_tower-1', None, 'b-mon_daily_first-1']),
    # 레이스 주간 시상대 · 도전 달력 (나머지 네 칸은 쓰지 않는 다른 시안)
    'monF': ('g32', ['b-mon_race_week-1', 'b-mon_daily7-1', None, None, None, None]),
    # 새 기념물 30종 (2026-12-07, 나중에 나온 게임 15개 × 2): 윗줄 = 쉬운 것(돌 받침) · 아랫줄 = 어려운 것(금빛 받침)
    'monG': ('g32', ['b-mon_tower50-1', 'b-mon_card1-1', 'b-mon_ace6-1', 'b-mon_tower100-1', 'b-mon_card5-1', 'b-mon_ace12-1']),
    'monH': ('g32', ['b-mon_pang100-1', 'b-mon_block10k-1', 'b-mon_swipe192-1', 'b-mon_pang200-1', 'b-mon_block30k-1', 'b-mon_swipe768-1']),
    'monI': ('g32', ['b-mon_fruit_melon-1', 'b-mon_box100-1', 'b-mon_traffic100-1', 'b-mon_fruit5k-1', 'b-mon_box200-1', 'b-mon_traffic200-1']),
    'monJ': ('g32', ['b-mon_wall1-1', 'b-mon_nyang7-1', 'b-mon_walk18-1', 'b-mon_wall10-1', 'b-mon_nyang30-1', 'b-mon_walk36-1']),
    'monK': ('g32', ['b-mon_bubble48-1', 'b-mon_war1-1', 'b-mon_dungeon4-1', 'b-mon_bubble96-1', 'b-mon_war10-1', 'b-mon_dungeon8-1']),
    # 고양이 선물 (한 장짜리)
    'giftC': ('one', ['b-gift_cat-1']),
    # 특별 건물 열두 지신 문
    'jisin': ('row3', B('jisin')),
    'icons': ('g32', ['icon-rice', 'icon-wood', 'icon-stone', 'icon-cake', 'icon-coin', 'icon-special']),
    'misc': ('row3', ['site-1', 'site-2', 'b-road-1']),
    # 땅 밖 자연물 (숲 무늬 · 땅 둘레에 섞어 찍는다)
    'nature': ('g32', ['n-pine', 'n-tree', 'n-bamboo', 'n-bush', 'n-rocks', 'n-flowers']),
    # 아래 메뉴 아이콘 (마지막 초가집 칸은 쓰지 않는다)
    'menu': ('g32', ['menu-build', 'menu-residents', 'menu-requests', 'menu-monuments', 'menu-ranking', None]),
    # 마을 땅 둘레의 돌담 (앞에서 본 토막 둘 · 모퉁이 돌무더기. 기울어진 둘째 칸은 쓰지 않는다)
    'doldam': ('g22', ['w-wall-1', None, 'w-wall-2', 'w-post']),
    # 돌담 발치에 찍는 풀포기 · 들꽃 · 조약돌 (윗줄의 비스듬한 돌담 시안은 쓰지 않는다)
    'yardbits': ('g32', [None, None, None, 'g-tuft', 'g-flowers', 'g-pebbles']),
    # 다음에 열릴 땅의 자물쇠 팻말 · 강화 중인 건물의 비계 · 망치 · 완성 반짝임 · 널빤지 더미
    # (첫 칸의 비스듬한 풀밭은 쓰지 않는다 — 잠긴 땅 바닥은 이어 붙는 무늬 locked.png)
    'vfx': ('g32', [None, 'g-lock', 'fx-upgrade', 'fx-hammer', 'fx-spark', 'fx-planks']),
    # 물고기 도감 6종 (붕어 · 잉어 · 메기 · 금붕어 · 빙어 · 용왕의 비늘, 96×96. 둘레의 작은 반짝임은 clean 이 지운다)
    'fishdex': ('g32', ['fish-crucian', 'fish-carp', 'fish-catfish', 'fish-goldfish', 'fish-smelt', 'fish-scale']),
    # 과일 · 낚시 · 특산품 (ASSETS.md 6-1): 과수원 · 수박밭(윗줄 덜 익은 · 아랫줄 익은 모습 = ripeKey)
    'orchard': ('row3', B('orchard')),
    'melon': ('g32', B('melon') + [f'b-melon-{i}-ripe' for i in (1, 2, 3)]),
    'decoC': ('g32', ['b-persimmon-1', 'b-hut-1', 'b-straw-1', 'b-jangdok-1', 'b-firewood-1', 'b-laundry-1']),
    'decoD': ('g32', ['b-coop-1', 'b-fruitbasket-1', 'b-tangerine-1', 'b-prize_angler-1', 'b-prize_lantern-1', 'b-prize_stall-1']),
    # 호수 2×2 (한 장)
    'lake': ('one', ['b-lake-1']),
    # 특산품 건물 5종
    'kiln': ('row3', B('kiln')), 'drying': ('row3', B('drying')), 'brewery': ('row3', B('brewery')), 'potter': ('row3', B('potter')), 'hangwa': ('row3', B('hangwa')),
    # 과일 · 물고기 · 특산품 아이콘 (iconsC 는 윗줄 둘만 — 셋째 칸 된장 뚝배기와 아랫줄은 쓰지 않는다, 된장은 icon-special)
    'iconsB': ('g32', ['icon-fruit', 'icon-fish', 'icon-jam', 'icon-charcoal', 'icon-gulbi', 'icon-makgeolli']),
    'iconsC': ('g32', ['icon-pottery', 'icon-yakgwa', None, None, None, None]),
    # 마을 일 (2026-12-17, ASSETS.md 6-4): 화살 망루 3단계 · 도깨비 박 · 승전고 (funA 의 덫은 쓰지 않는다 — 느낌표 팻말이 있는 funC 의 것)
    'funA': ('g32', B('watchtower') + [None, 'b-prize_gourd-1', 'b-prize_drum-1']),
    # 봉수대 · 해태상 · 산삼 화단 / 용궁 조개 탑 · (등롱 기둥 다른 시안) · 방패연 장대
    'funB': ('g32', ['b-prize_beacon-1', 'b-prize_haetae-1', 'b-prize_ginseng-1', 'b-prize_shell-1', None, 'b-fest_kite-1']),
    # 탈춤 무대 · 오색 천 아치 · 축제 등롱 기둥 / (방패연 다른 시안) · 덫 · (해태상 다른 시안)
    'funC': ('g32', ['b-fest_mask-1', 'b-fest_arch-1', 'b-fest_lantern-1', None, 'b-snare-1', None]),
}
# 칸이 고르지 않은 시트: 이름 → (왼쪽, 위, 오른쪽, 아래) 를 직접 적는다 (extras())
BOXES = {
    # 칭호 3단계(서리 새내기 · 서리꾼 · 전설의 서리꾼) · 강태공 / 팔도 명인 · 소식 메뉴 · 특산품 모둠
    'badges': {
        'title-seori1': (0, 0, 390, 400), 'title-seori2': (390, 0, 690, 400), 'title-seori3': (690, 0, 1000, 400), 'title-angler': (1000, 0, 1376, 400),
        'title-master': (0, 400, 430, 768), 'menu-news': (430, 400, 900, 768), 'icon-specials': (900, 400, 1376, 768),
    },
    # 낚시 창의 찌 (가만히 / 입질). 물방울 · 느낌표가 지워지지 않게 clean 없이 자른다. 연못 바탕은 pond()
    'fishing': {'bobber': (1000, 0, 1376, 374), 'bobber-bite': (1000, 374, 1376, 768)},
    # 마을 일 손님 얼굴 8명 (4×2 이지만 칸이 고르지 않다)
    'guests': {
        'guest-dokkaebi': (0, 0, 386, 385), 'guest-child': (386, 0, 682, 385), 'guest-yeot': (682, 0, 984, 385), 'guest-monk': (984, 0, 1376, 385),
        'guest-singer': (0, 385, 386, 768), 'guest-traveler': (386, 385, 682, 768), 'guest-carpenter': (682, 385, 984, 768), 'guest-fox': (984, 385, 1376, 768),
    },
    # 탐험 보물 8종 + '마을 일' 메뉴 아이콘 (3×3, 줄 높이가 고르지 않다)
    'treasures': {
        'tre-ginseng': (0, 0, 498, 298), 'tre-mushroom': (498, 0, 888, 298), 'tre-feather': (888, 0, 1376, 298),
        'tre-mask': (0, 298, 498, 508), 'tre-shell': (498, 298, 888, 508), 'tre-pearl': (888, 298, 1376, 508),
        'tre-club': (0, 508, 498, 768), 'tre-mirror': (498, 508, 888, 768), 'menu-events': (888, 508, 1376, 768),
    },
}
# 떠 있는 조각(비눗방울)이 그림의 뜻이라 clean 으로 지우지 않는 것 (칸에 옆 칸 조각이 없는 것을 눈으로 확인한 시트만)
KEEP_BITS = {'b-mon_bubble96-1'}
BIG = {'hall', 'pavilion', 'feast', 'shrine', 'jisin', 'lake'}
# 수확 방울 bubble-<자원> (아이콘 시트의 같은 이름 icon-<자원> 으로)
BUBBLES = ['rice', 'wood', 'stone', 'cake', 'special', 'fruit', 'fish', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery', 'yakgwa']


def cells(kind, im):
    cols, rows = {'row3': (3, 1), 'g32': (3, 2), 'g22': (2, 2), 'one': (1, 1)}[kind]
    w, h = im.width / cols, im.height / rows
    for r in range(rows):
        for c in range(cols):
            yield im.crop((round(c * w), round(r * h), round((c + 1) * w), round((r + 1) * h)))


def clean(im):
    """옆 칸에서 넘어온 조각 · 작은 티끌을 지운다: 알파 덩어리(1/4 크기에서 셈) 가운데 가장 큰 것의 3% 보다 작거나,
    칸 가장자리에 닿은 작은(25% 미만) 덩어리는 버린다"""
    import numpy as np
    from collections import deque
    q = 4
    a = np.array(im.getchannel('A').resize((max(1, im.width // q), max(1, im.height // q)), Image.BOX)) > 24
    h, w = a.shape
    lab = np.zeros((h, w), np.int32)
    comps = []
    for y0 in range(h):
        for x0 in range(w):
            if not a[y0, x0] or lab[y0, x0]:
                continue
            n = len(comps) + 1
            lab[y0, x0] = n
            dq = deque([(y0, x0)])
            area, edge = 0, False
            while dq:
                y, x = dq.popleft()
                area += 1
                if x == 0 or y == 0 or x == w - 1 or y == h - 1:
                    edge = True
                for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= yy < h and 0 <= xx < w and a[yy, xx] and not lab[yy, xx]:
                        lab[yy, xx] = n
                        dq.append((yy, xx))
            comps.append((area, edge))
    if not comps:
        return im
    big = max(c[0] for c in comps)
    keep = np.zeros(len(comps) + 1, bool)
    for i, (area, edge) in enumerate(comps):
        keep[i + 1] = area >= big * 0.03 and not (edge and area < big * 0.25)
    m = Image.fromarray((keep[lab] * 255).astype(np.uint8)).resize(im.size, Image.NEAREST)
    # 덩어리 둘레를 조금 넓혀 외곽선이 잘리지 않게
    from PIL import ImageFilter
    m = m.filter(ImageFilter.MaxFilter(9))
    out = im.copy()
    out.putalpha(Image.fromarray(np.minimum(np.array(im.getchannel('A')), np.array(m))))
    return out


def trim(im, keep_bits=False):
    if not keep_bits:
        im = clean(im)
    box = im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    return im.crop(box) if box else im


def shrink(src, w, h):
    return src.convert('RGBa').resize((max(1, w), max(1, h)), Image.LANCZOS).convert('RGBA')


def save(im, name):
    out = os.path.join(OUT, name + '.png')
    im.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(out, optimize=True)
    return out


def place(src, W, H, fit_w, fit_h, bottom):
    """W×H 칸의 아래쪽 가운데에 (가로 fit_w · 세로 fit_h 비율 안에서) 놓는다"""
    k = min(W * fit_w / src.width, H * fit_h / src.height)
    small = shrink(src, round(src.width * k), round(src.height * k))
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    canvas.paste(small, ((W - small.width) // 2, H - bottom - small.height))
    return canvas


def sprite(name, src):
    src = trim(src, name in KEEP_BITS)
    if name.startswith(('icon-', 'menu-', 'fish-', 'title-', 'tre-')):
        return place(src, 96, 96, 0.92, 0.92, 4)
    if name.startswith('guest-'):
        # 손님 얼굴 (가슴 위): 잘린 아래 변을 칸 바닥에 붙인다
        return place(src, 192, 192, 0.98, 0.98, 0)
    if name.startswith('n-'):
        return place(src, 192, 272, 0.92, 0.96, 6)
    if name.startswith('w-wall-'):
        # 돌담 토막: 가로를 꽉 채운다 (장면에서 옆 토막과 맞닿게)
        return place(src, 192, 104, 1.0, 1.0, 0)
    if name == 'w-post':
        return place(src, 96, 112, 1.0, 1.0, 0)
    if name == 'g-lock':
        return place(src, 192, 192, 0.98, 0.98, 2)
    if name == 'fx-upgrade':
        # 비계: 건물 그림 위에 덮는다 (1×1 건물 그림과 같은 192×272, 2×2 건물에는 늘려서)
        return place(src, 192, 272, 1.0, 0.86, 4)
    if name.startswith('fx-'):
        return place(src, 128, 128, 0.96, 0.96, 2)
    if name.startswith('g-'):
        return place(src, 96, 96, 0.96, 0.96, 2)
    if name == 'b-road-1':
        # 길: 칸을 꽉 채우는 바닥 (위로 솟지 않는다)
        tile = shrink(src, 192, 192)
        canvas = Image.new('RGBA', (192, 272), (0, 0, 0, 0))
        canvas.paste(tile, (0, 80))
        return canvas
    t = name.split('-')[1] if name.startswith('b-') else ''
    big = t in BIG or name == 'site-2'
    W, H = (384, 544) if big else (192, 272)
    if name.startswith('site-'):
        return place(src, W, H, 0.98, 0.72, 6)
    if t in ('paddy', 'melon'):
        return place(src, W, H, 0.98, 0.72, 8)
    if t == 'orchard':
        return place(src, W, H, 0.98, 0.8, 8)
    if t == 'lake':
        # 호수: 2×2 칸의 바닥을 채운다
        return place(src, W, H, 0.98, 0.7, 6)
    if t in ('straw', 'jangdok', 'firewood', 'fruitbasket', 'tangerine'):
        # 작은 소품
        return place(src, W, H, 0.62, 0.6, 12)
    if t == 'snare':
        # 덫: 낮고 넓은 물건
        return place(src, W, H, 0.94, 0.62, 10)
    if name.startswith('b-gift_') or name.startswith('b-mon_'):
        return place(src, W, H, 0.84, 0.9, 10)
    kind_deco = t in ('tree', 'haystack', 'flower', 'scarecrow', 'stonewall', 'bench', 'lantern', 'well', 'jangseung', 'sotdae', 'pond', 'stonetower',
                      'persimmon', 'hut', 'laundry', 'coop', 'prize_angler', 'prize_lantern', 'prize_stall',
                      'prize_gourd', 'prize_drum', 'prize_beacon', 'prize_haetae', 'prize_ginseng', 'prize_shell',
                      'fest_lantern', 'fest_kite', 'fest_mask', 'fest_arch')
    if kind_deco:
        return place(src, W, H, 0.86, 0.92, 10)
    return place(src, W, H, 0.98, 0.96, 8)


def bubble(res, icon):
    """수확 방울 128×148: 흰 동그라미 + 아래 꼬리 + 굵은 갈색 외곽선, 가운데에 자원 아이콘"""
    S = 4
    W, H = 128 * S, 148 * S
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx, cy, r = W // 2, 60 * S, 54 * S
    tail = [(cx - 18 * S, cy + r - 22 * S), (cx + 18 * S, cy + r - 22 * S), (cx, H - 6 * S)]
    lw = 6 * S
    d.ellipse((cx - r - lw, cy - r - lw, cx + r + lw, cy + r + lw), fill=OUTLINE)
    d.polygon([(x, y + (lw if i == 2 else 0)) for i, (x, y) in enumerate(tail)], fill=OUTLINE)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 255, 255, 255))
    d.polygon(tail, fill=(255, 255, 255, 255))
    im = shrink(im, 128, 148)
    ic = shrink(icon, 80, 80)
    im.alpha_composite(ic, (64 - 40, 60 - 40))
    return im


def card():
    src = Image.open(os.path.join(SHEETS, 'card.png')).convert('RGB')
    w = round(src.height * 1.6)
    x = (src.width - w) // 2
    im = src.crop((x, 0, x + w, src.height)).resize((640, 400), Image.LANCZOS)
    im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(CARD_OUT, optimize=True)
    return CARD_OUT


def grass():
    """땅 바닥 무늬: 이어 붙는 풀밭 192×192 (마을 담요 초록 쪽으로 색을 맞춘다)"""
    src = Image.open(os.path.join(SHEETS, 'grass.png')).convert('RGB').resize((192, 192), Image.LANCZOS)
    tone = Image.new('RGB', src.size, (124, 192, 138))
    return Image.blend(src, tone, 0.45).convert('RGBA')


def yard():
    """마을 땅 바닥 무늬: 다져진 마당 흙, 이어 붙는 640×640 (장면 5칸).
    원본의 짙은 흙 얼룩은 가장자리에서 잘려 이음새가 보이므로 바탕색으로 메운다 (풀포기 · 조약돌 · 잔금은 남긴다)"""
    import numpy as np
    from PIL import ImageFilter
    a = np.asarray(Image.open(os.path.join(SHEETS, 'yard.png')).convert('RGB')).astype(np.float32)
    d = np.array([227, 192, 138], np.float32) - a
    dark = d.sum(2) / 3.0                           # 바탕보다 어두운 정도
    off = np.abs(d - dark[..., None]).max(2)        # 흙빛 축에서 벗어난 정도 (풀 · 돌은 크다)
    m = Image.fromarray((((dark > 1) & (dark < 30) & (off < 9)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    out = a + d * (np.asarray(m).astype(np.float32) / 255)[..., None]
    return Image.fromarray(out.clip(0, 255).astype(np.uint8)).resize((640, 640), Image.LANCZOS).convert('RGBA')


def meadow():
    """땅 밖 들판 무늬: 이어 붙는 384×384 (장면 4칸). 마을 밖 초록(MATGO.matDark #5FA772) 쪽으로 색을 맞춰 땅보다 차분하게"""
    src = Image.open(os.path.join(SHEETS, 'meadow.png')).convert('RGB').resize((384, 384), Image.LANCZOS)
    tone = Image.new('RGB', src.size, (95, 167, 114))
    return Image.blend(src, tone, 0.3).convert('RGBA')


def locked():
    """다음 확장으로 열릴 땅의 바닥 무늬: 이어 붙는 384×384 (장면 4칸), 우거진 풀밭. 땅 밖 들판 초록 쪽으로 조금 섞어 튀지 않게"""
    src = Image.open(os.path.join(SHEETS, 'locked.png')).convert('RGB').resize((384, 384), Image.LANCZOS)
    tone = Image.new('RGB', src.size, (95, 167, 114))
    return Image.blend(src, tone, 0.22).convert('RGBA')


def pond():
    """낚시 창(.pond-view)의 연못 바탕 640×394: fishing 시트 왼쪽 둥근 네모의 안쪽만 (테두리 · 둥근 모서리는 CSS 가 그린다)"""
    src = Image.open(os.path.join(SHEETS, 'fishing.png')).convert('RGBA').crop((96, 142, 909, 642))
    bg = Image.new('RGBA', src.size, (120, 196, 194, 255))
    bg.alpha_composite(src)
    return bg.resize((640, 394), Image.LANCZOS)


def extras():
    """BOXES 의 그림 + 연못 바탕"""
    made = []
    for sheet, boxes in BOXES.items():
        im = Image.open(os.path.join(SHEETS, sheet + '.png')).convert('RGBA')
        for name, box in boxes.items():
            cell = im.crop(box)
            if name.startswith('bobber'):
                made.append(save(place(cell.crop(cell.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()), 128, 128, 0.98, 0.98, 1), name))
            else:
                made.append(save(sprite(name, cell), name))
    made.append(save(pond(), 'pond'))
    return made


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    made = []
    icons = {}
    for sheet, (kind, names) in SHEET.items():
        im = Image.open(os.path.join(SHEETS, sheet + '.png')).convert('RGBA')
        for name, cell in zip(names, cells(kind, im)):
            if not name:
                continue
            sp = sprite(name, cell)
            if name.startswith('icon-'):
                icons[name[5:]] = sp
            made.append(save(sp, name))
    for res in BUBBLES:
        made.append(save(bubble(res, trim(icons[res])), f'bubble-{res}'))
    made.append(save(grass(), 'tile-grass'))
    made.append(save(meadow(), 'tile-meadow'))
    made.append(save(yard(), 'tile-yard'))
    made.append(save(locked(), 'tile-locked'))
    made += extras()
    made.append(card())
    total = sum(os.path.getsize(f) for f in made)
    print(f'{len(made)} files, {total // 1024} KB')
