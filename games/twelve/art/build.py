"""SpriteCook 원본 → 게임이 쓰는 그림(public/art/*.png). 시아돌격대·시아핑거 art/build.py 와 같은 방식.

쓰는 법 (games/twelve 에서):  python art/build.py
- 원본은 저장소에 넣지 않는다 (art/raw 는 .gitignore). 다시 만들려면 art/ids.tsv 의 asset id 로 SpriteCook 에서 받아 art/raw/<이름>.png 로 둔다.
  원본이 없는 그림은 건너뛰고(이미 만든 public/art 파일을 그대로 둔다) 목록만 다시 적는다.
- 낱개 그림(SIZES): 투명 여백을 잘라 칸 가운데에 맞춘다. BODY 에 적은 그림은 가장 큰 덩어리만 남긴다(둘레에 떠 있는 것을 뺀다).
- 시트(SHEETS): 한 장에 여러 칸을 그린 것. 빈 줄을 찾아 칸으로 나눈 뒤 낱개 그림처럼 맞춘다. 이름이 '<이름>@<n>' 이면 같은 이름끼리 가로로 이어 붙인 시트가 된다(exit = 잠김 · 열림).
- 대원(HEROES + move-<id>): 서기 시트(한 줄에 앞 · 옆 · 뒤)와 대원마다의 동작 시트(걷기 A · B · 공격 · 구르기 × 앞 · 옆 · 뒤)를 모아
  hero-<id>.png (가로 5칸 × 세로 3줄, 칸 HERO×HERO) 를 만든다. 발끝을 맞추고, 구르기 칸은 공의 가운데를 ROLL_CY 에 둔다.
- 보스 공격 동작(atk-<id>) · 벽/느린 바닥 무늬(tiles — 이어 붙게 다듬는다) · 글자가 붙어 나온 아이콘 시트(LABELED)도 여기서 자른다.
- 오토타일셋(ts-* → wt-rNN · st-*: 칸 크기만 줄인다) · 장식 시트(deco-rNN: 칸마다 잘라 아래 가운데에 맞춘다)도 여기서 만든다.
- 걷기(walk-<id>): 앞 · 뒤 8칸 움직임을 칸 크기로 줄여 잇는다. 끝없는 탑(wt-tower · deco-tower · exit-tower · tower-scene) · 쉼터(camp · ui-*)도 여기서 만든다.
- 장면(SCENES): 배경이 있는 그림. 비율에 맞게 잘라 줄인다. 로비 카드(shared/images/card-twelve.png)도 여기서 만든다.
- 지형 바닥(floor-r01~r12)은 시아핑거가 만든 것(games/finger/public/art)을 그대로 복사한다 — 같은 열두 지형이다. asset id 는 핑거의 목록에서 옮겨 적는다.
- 256색 팔레트 PNG 로 저장하고 spritecook-assets.json 을 새로 적는다.
- 만든 다음 src/scenes/art.ts 의 ART_FILES 에 이름을 적어야 게임이 쓴다.
"""
import hashlib
import json
import os
import shutil
from PIL import Image, ImageChops, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')
OUT = os.path.join(HERE, '..', 'public', 'art')
MANIFEST = os.path.join(HERE, '..', 'spritecook-assets.json')
FINGER = os.path.join(HERE, '..', '..', 'finger')
# 로비 · 게임은 이 PNG 옆의 같은 이름 .webp 를 받는다 → 다시 만들면 저장소 맨 위에서 python scripts/make-webp.py shared/images/card-twelve.png (scripts/check-webp.mjs 가 확인)
CARD = os.path.join(HERE, '..', '..', '..', 'shared', 'images', 'card-twelve.png')
FIT = 0.97
MODEL = 'gemini-nano-banana-2.1'

SIZES = {'b-final': (512, 512)}
BODY = {'b-final'}
LABEL = {'b-final': '최종보스 어둑시니 (gpt-image-2 low · 화풍 참고 야광귀·염라대왕·저승사자 · 둘레의 열쇠는 build.py 가 뺀다)'}
FLOORS = [f'floor-r{n:02d}' for n in range(1, 13)]

# 대원: 시트 이름 → 줄마다의 대원 id (한 줄 = 앞 · 옆 · 뒤)
HERO = 192
HEROES = {
    'heroA': ['rat', 'ox', 'tiger', 'rabbit'],
    'heroB': ['dragon', 'snake', 'horse', 'sheep'],
    'heroC': ['monkey', 'rooster', 'dog', 'pig'],
    'heroCat': ['cat'],
}

# 대원 동작 시트 move-<id> (가로 4칸: 걷기 A · 걷기 B · 공격 · 구르기, 세로: 앞 · 옆 · 뒤). 줄 수가 4인 그림은 쓸 줄 번호를 적는다
HERO_COLS = 5  # hero-<id>.png 의 가로 칸: 서기 · 걷기 A · 걷기 B · 공격 · 구르기
MOVE_ROWS = {'dragon': (4, [0, 1, 3]), 'snake': (4, [0, 1, 3]), 'horse': (4, [0, 1, 3]), 'pig': (4, [0, 1, 3]), 'rooster': (4, [0, 1, 3])}
# 뒷모습 걷기 · 공격 칸이 옆모습으로 나온 대원: 뒷모습은 서기 칸을 그대로 쓴다
MOVE_CUTS = {'rooster': [0, 288, 545, 777, 1024]}
BACK_STAND_ONLY = {'dragon'}
# 동작 시트의 첫 칸이 '서기'인 대원 (예전 서기 그림을 이것으로 바꾼다 — 닭: 뒷모습 외곽선): 칸 = 서기 · 걷기 · 공격 · 구르기
STAND_FROM_MOVE = {'rooster'}
ROLL_CY = 130  # 구르기 칸에서 공의 가운데 높이 (art.ts 의 HERO_ROLL_ORIGIN = 130 / 192)

# 보스 공격 동작 atk-<id> (가로 2칸: 예고 · 내려치기) → b-<id>-atk.png (칸 BOSS_ATK)
BOSS_ATK = 448
BOSSES = ['bigDokkaebi', 'dueoksini', 'bulgasal', 'jangsanbeom', 'centipede', 'gumiho', 'guardCaptain', 'yagwanggwi', 'imugi', 'reaper', 'gangcheori', 'yeomra', 'final']

# 벽 · 느린 바닥 무늬 (tiles 시트 4x4, 흰 틈 — 칸 가운데를 잘라 이어 붙는 무늬로 만든다)
TILE_OUT = 240
TILES = [f'wall-r{n:02d}' for n in range(1, 13)] + ['slow-water', 'slow-mud', 'slow-poison', 'slow-fire']

# 오토타일셋 (SpriteCook generate_tileset — detailed · topdown · 15-piece · 128px, 4x4 한 장): 벽 12 + 느린 바닥 4
# 게임 칸(60px)의 두 배인 120px 칸으로 줄인다 → wt-rNN.png · st-<종류>.png (480x480). 칸 배치는 그대로 (art.ts 의 DUAL_FRAME)
TS_CELL = 120
TILESETS = {**{f'ts-r{n:02d}': f'wt-r{n:02d}' for n in range(1, 13)}, **{f'ts-{k}': f'st-{k}' for k in ('water', 'mud', 'poison', 'fire')}, 'ts-tower': 'wt-tower'}
# 장식 시트 deco-rNN (4x4: 위 두 줄 = 바닥 장식 8, 아래 두 줄 = 큰 장식 8) → deco-rNN.png (칸 DECO_CELL, 칸 아래 가운데에 맞춘다)
DECO_CELL = 128

# 글자가 붙어 나온 아이콘 시트 (칸 아래의 글자를 잘라 낸다): 이름 → (열, 행, 칸 이름)
LABELED = {'uicons': (4, 4, ['ic-u-rat', 'ic-u-ox', 'ic-u-tiger', 'ic-u-rabbit', 'ic-u-dragon', 'ic-u-snake', 'ic-u-horse', 'ic-u-sheep',
                             'ic-u-monkey', 'ic-u-rooster', 'ic-u-dog', 'ic-u-pig', 'ic-u-cat', 'ic-roll', None, None])}
WEAPON_KINDS = ['sword', 'spear', 'bow', 'fan']

# 시트: 이름 → (열, 행, 칸 이름 — 왼쪽 위부터 가로로. None 은 쓰지 않는 칸)
SHEETS = {
    'enemyA': (2, 2, ['e-mud', 'e-lynx', 'e-shade', 'e-catfish']),
    'enemyB': (2, 2, ['e-toad', 'e-bomber', 'e-sleeper', 'e-acorn']),
    'enemyC': (2, 2, ['e-yaksha', 'e-ferryman', 'e-firecart', 'chest']),
    'icons1': (4, 4, ['ic-sword', 'ic-spear', 'ic-bow', 'ic-fan', 'ic-armor', 'ic-acc-mp', 'ic-acc-speed', 'ic-acc-crit',
                      'ic-acc-potion', 'ic-acc-coin', 'ic-star', 'ic-hp', 'ic-mp', 'ic-stone', 'ic-key', 'ic-coin']),
    'icons2': (4, 4, ['ic-sk-triple', 'ic-sk-dash', 'ic-sk-spin', 'ic-sk-throw', 'ic-sk-rain', 'ic-sk-fork', 'ic-sk-tornado', 'ic-sk-bolt',
                      None, 'exit@0', 'exit@1', 'p-arrow', None, 'p-orb', 'p-fire', 'fx-slash']),
    'eliteA': (2, 2, ['e-club-elite', 'e-fox-elite', 'e-water-elite', 'e-bamboo-elite']),
    'eliteB': (2, 2, ['e-lynx-elite', 'e-spirit-elite', 'e-wisp-elite', 'e-guard-elite']),
    'eliteC': (2, 1, ['e-skeleton-elite', 'e-shade']),
    'fx2': (4, 4, ['fx-thrust', 'fx-spin', 'fx-rain', 'fx-wind', 'fx-poison', 'fx-bolt', 'p-spear', 'fx-pool',
                   'fx-flame', 'fx-gust', 'p-pollen', 'p-burr', 'fx-arrowfall', 'fx-claw', 'p-foxorb', 'fx-shock']),
    # 갑옷 등급 아이콘 12 (나무 → 여의) + 쉼터 아이콘 4 (상점 · 대장간 · 가방 · 쉼터) — 2026-12-17
    'armors': (4, 4, [f'ic-a-{t}' for t in range(12)] + ['ic-shop', 'ic-forge', 'ic-bag', 'ic-camp']),
    # 보스 공격 효과 16 (예고가 끝나 터지는 순간 그 범위에 그린다 — art.ts 의 BOSS_FX): 둥근 것 8 · 줄 6 · 부채꼴 2
    'bossfx': (4, 4, ['bfx-crack', 'bfx-mud', 'bfx-paw', 'bfx-arrows', 'bfx-venom', 'bfx-wisp', 'bfx-dark', 'bfx-seal',
                      'bfx-spike', 'bfx-legs', 'bfx-wave', 'bfx-breath', 'bfx-dash', 'bfx-beam', 'bfx-scythe', 'bfx-swipe']),
    # 무기 등급 아이콘: 줄 = 칼 · 창 · 활 · 부채, 칸 = 등급 (시트마다 4등급)
    **{f'wtier{n + 1}': (4, 4, [f'ic-w-{k}-{n * 4 + t}' for k in WEAPON_KINDS for t in range(4)]) for n in range(3)},
}
# 칸 크기 (이름의 앞머리로 찾는다 — 위에서부터 먼저 맞는 것)
CELL = [('bfx-spike', (256, 96)), ('bfx-legs', (256, 96)), ('bfx-wave', (160, 128)), ('bfx-breath', (256, 112)), ('bfx-dash', (256, 80)), ('bfx-beam', (256, 96)),
        ('bfx-scythe', (128, 192)), ('bfx-swipe', (128, 192)), ('bfx-', (192, 192)),
        ('e-', (192, 192)), ('fx-thrust', (192, 64)), ('fx-spin', (256, 256)), ('fx-rain', (160, 160)), ('fx-wind', (192, 192)),
        ('fx-poison', (192, 192)), ('fx-bolt', (128, 64)), ('fx-pool', (160, 128)), ('fx-flame', (128, 128)), ('fx-gust', (160, 96)), ('p-pollen', (72, 72)),
        ('p-burr', (72, 72)), ('fx-arrowfall', (40, 128)), ('fx-claw', (128, 128)), ('p-foxorb', (112, 96)), ('fx-shock', (256, 256)), ('chest', (128, 128)), ('ic-', (96, 96)), ('exit', (180, 180)), ('p-arrow', (128, 40)), ('p-spear', (144, 40)),
        ('p-orb', (72, 72)), ('p-fire', (112, 72)), ('fx-slash', (192, 192))]
# 오른쪽(0도)을 보도록 돌려 놓는 그림: 시계 반대 방향 각도
TURN = {'p-fire': 135}
NOTE = {
    'e-mud': '2지형 진흙 요괴', 'e-lynx': '3지형 살쾡이 요괴', 'e-shade': '4지형 그슨대', 'e-catfish': '5지형 메기 요괴',
    'e-toad': '6지형 독두꺼비', 'e-bomber': '7지형 화약 도깨비', 'e-sleeper': '8지형 가위 귀신', 'e-acorn': '9지형 잔나비 요괴',
    'e-yaksha': '10지형 야차', 'e-ferryman': '11지형 뱃사공 망령', 'e-firecart': '12지형 화차', 'chest': '숨은 상자',
    'exit': '출구 봉인 문 (가로 2칸: 잠김 · 열림)', 'p-arrow': '화살', 'p-spear': '던진 창', 'p-orb': '마법 구슬', 'p-fire': '요괴 불', 'fx-slash': '베기 자국',
    'ic-sword': '칼', 'ic-spear': '창', 'ic-bow': '활', 'ic-fan': '부채', 'ic-armor': '갑옷', 'ic-acc-mp': '마력 구슬', 'ic-acc-speed': '바람 방울',
    'ic-acc-crit': '매의 눈', 'ic-acc-potion': '약초 주머니', 'ic-acc-coin': '복주머니', 'ic-star': '지형의 별', 'ic-hp': '체력 물약', 'ic-mp': '마력 물약',
    'ic-stone': '강화석', 'ic-key': '지형 열쇠', 'ic-coin': '엽전', 'ic-sk-triple': '연속 베기', 'ic-sk-dash': '돌진 베기', 'ic-sk-spin': '회전 베기',
    'ic-sk-throw': '창 던지기', 'ic-sk-rain': '화살 비', 'ic-sk-fork': '세 갈래 화살', 'ic-sk-tornado': '회오리바람', 'ic-sk-bolt': '번개',
    'e-club-elite': '정예 방망이 도깨비', 'e-fox-elite': '정예 여우불', 'e-water-elite': '정예 물귀신', 'e-bamboo-elite': '정예 죽순 요괴', 'e-lynx-elite': '정예 살쾡이 요괴',
    'e-spirit-elite': '정예 원혼', 'e-wisp-elite': '정예 도깨비불', 'e-guard-elite': '정예 수문장 요괴', 'e-skeleton-elite': '정예 해골 병사',
    'fx-thrust': '찌르기 자국', 'fx-spin': '회전 자국', 'fx-rain': '화살 비', 'fx-wind': '회오리', 'fx-poison': '독안개', 'fx-bolt': '번개 한 마디', 'fx-pool': '독 웅덩이',
    'fx-flame': '불길', 'fx-gust': '골바람 줄기', 'p-pollen': '졸음 꽃가루', 'p-burr': '밤송이', 'fx-arrowfall': '떨어지는 화살', 'fx-claw': '할퀸 자국', 'p-foxorb': '여우구슬',
    'fx-shock': '충격 고리 (고유 스킬 · 보스 내려치기)',
    **{f'ic-w-{k}-{t}': f'{w} {t + 1}등급' for k, w in zip(WEAPON_KINDS, ['칼', '창', '활', '부채']) for t in range(12)},
    **{f'ic-a-{t}': f'갑옷 {t + 1}등급' for t in range(12)},
    'ic-shop': '쉼터 상점 아이콘', 'ic-forge': '쉼터 대장간 아이콘', 'ic-bag': '가방 아이콘', 'ic-camp': '쉼터 아이콘',
    'bfx-crack': '보스 내려찍기 (갈라진 땅)', 'bfx-mud': '두억시니 진흙 덩이', 'bfx-paw': '장산범 뛰어들기 (발자국)', 'bfx-arrows': '수문장 대장 화살 비',
    'bfx-venom': '구미호 독불', 'bfx-wisp': '야광귀 도깨비불', 'bfx-dark': '어둑시니 어둠', 'bfx-seal': '염라대왕 판결 (깨지는 인장)',
    'bfx-spike': '불가살 쇠가시 줄', 'bfx-legs': '왕지네 다리 훑기', 'bfx-wave': '이무기 물결', 'bfx-breath': '강철이 불숨', 'bfx-dash': '보스 돌진 자국',
    'bfx-beam': '어둑시니 어둠 줄기', 'bfx-scythe': '저승사자 낫 베기', 'bfx-swipe': '보스 휩쓸기',
}

# 장면: 이름 → (원본, 너비, 높이, 가로 맞춤 0~1, 세로 맞춤 0~1, 설명). 원본을 이 비율로 잘라 줄인다
SCENE_W, SCENE_H = 720, 400
SCENES = {
    **{f'story-{i}': (f'story-{i}', SCENE_W, SCENE_H, 0.5, 0.5, t) for i, t in enumerate(['십이지가 요괴를 봉인', '봉인이 풀려 요괴가 쏟아짐', '우두머리 요괴들이 열쇠를 차지', '쥐·소·호랑이가 길을 나섬'], 1)},
    **{f'ending-{i}': (f'ending-{i}', SCENE_W, SCENE_H, 0.5, 0.5, t) for i, t in enumerate(['흩어지는 어둑시니와 열두 열쇠', '아침을 맞은 열두 대원', '다시 흔들리는 봉인', '봉인 아래의 더 깊은 어둠'], 1)},
    **{f'finale-{i}': (f'finale-{i}', SCENE_W, SCENE_H, 0.5, 0.5, t) for i, t in enumerate(['무릎 꿇은 어둑시니', '열두 열쇠로 다시 잠긴 봉인', '제자리로 돌아간 요괴들과 달', '손을 흔드는 열두 대원'], 1)},
    'cat-scene': ('cat-scene', 720, 320, 0.5, 0.42, '쉼터에 헐레벌떡 달려온 고양이'),
    'main': ('main', SCENE_W, SCENE_H, 0.5, 0.5, '메인 화면 그림: 열두 길 앞에 선 대원 셋'),
    'shop': ('shop', 720, 320, 0.5, 0.55, '상점 화면 그림 (너구리 상인의 좌판)'),
    'forge': ('forge', 720, 320, 0.5, 0.6, '대장간 화면 그림 (곰 대장장이의 화덕)'),
    'tower-scene': ('tower-scene', 720, 320, 0.5, 0.35, '끝없는 탑 화면 그림 (달밤의 탑 입구)'),
    'camp': ('camp-scene', 720, 240, 0.5, 0.72, '쉼터 카드 그림 (천막과 모닥불이 있는 야영지)'),
}
CARD_BOX = (640, 400, 0.3, 0.5)
# 2026-12-18: 앞 · 뒤 걷기 8칸 (walk-<id>.png, 가로 8칸 × 세로 2줄: 앞 · 뒤, 칸 HERO). 원본 = hero-<id>.png 의 서기 칸(192 → 576)을 animate_game_art(detailed 8칸)로 움직인 것
# (art/raw/walk/walk-<id>-<front|back>.png, 5120x640). 한 칸 640 을 192 로 줄이면 서기 칸과 같은 자리 · 같은 크기가 된다 (발끝 189)
WALK_FRAMES = 8
WALK_HEROES = [h for hs in HEROES.values() for h in hs]
# 걷기 칸의 발끝: 서기 칸의 발끝 줄(188)에서 위로 WALK_LIFT, 아래로 WALK_SINK 까지만 둔다. animate 결과는 칸마다 몸이 통째로 떠오르기도 해서
# (닭 뒷모습은 20px 까지) 그대로 쓰면 걷다가 덜컥 내려앉는다 — 걸을 때는 한 발이 늘 땅에 있으니 칸을 통째로 내려 맞춘다
WALK_FEET = 188
WALK_LIFT = 3
WALK_SINK = 1
# 끝없는 탑 전용 그림: 벽 오토타일셋 · 장식 시트 · 위층 계단(출구 2칸: 잠김 · 열림) · 입구 장면. 쉼터: 야영지 장면 + 나무 판 틀 · 단추 (ui-kit 한 장을 덩어리로 나눈다)
UI_PANEL_EDGE = 34  # ui-panel 의 테두리 두께 (ui/skin.ts 의 border-image 34 와 같다)
FLOOR_TOWER = 320  # 끝없는 탑의 바닥 무늬 (이어 붙는 320px — floor-rNN 과 같은 크기)
UI_PARTS = {'ui-panel': 420, 'ui-btn': 240, 'ui-btn-gold': 240, 'ui-sign': 240}  # 이름 → 너비 (ui-kit 의 위에서부터: 틀 · 단추 · 금빛 단추 · 매단 팻말)


def sha12(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()[:12]


def body(src):
    """바깥 투명한 곳에서 떨어져 있는 작은 덩어리를 지운다: 가운데 점에서 이어진 불투명한 곳만 남긴다"""
    a = src.getchannel('A').point(lambda v: 255 if v > 8 else 0)
    ImageDraw.floodfill(a, (a.width // 2, a.height // 2), 128)
    keep = a.point(lambda v: 255 if v == 128 else 0)
    out = src.copy()
    out.putalpha(Image.composite(src.getchannel('A'), Image.new('L', src.size, 0), keep))
    return out


def trim(src):
    box = src.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    return src.crop(box) if box else src


def shrink(src, s):
    nw, nh = max(1, round(src.width * s)), max(1, round(src.height * s))
    return src.convert('RGBa').resize((nw, nh), Image.LANCZOS).convert('RGBA')


def fit(src, w, h):
    src = trim(src)
    small = shrink(src, min(w * FIT / src.width, h * FIT / src.height))
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    canvas.paste(small, ((w - small.width) // 2, (h - small.height) // 2))
    return canvas


def walk_ground(f):
    """걷기 한 칸(HERO x HERO)을 위아래로 옮겨 발끝을 WALK_FEET 가까이에 둔다 (위쪽이 잘리면 그만큼만)"""
    box = f.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
    if not box:
        return f
    top, bottom = box[1], box[3] - 1
    dy = max(WALK_FEET - WALK_LIFT - bottom, 0) or -min(max(bottom - WALK_FEET - WALK_SINK, 0), top)
    if not dy:
        return f
    out = Image.new('RGBA', f.size, (0, 0, 0, 0))
    out.paste(f, (0, dy))
    return out


def save(img, out):
    img.quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(out, optimize=True)


def bands(src, n, vertical):
    """그림이 있는 줄(vertical) 또는 칸의 범위 n 개: 빈 틈으로 나누고, 더 많이 나뉘면 가장 좁은 틈부터 잇는다"""
    a = src.getchannel('A').point(lambda v: 255 if v > 40 else 0)
    if not vertical:
        a = a.transpose(Image.Transpose.TRANSPOSE)
    w, h = a.size
    data = a.tobytes()
    on = [any(data[y * w:(y + 1) * w]) for y in range(h)]
    runs = []
    for y, v in enumerate(on):
        if v and (not runs or runs[-1][1] != y):
            runs.append([y, y + 1])
        elif v:
            runs[-1][1] = y + 1
    runs = [r for r in runs if r[1] - r[0] > 2]
    while len(runs) > n:
        i = min(range(len(runs) - 1), key=lambda k: runs[k + 1][0] - runs[k][1])
        runs[i:i + 2] = [[runs[i][0], runs[i + 1][1]]]
    if len(runs) < n:
        # 그림끼리 닿아 빈 틈이 모자라면 같은 너비로 나눈다
        print(f'  빈 틈이 모자라 같은 크기 {n} 칸으로 나눈다 ({len(runs)} 덩어리)')
        return [[round(h * i / n), round(h * (i + 1) / n)] for i in range(n)]
    return runs


def cells(src, cols, rows):
    """시트를 칸으로 나눈다 (왼쪽 위부터 가로로)"""
    out = []
    for y0, y1 in bands(src, rows, True):
        row = src.crop((0, y0, src.width, y1))
        for x0, x1 in bands(row, cols, False):
            out.append(trim(row.crop((x0, 0, x1, row.height))))
    return out


def grid_cells(src, cols, rows, keep=0.86):
    """틈이 흰 시트(배경 있음)를 같은 크기 칸으로 나눠 칸 가운데(keep 비율)만 잘라 낸다"""
    cw, ch = src.width / cols, src.height / rows
    out = []
    for r in range(rows):
        for c in range(cols):
            mx, my = cw * (1 - keep) / 2, ch * (1 - keep) / 2
            out.append(src.crop((round(c * cw + mx), round(r * ch + my), round((c + 1) * cw - mx), round((r + 1) * ch - my))))
    return out


def seamless(img, size):
    """이어 붙는 무늬로: 절반 밀어 놓은 그림과 섞는다 (가운데는 원래 그림, 가장자리는 밀어 놓은 그림의 가운데)"""
    img = img.convert('RGB').resize((size, size), Image.LANCZOS)
    moved = ImageChops.offset(img, size // 2, size // 2)
    edge = size * 0.22
    ramp = [min(1.0, min(i, size - 1 - i) / edge) for i in range(size)]
    mask = Image.new('L', (size, size))
    mask.putdata([round(255 * min(ramp[x], ramp[y])) for y in range(size) for x in range(size)])
    return Image.composite(img, moved, mask)


def labeled_cells(src, cols, rows):
    """칸 아래에 글자가 붙은 시트: 줄마다 그림 띠와 글자 띠가 번갈아 나온다 → 그림 띠만 쓴다"""
    out = []
    ys = bands(src, rows * 2, True)
    for y0, y1 in ys[0::2]:
        row = src.crop((0, y0, src.width, y1))
        for x0, x1 in bands(row, cols, False):
            out.append(trim(row.crop((x0, 0, x1, row.height))))
    return out


def hero_sheet(stand, move, hero):
    """대원 시트 (가로 5칸 × 세로 3줄): 서기(예전 그림) + 걷기 A · B · 공격 · 구르기(동작 시트). 줄 = 앞 · 옆 · 뒤"""
    nrows, use = MOVE_ROWS.get(hero, (3, [0, 1, 2]))
    if hero in MOVE_CUTS:
        # 줄끼리 닿아 있는 그림: 적어 둔 높이에서 줄을 나눈다
        cuts = MOVE_CUTS[hero]
        cells4 = []
        for y0, y1 in zip(cuts, cuts[1:]):
            row = move.crop((0, y0, move.width, y1))
            cells4 += [trim(row.crop((x0, 0, x1, row.height))) for x0, x1 in bands(row, 4, False)]
    else:
        cells4 = cells(move, 4, nrows)
    rows = [cells4[r * 4:r * 4 + 4] for r in use]
    if hero in STAND_FROM_MOVE:
        stand = [r[0] for r in rows]
        rows = [[r[1], r[0], r[2], r[3]] for r in rows]
        s1 = s2 = min(HERO * FIT / max(p.width for p in stand), HERO * FIT * 0.94 / max(p.height for p in stand))
    else:
        s1 = min(HERO * FIT / max(p.width for p in stand), HERO * FIT / max(p.height for p in stand))
        # 걷는 모습의 키가 서 있는 모습의 키와 같아지게
        s2 = stand[0].height * s1 / max(rows[0][0].height, rows[0][1].height)
    sheet = Image.new('RGBA', (HERO * HERO_COLS, HERO * 3), (0, 0, 0, 0))

    def put(img, s, col, row, roll=False):
        s = min(s, HERO * FIT / img.width, HERO * FIT / img.height)
        small = shrink(img, s)
        y = row * HERO + (ROLL_CY - small.height // 2 if roll else HERO - 3 - small.height)
        sheet.paste(small, (col * HERO + (HERO - small.width) // 2, max(row * HERO, y)))

    for r in range(3):
        put(stand[r], s1, 0, r)
        back_only = r == 2 and hero in BACK_STAND_ONLY
        for c in range(3):
            if back_only:
                put(stand[r], s1, c + 1, r)
            else:
                put(rows[r][c], s2, c + 1, r)
        put(rows[r][3], s2, 4, r, roll=True)
    return sheet


def cell_size(name):
    return next(size for head, size in CELL if name.startswith(head))


def scene(src, w, h, ax, ay):
    """비율에 맞게 잘라(맞춤 ax · ay) 줄인다"""
    s = max(w / src.width, h / src.height)
    cw, ch = min(src.width, round(w / s)), min(src.height, round(h / s))
    x, y = round((src.width - cw) * ax), round((src.height - ch) * ay)
    return src.crop((x, y, x + cw, y + ch)).resize((w, h), Image.LANCZOS)


def save_scene(img, out):
    # 게임 장면 그림(public/art/*.webp)은 webp 로 (같은 그림이 png 의 약 2/3 크기 — 2026-12-08 속도 개선). 로비 카드는 png 그대로
    if out.endswith('.webp'):
        img.convert('RGB').save(out, 'WEBP', quality=88, method=6)
        return
    img.convert('RGB').quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(out, optimize=True)


# 오토타일셋 손보기 (2026-11-25 전체검사). 마스크 비트 = 왼쪽 위 1 · 오른쪽 위 2 · 왼쪽 아래 4 · 오른쪽 아래 8 → 칸 번호 (art.ts 의 DUAL_FRAME 과 같다)
DUAL_FRAME = [-1, 15, 8, 9, 0, 11, 14, 7, 13, 4, 1, 10, 3, 2, 5, 6]
OUTLINE = (42, 26, 16, 255)
# drop-face: 3/4 시점이라 벽 앞면이 바닥 쪽 사분면을 채운 타일셋 — 위가 벽 · 아래가 바닥인 사분면의 FACE_CUT 줄 아래를
#            '위 벽이 없는 조각'(같은 아래 비트)의 같은 자리로 바꾸고, 잘린 자리에 외곽선을 긋는다 (7지형 성벽)
# fill-full: 꽉 찬 조각(마스크 15)의 구멍을 뒤집은 같은 조각으로 메운다 (10지형)
# mirror-diag: 대각 조각(마스크 6)을 다른 대각 조각(마스크 9)을 좌우로 뒤집은 것으로 바꾼다 (3지형 — 바닥 쪽으로 번진 칸)
TS_FIX = {'wt-r07': ['drop-face'], 'wt-r10': ['fill-full'], 'wt-r03': ['mirror-diag']}
FACE_CUT = 62


def ts_cell(sheet, mask):
    f = DUAL_FRAME[mask]
    return ((f % 4) * TS_CELL, (f // 4) * TS_CELL, (f % 4) * TS_CELL + TS_CELL, (f // 4) * TS_CELL + TS_CELL)


def fix_tileset(name, sheet):
    out = sheet.copy()
    half = TS_CELL // 2
    for fix in TS_FIX.get(name, []):
        if fix == 'drop-face':
            for m in range(1, 16):
                # 바닥인 아래 사분면 위의 벽 비트를 지운 조각 = 앞면이 늘어지지 않은 모양
                src = m & ~(1 if not m & 4 else 0) & ~(2 if not m & 8 else 0)
                if src == m:
                    continue
                cell = sheet.crop(ts_cell(sheet, m))
                ref = sheet.crop(ts_cell(sheet, src)) if src else Image.new('RGBA', (TS_CELL, TS_CELL), (0, 0, 0, 0))
                px, rp = cell.load(), ref.load()
                for qx, bit in ((0, 4), (half, 8)):
                    if m & bit:
                        continue
                    for x in range(qx, qx + half):
                        top = px[x, FACE_CUT - 4][3] > 128
                        for y in range(FACE_CUT, TS_CELL):
                            px[x, y] = rp[x, y]
                        if top and px[x, FACE_CUT][3] < 128:
                            for y in range(FACE_CUT - 3, FACE_CUT):
                                px[x, y] = OUTLINE
                out.paste(cell, ts_cell(sheet, m)[:2])
        elif fix == 'fill-full':
            box = ts_cell(sheet, 15)
            cell = sheet.crop(box)
            under = Image.new('RGBA', cell.size, (0, 0, 0, 0))
            for alt in (cell.transpose(Image.ROTATE_180), cell.transpose(Image.FLIP_TOP_BOTTOM), cell.transpose(Image.FLIP_LEFT_RIGHT)):
                under.alpha_composite(alt)
            under.alpha_composite(cell)
            out.paste(under, box[:2])
        elif fix == 'mirror-diag':
            out.paste(sheet.crop(ts_cell(sheet, 9)).transpose(Image.FLIP_LEFT_RIGHT), ts_cell(sheet, 6)[:2])
    return out


def main():
    ids = dict(line.strip().split('\t') for line in open(os.path.join(HERE, 'ids.tsv'), encoding='utf-8') if '\t' in line)
    assets = []

    def add(src_name, name, size, text, path=None, ext='png'):
        out = path or os.path.join(OUT, f'{name}.{ext}')
        where = 'shared/images/card-twelve.png' if path else f'public/art/{name}.{ext}'
        assets.append({'asset_id': ids[src_name], 'sha12': sha12(out), 'label': f'{name} → {where} ({size[0]}x{size[1]}) · {text}'})

    for name, (w, h) in SIZES.items():
        raw = os.path.join(RAW, name + '.png')
        out = os.path.join(OUT, name + '.png')
        if os.path.exists(raw):
            src = Image.open(raw).convert('RGBA')
            if name in BODY:
                src = body(src)
            save(fit(src, w, h), out)
        add(name, name, (w, h), LABEL.get(name, ''))

    # 대원: 앞 · 옆 · 뒤 세 칸을 같은 배율로, 발끝을 칸 아래에 맞춘다
    for sheet, heroes in HEROES.items():
        raw = os.path.join(RAW, sheet + '.png')
        parts = cells(Image.open(raw).convert('RGBA'), 3, len(heroes)) if os.path.exists(raw) else None
        for i, hero in enumerate(heroes):
            move = os.path.join(RAW, f'move-{hero}.png')
            if parts and os.path.exists(move):
                print(hero)
                save(hero_sheet(parts[i * 3:i * 3 + 3], Image.open(move).convert('RGBA'), hero), os.path.join(OUT, f'hero-{hero}.png'))
            add(f'move-{hero}', f'hero-{hero}', (HERO * HERO_COLS, HERO * 3),
                f'대원 시트 (가로 5칸: 서기 · 걷기 A · 걷기 B · 공격 · 구르기 × 세로 3줄: 앞 · 옆(오른쪽) · 뒤 · {MODEL} · 서기 칸은 {sheet} 시트 {ids[sheet]} · 디자인 참고 shared/images/zodiac)')

    # 용의 뒷모습 공격 칸: 동작 시트의 뒷줄이 옆모습으로 나와 서기 칸을 쓰던 자리(공격 칸 = 가로 3, 세로 2)에 따로 받은 그림을 넣는다.
    # 키는 뒷모습 서기 칸과 같게, 발끝은 칸 아래에. 시트의 다른 칸 · 칸 규격은 그대로다 (트래픽 · 대전 · 벌집이 가져다 쓴다)
    raw = os.path.join(RAW, 'atk-back-dragon.png')
    out = os.path.join(OUT, 'hero-dragon.png')
    if os.path.exists(raw):
        sheet = Image.open(out).convert('RGBA')
        stand = trim(sheet.crop((0, HERO * 2, HERO, HERO * 3)))
        img = trim(body(Image.open(raw).convert('RGBA')))
        small = shrink(img, min(stand.height / img.height, HERO * FIT / img.width))
        x, y = HERO * 3, HERO * 2
        sheet.paste((0, 0, 0, 0), (x, y, x + HERO, y + HERO))
        sheet.paste(small, (x + (HERO - small.width) // 2, y + HERO - 3 - small.height))
        save(sheet, out)
    assets.append({'asset_id': ids['atk-back-dragon'], 'sha12': sha12(out), 'label': 'hero-dragon:back-attack → public/art/hero-dragon.png 의 뒷모습 공격 칸 (가로 3 · 세로 2, 칸 192) · gemini-nano-banana-3 · 뒷모습 서기 칸을 reference 로'})

    # 보스 공격 동작: 예고 · 내려치기 두 칸 (같은 배율)
    for boss in BOSSES:
        raw = os.path.join(RAW, f'atk-{boss}.png')
        name = f'b-{boss}-atk'
        if os.path.exists(raw):
            two = cells(Image.open(raw).convert('RGBA'), 2, 1)
            s = min(BOSS_ATK * FIT / max(p.width for p in two), BOSS_ATK * FIT / max(p.height for p in two))
            strip = Image.new('RGBA', (BOSS_ATK * 2, BOSS_ATK), (0, 0, 0, 0))
            for k, part in enumerate(two):
                small = shrink(part, s)
                strip.paste(small, (k * BOSS_ATK + (BOSS_ATK - small.width) // 2, BOSS_ATK - 6 - small.height))
            save(strip, os.path.join(OUT, name + '.png'))
        add(f'atk-{boss}', name, (BOSS_ATK * 2, BOSS_ATK), f'보스 공격 동작 (가로 2칸: 예고 · 내려치기 · {MODEL} · 보스 그림을 reference 로)')

    # 벽 · 느린 바닥 무늬
    raw = os.path.join(RAW, 'tiles.png')
    if os.path.exists(raw):
        for name, part in zip(TILES, grid_cells(Image.open(raw), 4, 4)):
            seamless(part, TILE_OUT).quantize(64, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(os.path.join(OUT, name + '.png'), optimize=True)
    for name in TILES:
        add('tiles', name, (TILE_OUT, TILE_OUT), f'이어 붙는 {"벽" if name.startswith("wall") else "느린 바닥"} 무늬 (tiles 시트 4x4 의 한 칸 · {MODEL})')

    # 오토타일셋: 칸 크기만 줄인다 (칸 배치 그대로)
    for src_name, name in TILESETS.items():
        raw = os.path.join(RAW, src_name + '.png')
        if os.path.exists(raw):
            src = Image.open(raw).convert('RGBA')
            sheet = src.convert('RGBa').resize((TS_CELL * 4, TS_CELL * 4), Image.LANCZOS).convert('RGBA')
            save(fix_tileset(name, sheet), os.path.join(OUT, name + '.png'))
        add(src_name, name, (TS_CELL * 4, TS_CELL * 4), f'{"끝없는 탑 벽" if name == "wt-tower" else "벽" if name.startswith("wt") else "느린 바닥"} 오토타일셋 (15-piece dual-grid, 4x4 칸 {TS_CELL}px · generate_tileset detailed topdown 128px · {MODEL})')

    # 장식 시트: 칸마다 잘라 아래 가운데에 맞춘다
    for n in range(1, 14):
        name = f'deco-r{n:02d}' if n < 13 else 'deco-tower'
        raw = os.path.join(RAW, name + '.png')
        if os.path.exists(raw):
            print(name)
            atlas = Image.new('RGBA', (DECO_CELL * 4, DECO_CELL * 4), (0, 0, 0, 0))
            for i, part in enumerate(cells(Image.open(raw).convert('RGBA'), 4, 4)):
                small = shrink(part, min(DECO_CELL * FIT / part.width, DECO_CELL * FIT / part.height))
                atlas.paste(small, ((i % 4) * DECO_CELL + (DECO_CELL - small.width) // 2, (i // 4) * DECO_CELL + DECO_CELL - 2 - small.height))
            save(atlas, os.path.join(OUT, name + '.png'))
        add(name, name, (DECO_CELL * 4, DECO_CELL * 4), f'{f"{n}지형" if n < 13 else "끝없는 탑"} 장식 시트 (4x4 칸 {DECO_CELL}px: 위 두 줄 바닥 장식 8 · 아래 두 줄 큰 장식 8 · {MODEL})')

    # 앞 · 뒤 걷기 8칸: 칸마다 640 → HERO 로 줄여 가로로 잇는다 (위 줄 앞 · 아래 줄 뒤)
    for hero in WALK_HEROES:
        raws = [os.path.join(RAW, 'walk', f'walk-{hero}-{d}.png') for d in ('front', 'back')]
        name = f'walk-{hero}'
        if all(os.path.exists(r) for r in raws):
            sheet = Image.new('RGBA', (HERO * WALK_FRAMES, HERO * 2), (0, 0, 0, 0))
            for row, r in enumerate(raws):
                src = Image.open(r).convert('RGBA')
                fw = src.width // WALK_FRAMES
                for k in range(WALK_FRAMES):
                    f = src.crop((k * fw, 0, (k + 1) * fw, src.height)).convert('RGBa').resize((HERO, HERO), Image.LANCZOS).convert('RGBA')
                    # 배경을 지우고 남은 옅은 얼룩을 없앤다
                    f.putalpha(f.getchannel('A').point(lambda v: 0 if v < 24 else v))
                    sheet.paste(walk_ground(f), (k * HERO, row * HERO))
            save(sheet, os.path.join(OUT, name + '.png'))
        add(f'{name}-front', name, (HERO * WALK_FRAMES, HERO * 2),
            f'대원 앞 · 뒤 걷기 (가로 {WALK_FRAMES}칸 × 세로 2줄: 앞 · 뒤, 칸 {HERO} · animate_game_art detailed 8칸 · 원본 = hero-{hero} 의 서기 칸 · 뒤 줄 {ids[name + "-back"]})')

    # 끝없는 탑의 위층 계단 (출구 2칸: 잠김 · 열림)
    raw = os.path.join(RAW, 'exit-tower.png')
    ew, eh = cell_size('exit')
    if os.path.exists(raw):
        strip = Image.new('RGBA', (ew * 2, eh), (0, 0, 0, 0))
        for k, part in enumerate(cells(Image.open(raw).convert('RGBA'), 2, 1)):
            strip.paste(fit(part, ew, eh), (k * ew, 0))
        save(strip, os.path.join(OUT, 'exit-tower.png'))
    add('exit-tower', 'exit-tower', (ew * 2, eh), f'끝없는 탑의 위층 계단 (가로 2칸: 잠김 · 열림 · {MODEL})')

    # 끝없는 탑의 바닥 무늬 (이어 붙게 가장자리를 섞는다)
    raw = os.path.join(RAW, 'floor-tower.png')
    if os.path.exists(raw):
        seamless(Image.open(raw), FLOOR_TOWER).quantize(64, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(os.path.join(OUT, 'floor-tower.png'), optimize=True)
    add('floor-tower', 'floor-tower', (FLOOR_TOWER, FLOOR_TOWER), f'끝없는 탑의 바닥 무늬 (이어 붙는 돌바닥 · {MODEL})')

    # 쉼터 틀 · 단추: ui-kit 한 장을 위에서부터 덩어리로 나눈다 (틀 / 단추 · 금빛 단추 / 매단 팻말)
    raw = os.path.join(RAW, 'ui-kit.png')
    if os.path.exists(raw):
        kit = Image.open(raw).convert('RGBA')
        rows = bands(kit, 3, True)
        parts = [trim(kit.crop((0, rows[0][0], kit.width, rows[0][1])))]
        mid = kit.crop((0, rows[1][0], kit.width, rows[1][1]))
        parts += [trim(mid.crop((x0, 0, x1, mid.height))) for x0, x1 in bands(mid, 2, False)]
        parts.append(trim(kit.crop((0, rows[2][0], kit.width, rows[2][1]))))
        for (name, w), part in zip(UI_PARTS.items(), parts):
            small = shrink(part, w / part.width)
            if name == 'ui-panel':
                # 틀 안쪽 종이의 얼룩을 지운다 (가운데를 늘여 쓰므로 얼룩이 크게 번진다): 테두리(UI_PANEL_EDGE) 안쪽을 종이 색 하나로 칠한다
                e = UI_PANEL_EDGE
                small.paste(small.getpixel((e + 2, e + 2)), (e, e, small.width - e, small.height - e))
            save(small, os.path.join(OUT, name + '.png'))
    for name in UI_PARTS:
        w, h = Image.open(os.path.join(OUT, name + '.png')).size
        add('ui-kit', name, (w, h), f'쉼터 {"틀" if name == "ui-panel" else "팻말" if name == "ui-sign" else "단추"} (ui-kit 시트의 한 덩어리 · mode ui · {MODEL})')

    # 글자가 붙어 나온 아이콘 시트
    for sheet, (cols, rows, names) in LABELED.items():
        raw = os.path.join(RAW, sheet + '.png')
        if os.path.exists(raw):
            for name, part in zip(names, labeled_cells(Image.open(raw).convert('RGBA'), cols, rows)):
                if name:
                    save(fit(part, 96, 96), os.path.join(OUT, name + '.png'))
        for name in names:
            if name:
                add(sheet, name, (96, 96), f'{"구르기 버튼" if name == "ic-roll" else "고유 스킬 아이콘 · 쓸 때 머리 위에 뜨는 그림"} ({sheet} 시트 {cols}x{rows} 의 한 칸 · {MODEL})')

    # 시트: 요괴 · 상자 · 출구 · 날아가는 것 · 아이콘
    for sheet, (cols, rows, names) in SHEETS.items():
        raw = os.path.join(RAW, sheet + '.png')
        print(sheet)
        made = {}
        if os.path.exists(raw):
            for name, part in zip(names, cells(Image.open(raw).convert('RGBA'), cols, rows)):
                if not name:
                    continue
                base = name.split('@')[0]
                if base in TURN:
                    part = part.rotate(TURN[base], resample=Image.BICUBIC, expand=True)
                made.setdefault(base, []).append(fit(part, *cell_size(base)))
            for base, frames in made.items():
                w, h = cell_size(base)
                strip = Image.new('RGBA', (w * len(frames), h), (0, 0, 0, 0))
                for k, f in enumerate(frames):
                    strip.paste(f, (k * w, 0))
                save(strip, os.path.join(OUT, base + '.png'))
        for base in dict.fromkeys(n.split('@')[0] for n in names if n):
            w, h = cell_size(base)
            n = sum(1 for x in names if x and x.split('@')[0] == base)
            add(sheet, base, (w * n, h), f'{NOTE[base]} ({sheet} 시트 {cols}x{rows} 의 한 칸 · {MODEL})')

    # 장면 · 메인 · 로비 카드
    for name, (src_name, w, h, ax, ay, text) in SCENES.items():
        raw = os.path.join(RAW, src_name + '.png')
        if os.path.exists(raw):
            save_scene(scene(Image.open(raw), w, h, ax, ay), os.path.join(OUT, name + '.webp'))
        add(src_name, name, (w, h), f'{text} ({MODEL} 16:9 를 자름)', ext='webp')
    raw = os.path.join(RAW, 'card.png')
    if os.path.exists(raw):
        save_scene(scene(Image.open(raw), *CARD_BOX), CARD)
    add('card', 'card-twelve', CARD_BOX[:2], '로비 카드: 대원 셋이 열쇠를 든 큰 도깨비와 맞서는 장면 (16:9 를 16:10 으로 자름)', CARD)

    finger = {a['label'].split(' ')[0]: a['asset_id'] for a in json.load(open(os.path.join(FINGER, 'spritecook-assets.json'), encoding='utf-8'))['assets'] if 'label' in a}
    for name in FLOORS:
        out = os.path.join(OUT, name + '.png')
        shutil.copyfile(os.path.join(FINGER, 'public', 'art', name + '.png'), out)
        assets.append({'asset_id': finger[name], 'sha12': sha12(out), 'label': f'{name} → public/art/{name}.png (320x320, 이어 붙는 바닥 무늬 · 시아핑거 그림을 복사)'})
    note = ('시아열두길 전용 SpriteCook 그림 목록 (art/build.py 가 적는다). b-final · 대원 시트(hero-*) · 지형 전용 요괴 11종 · 정예 9종 · 보스 공격 동작(b-*-atk) · 벽/느린 바닥 무늬 · 효과(fx-*) · 상자 · 출구 · 아이콘(ic-*) · 날아가는 것(p-*) · '
            '장면(story · ending · finale · cat-scene · main) · 로비 카드는 열두길에서 만든 그림이고, floor-r01~r12 는 시아핑거의 지형 바닥을 복사한 것이다. '
            'public/art 의 나머지 요괴 9종(e-imp 등)·보스(b-* 12종)·tile-*·fx-pop 은 시아디펜스(games/defense/public/art)에서 복사한 것이고 asset id 는 games/defense/spritecook-assets.json 에 있다.')
    # 같은 이름이 두 번 나오면(다시 그린 것) 뒤의 것만 남긴다
    last = {a['label'].split(' ')[0]: i for i, a in enumerate(assets)}
    assets[:] = [a for i, a in enumerate(assets) if last[a['label'].split(' ')[0]] == i]
    with open(MANIFEST, 'w', encoding='utf-8') as f:
        json.dump({'note': note, 'assets': assets}, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(len(assets), 'assets')


main()
