"""시아던전 요괴 · 소품 · 아이콘: raw/ 시트 → games/dungeon/public/art/{foe,prop,icon}/ + 확인용 all-*.png

    python art/spritecook/dungeon/foe/build.py [foe] [prop] [icon] [rain] [<요괴 이름>…]     (아무것도 안 적으면 foe · prop · icon)

요괴: <kind>.png (같은 크기 칸, 한 줄 5칸) + <kind>.json { fw, fh, foot, cx, cols, faces:'left', stand, cells:{이름:[칸 번호…]} }
  - 시트는 대부분 오른쪽을 보고 그려져서 칸마다 좌우를 뒤집어 왼쪽 보기로 맞춘다 (noflip = 그대로 두는 칸).
  - 세로: 줄마다 발 기준선(그 줄 칸들의 맨 아래 가운데값)을 foot 에 맞춘다 → 걷기의 들썩임 · 떠 있는 높이가 그대로 남는다.
    쓰러진 칸(ground)은 그 칸의 맨 아래를 foot 에.
  - 가로: 몸통 띠(발 위 15~60%)의 가운데값을 cx 에.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
import cutlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'games', 'dungeon', 'public', 'art')
RAW = os.path.join(HERE, 'raw')

# stand = 서 있는 칸(std)의 키를 이 px 로 (화면 키의 약 1.4배)
FOES = {
    'goblin': dict(stand=157, cells=dict(idle=[0], walk=[1, 2, 3, 4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
    'thrower': dict(stand=165, erase=[(1080, 1120, 1184, 1216)],   # 손을 떠난 돌 (게임이 돌을 따로 그린다)
                    cells=dict(idle=[0], walk=[1, 2, 3], ready=[4], throw=[5, 6, 7], attack=[5, 6, 7], hit=[8], down=[9])),
    'shield': dict(stand=170, noflip=[7], rs=0.92, cells=dict(idle=[0], walk=[1, 2, 3], guard=[4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
    'captain': dict(stand=205, noflip=[7], rs=0.92, cells=dict(idle=[0], walk=[1, 2, 3], guard=[4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
    'club': dict(stand=195, noflip=[7], cells=dict(idle=[0], walk=[1, 2, 3], grab=[4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
    'winged': dict(stand=135, cells=dict(idle=[0], fly=[1, 2, 3], walk=[1, 2, 3], ready=[4], dive=[5], attack=[6, 7], hit=[8], down=[9])),
    'undead': dict(stand=160, noflip=[6], erase=[(0, 700, 2752, 795), (0, 1452, 2752, 1536)],
                   cells=dict(idle=[0], walk=[1, 2, 3], ready=[4], attack=[5, 6], hit=[7], down=[8], rise=[9]), ground=[8, 9]),
    'caster': dict(stand=175, cells=dict(idle=[0], walk=[1, 2, 3], ready=[4], cast=[5, 6], attack=[7], hit=[8], down=[9])),
    'slime': dict(stand=115, cells=dict(idle=[0], walk=[1, 2, 3], ready=[4], attack=[5, 6], hit=[7], split=[8], down=[9])),
    'shadow': dict(stand=185, noflip=[7], cells=dict(idle=[0], walk=[1, 2, 3], guard=[4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
    'statueFoe': dict(stand=180, std=2, erase=[(0, 694, 2752, 780), (0, 1452, 2752, 1536)], cells=dict(sleep=[0], wake=[1], idle=[2], walk=[3, 4], ready=[5], attack=[6, 7], hit=[8], down=[9]), ground=[0, 1, 9]),
    'wisp': dict(stand=90, big=0.06, erase=[(0, 630, 2752, 760), (0, 1380, 2752, 1536)],
                 cells=dict(idle=[0], walk=[1, 2, 3], move=[4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
    # 변종 4종 (2026-12-17, 규칙 19 의 빌린 그림을 제 시트로): python build.py rusher bomber wraith brute
    'rusher': dict(stand=157, cells=dict(idle=[0], walk=[1, 2, 3], ready=[4], rush=[5, 6], attack=[7], hit=[8], down=[9])),
    'bomber': dict(stand=165, cells=dict(idle=[0], walk=[1, 2, 3], ready=[4], throw=[5, 6, 7], attack=[5, 6, 7], hit=[8], down=[9])),
    'wraith': dict(stand=160, erase=[(0, 700, 2752, 800), (0, 1452, 2752, 1536)],          # 칸 아래 글자
                   cells=dict(idle=[0], walk=[1, 2], ready=[3], attack=[4, 5], vanish=[6], hit=[7], down=[8], rise=[9]), ground=[8, 9]),
    'brute': dict(stand=230, noflip=[7],                                                    # 내려찍은 칸은 방망이가 왼쪽 (그대로 두면 앞)
                  cells=dict(idle=[0], walk=[1, 2, 3], grab=[4], ready=[5], attack=[6, 7], hit=[8], down=[9])),
}
COLS = 5
PAD = 4


def build_foe(kind, cfg):
    src = os.path.join(RAW, kind + '.png')
    if not os.path.exists(src):
        return None
    g = cutlib.groups(src, 5, 2, erase=cfg.get('erase', ()), big_frac=cfg.get('big', 0.2))
    assert all(g), (kind, [bool(x) for x in g])
    std = cfg.get('std', 0)
    k = cfg['stand'] / g[std]['img'].size[1]
    ground = set(cfg.get('ground', cfg['cells'].get('down', [])))
    noflip = set(cfg.get('noflip', ()))
    base = {}
    for r in range(2):
        idx = [i for i in range(r * 5, r * 5 + 5) if i not in ground]
        base[r] = float(np.median([g[i]['box'][3] for i in idx]))
    cells = []
    for i, c in enumerate(g):
        im = c['img']
        kk = k * (cfg.get('rs', 1) if i >= 5 else 1)          # 아랫줄이 더 크게 그려진 시트
        w, h = max(1, round(im.size[0] * kk)), max(1, round(im.size[1] * kk))
        im = im.resize((w, h), Image.LANCZOS)
        if i not in noflip:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        a = np.array(im)[:, :, 3] > 60
        below = 0 if i in ground else round((c['box'][3] - base[i // 5]) * kk)     # 기준선 아래로 내려간 만큼 (+) / 떠 있는 만큼 (-)
        foot_y = h - below                                                         # 조각 안의 기준선 y
        st = cfg['stand']
        y0, y1 = max(0, int(foot_y - 0.6 * st)), max(1, min(h, int(foot_y - 0.15 * st)))
        xs = np.where(a[y0:y1].any(axis=0))[0] if y1 > y0 else []
        if i in ground or len(xs) == 0:
            xs = np.where(a.any(axis=0))[0]
        band = a[y0:y1] if (i not in ground and y1 > y0 and a[y0:y1].any()) else a
        col = band.sum(axis=0).astype(float)
        cum = np.cumsum(col); cx = int(np.searchsorted(cum, cum[-1] / 2))
        cells.append(dict(im=im, cx=cx, foot=foot_y, w=w, h=h))
    left = max(c['cx'] for c in cells); right = max(c['w'] - c['cx'] for c in cells)
    up = max(c['foot'] for c in cells); down = max(c['h'] - c['foot'] for c in cells)
    fw, fh = left + right + PAD * 2, up + down + PAD * 2
    cx, foot = left + PAD, up + PAD
    rows = (len(cells) + COLS - 1) // COLS
    sheet = Image.new('RGBA', (fw * COLS, fh * rows), (0, 0, 0, 0))
    for i, c in enumerate(cells):
        sheet.alpha_composite(c['im'], ((i % COLS) * fw + cx - c['cx'], (i // COLS) * fh + foot - c['foot']))
    os.makedirs(os.path.join(OUT, 'foe'), exist_ok=True)
    p = os.path.join(OUT, 'foe', kind + '.png')
    cutlib.quant(sheet).save(p, optimize=True)
    meta = dict(fw=fw, fh=fh, foot=foot, cx=cx, cols=COLS, faces='left', stand=cfg['stand'], cells=cfg['cells'])
    with open(os.path.join(OUT, 'foe', kind + '.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
    print(f'foe {kind}: {fw}x{fh} foot {foot} cx {cx}  {os.path.getsize(p) // 1024} KB')
    return sheet, meta


def contact_foes(done):
    names = {}
    tiles = []
    for kind, (sheet, m) in done.items():
        sheet = Image.open(os.path.join(OUT, 'foe', kind + '.png')).convert('RGBA')      # 줄인 색 그대로 확인
        inv = {}
        for n, ids in m['cells'].items():
            for j, i in enumerate(ids):
                inv.setdefault(i, f'{n}{j if len(ids) > 1 else ""}')
        bg = cutlib.on_checker(sheet, dark=kind in ('wisp',))
        d = ImageDraw.Draw(bg)
        for i in range(10):
            x, y = (i % COLS) * m['fw'], (i // COLS) * m['fh']
            d.rectangle([x, y, x + m['fw'] - 1, y + m['fh'] - 1], outline=(255, 255, 255, 90))
            d.line([x, y + m['foot'], x + m['fw'], y + m['foot']], fill=(255, 60, 60, 200))
            d.line([x + m['cx'], y + m['foot'] - 8, x + m['cx'], y + m['foot'] + 8], fill=(60, 60, 255, 255))
            d.text((x + 4, y + 2), f'{i} {inv.get(i, "")}', fill=(255, 255, 0, 255))
        d.text((4, bg.size[1] - 14), kind, fill=(255, 255, 255, 255))
        tiles.append((kind, bg))
    for kind, bg in tiles:
        bg.convert('RGB').save(os.path.join(HERE, f'all-foe-{kind}.png'))


# ---------------- 소품 ----------------
# (시트, 칸 수) → 칸: (이름, 높이 px | ('same', 앞 이름), 바닥 닿는 줄 = 높이 비율, 설명)
PROPS = {
    'props1': (4, 2, [
        ('stairs', 170, 0.97, '돌계단 (오른쪽으로 올라감)'),
        ('lift', 300, 0.985, '승강 발판 (밧줄 난간, 밧줄이 위로) — foot = 발판 윗면'),
        ('cloud', 130, 0.30, '구름 발판 — foot = 올라서는 윗면'),
        ('ledge', 250, 0.16, '절벽 턱 (왼쪽이 낭떠러지, 오른쪽은 그림 끝까지 이어짐) — foot = 풀밭 윗면'),
        ('cave', 260, 0.93, '보랏빛 굴 입구'),
        ('gate', 300, 0.985, '나무 문 (닫힘)'),
        ('gate-open', ('same', 'gate'), 0.985, '나무 문 (열림)'),
        ('bell', 280, 0.975, '종 (붉은 틀 + 기와)'),
    ]),
    'props2': (5, 2, [
        ('chest-sealed', 130, 0.90, '봉인된 상자 (사슬 + 부적)'),
        ('chest-sealed-open', ('same', 'chest-sealed'), 0.90, '봉인 풀린 상자 (열림)'),
        ('chest-trap', 130, 0.90, '덫 상자 (빨간 자물쇠)'),
        ('cart', 150, 0.93, '수레'),
        ('barrel', 140, 0.95, '나무통'),
        ('fence', 130, 0.93, '울타리'),
        ('statue', 220, 0.92, '미는 석상 (석상 요괴 sleep 칸과 같은 모습)'),
        ('fireStatue', 220, 0.93, '불 뿜는 석상 (왼쪽을 봄 — 오른쪽으로 쏘면 뒤집기)'),
        ('plate', 80, 0.55, '바닥 발판 (꺼짐) — foot = 발판 가운데'),
        ('plate-lit', ('same', 'plate'), 0.55, '바닥 발판 (켜짐)'),
    ]),
    # 2차 (2026-12-04): 보스방 문 · 내려가는 계단
    'props3': (2, 1, [
        ('door', 300, 0.985, '보스방 문 (돌 아치, 안은 어둠) — 정면'),
        ('stairs-down', 170, 0.5, '내려가는 계단 (바닥에 뚫린 돌 구멍) — foot = 구멍 가운데'),
    ]),
}


def build_props():
    os.makedirs(os.path.join(OUT, 'prop'), exist_ok=True)
    meta = {}
    scale = {}
    ims = []
    pj = os.path.join(OUT, 'prop', 'props.json')
    if os.path.exists(pj):          # 원본 시트가 없는 것 (앞서 만든 것) 은 적힌 그대로 둔다
        with open(pj, encoding='utf-8') as f:
            meta = json.load(f).get('props', {})
    for sheet, (cols, rows, items) in PROPS.items():
        src = os.path.join(RAW, sheet + '.png')
        if not os.path.exists(src):
            continue
        g = cutlib.groups(src, cols, rows)
        for c, (name, hh, foot, note) in zip(g, items):
            im = c['img']
            k = scale[hh[1]] if isinstance(hh, tuple) else hh / im.size[1]
            scale[name] = k
            im = im.resize((round(im.size[0] * k), round(im.size[1] * k)), Image.LANCZOS)
            p = os.path.join(OUT, 'prop', name + '.png')
            cutlib.quant(im).save(p, optimize=True)
            meta[name] = dict(file=name + '.png', w=im.size[0], h=im.size[1], foot=round(im.size[1] * foot), note=note)
            ims.append((name, Image.open(p).convert('RGBA'), meta[name]['foot']))
            print(f'prop {name}: {im.size} {os.path.getsize(p) // 1024} KB')
    out = dict(note='foot = 그림 안에서 바닥(또는 올라서는 면)에 닿는 줄 y (px, 눈대중). 그림은 w×h 그대로가 가장 큰 크기 — 화면에서는 줄여 쓴다.', props=meta)
    with open(os.path.join(OUT, 'prop', 'props.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    W = 1500; x = y = 10; rowh = 0
    sheet = Image.new('RGBA', (W, 1400), (0, 0, 0, 0))
    d = None
    place = []
    for name, im, foot in ims:
        if x + im.size[0] + 10 > W:
            x = 10; y += rowh + 24; rowh = 0
        place.append((name, im, foot, x, y)); x += im.size[0] + 16; rowh = max(rowh, im.size[1])
    sheet = sheet.crop((0, 0, W, y + rowh + 30))
    for name, im, foot, x, y in place:
        sheet.alpha_composite(im, (x, y))
    bg = cutlib.on_checker(sheet); d = ImageDraw.Draw(bg)
    for name, im, foot, x, y in place:
        d.line([x, y + foot, x + im.size[0], y + foot], fill=(255, 60, 60, 220))
        d.text((x, y + im.size[1] + 4), name, fill=(255, 255, 0, 255))
    bg.convert('RGB').save(os.path.join(HERE, 'all-props.png'))


# ---------------- 아이콘 ----------------
ICONS = {
    'icons1': (5, 3, ['rFireball', 'rBolt', 'rIce', 'rHeal', 'rHaste', 'rBless', 'hammer', 'oil', 'dart', 'cloak', 'bigPotion', 'feather', 'dagger', 'cursed', 'holy']),
    'icons2': (5, 2, ['sp-arrow', 'sp-fireball', 'sp-bolt', 'sp-ice', 'sp-haste', 'sp-meteor', 'sp-heal', 'sp-hold', 'sp-bless', 'sp-holy']),
}
ISZ = 96


def build_icons():
    os.makedirs(os.path.join(OUT, 'icon'), exist_ok=True)
    made = []
    for sheet, (cols, rows, names) in ICONS.items():
        src = os.path.join(RAW, sheet + '.png')
        if not os.path.exists(src):
            continue
        g = cutlib.groups(src, cols, rows)
        for c, name in zip(g, names):
            im = c['img']
            k = (ISZ - 6) / max(im.size)
            im = im.resize((max(1, round(im.size[0] * k)), max(1, round(im.size[1] * k))), Image.LANCZOS)
            ic = Image.new('RGBA', (ISZ, ISZ), (0, 0, 0, 0))
            ic.alpha_composite(im, ((ISZ - im.size[0]) // 2, (ISZ - im.size[1]) // 2))
            p = os.path.join(OUT, 'icon', name + '.png')
            cutlib.quant(ic).save(p, optimize=True)
            made.append((name, Image.open(p).convert('RGBA')))
    rings = ['rFireball', 'rBolt', 'rIce', 'rHeal', 'rHaste', 'rBless']
    items = ['hammer', 'oil', 'dart', 'cloak', 'bigPotion', 'dagger']
    spells = ['arrow', 'fireball', 'bolt', 'ice', 'haste', 'meteor', 'heal', 'hold', 'bless', 'holy']
    out = dict(
        note='96×96 투명 PNG. ring = 링 칸 id (마법 반지 · 던지는 것 · 쓰는 것), spell = 주문 id (파일은 sp-<id>), item = 물건 글자(상자 · 상점 · 떨어진 것). potion · sarrow · weapon · armor · acc:* 는 지금 그림(열두길 ic-*)을 그대로 쓴다.',
        size=ISZ,
        ring={k: k + '.png' for k in rings + items},
        spell={k: f'sp-{k}.png' for k in spells},
        item=dict(feather='feather.png', cursed='cursed.png', holy='holy.png'),
        texKey={'ico-hammer': 'hammer.png', 'ico-oil': 'oil.png', 'ico-dart': 'dart.png', 'ico-cloak': 'cloak.png', 'ico-bigPotion': 'bigPotion.png',
                'ico-dagger': 'dagger.png', 'ico-feather': 'feather.png'},
    )
    with open(os.path.join(OUT, 'icon', 'icons.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    n = len(made)
    for dark in (False, True):
        sheet = Image.new('RGBA', (n * 100 // 2 + 100, 2 * (96 + 60) + 10), (0, 0, 0, 0))
        for i, (name, im) in enumerate(made):
            x, y = (i % 13) * 100 + 4, (i // 13) * 156 + 4
            sheet.alpha_composite(im, (x, y))
            sheet.alpha_composite(im.resize((40, 40), Image.LANCZOS), (x + 28, y + 100))
        bg = cutlib.on_checker(sheet, dark=dark)
        d = ImageDraw.Draw(bg)
        for i, (name, im) in enumerate(made):
            d.text(((i % 13) * 100 + 4, (i // 13) * 156 + 142), name, fill=(255, 255, 0, 255))
        bg.convert('RGB').save(os.path.join(HERE, f'all-icons{"-dark" if dark else ""}.png'))
    print('icons', n, sum(os.path.getsize(os.path.join(OUT, 'icon', m[0] + '.png')) for m in made) // 1024, 'KB')


# ---------------- 보스 '떨어지는 것' (규칙 19 rain) ----------------
RAIN = ['rock', 'fire', 'ice', 'dark']       # 칸 순서 = BossDef.rain.look, 윗줄 = 떨어짐 · 아랫줄 = 깨짐
RSZ = 128


def build_rain():
    """raw/rain.png (4×2) → prop/rain.png (128 칸 4×2, 칸마다 아래 가운데가 기준점) + rain.json"""
    src = os.path.join(RAW, 'rain.png')
    if not os.path.exists(src):
        return
    g = cutlib.groups(src, 4, 2)
    assert all(g), [bool(x) for x in g]
    sheet = Image.new('RGBA', (RSZ * 4, RSZ * 2), (0, 0, 0, 0))
    for i, c in enumerate(g):
        im = c['img']
        k = (RSZ - 8) / max(im.size)
        im = im.resize((max(1, round(im.size[0] * k)), max(1, round(im.size[1] * k))), Image.LANCZOS)
        sheet.alpha_composite(im, ((i % 4) * RSZ + (RSZ - im.size[0]) // 2, (i // 4) * RSZ + RSZ - 4 - im.size[1]))
    p = os.path.join(OUT, 'prop', 'rain.png')
    cutlib.quant(sheet).save(p, optimize=True)
    with open(os.path.join(OUT, 'prop', 'rain.json'), 'w', encoding='utf-8') as f:
        json.dump(dict(note='보스 rain 조각: 칸 = look 순서 (rock · fire · ice · dark), 윗줄 fall · 아랫줄 break. 기준점 = 칸 아래 가운데 (foot)',
                       fw=RSZ, fh=RSZ, cols=4, foot=RSZ - 4, looks=RAIN, rows=['fall', 'break']), f, ensure_ascii=False, separators=(',', ':'))
    cutlib.on_checker(Image.open(p).convert('RGBA'), dark=True).convert('RGB').save(os.path.join(HERE, 'all-rain.png'))
    print('rain', sheet.size, os.path.getsize(p) // 1024, 'KB')


if __name__ == '__main__':
    what = sys.argv[1:] or ['foe', 'prop', 'icon']
    kinds = [w for w in what if w in FOES]
    if 'foe' in what or kinds:
        done = {}
        for kind, cfg in FOES.items():
            if kinds and kind not in kinds:
                continue
            r = build_foe(kind, cfg)
            if r:
                done[kind] = r
        contact_foes(done)
        if 'thrower' in done:      # 던지는 돌 (시트에서 지운 그 돌) — 왼쪽으로 날아가게 뒤집음
            rock = Image.open(os.path.join(RAW, 'thrower.png')).convert('RGBA').crop((1084, 1124, 1180, 1212)).transpose(Image.FLIP_LEFT_RIGHT)
            rock = rock.crop(rock.getbbox()); rock.thumbnail((48, 48), Image.LANCZOS)
            cutlib.quant(rock, 64).save(os.path.join(OUT, 'foe', 'rock.png'), optimize=True)
    if 'prop' in what:
        build_props()
    if 'icon' in what:
        build_icons()
    if 'rain' in what:
        build_rain()
