"""
시아요괴행 그림 만들기: raw/ 의 SpriteCook 원본 (git 에 넣지 않음, dl.py 로 받음) →
  shared/images/card-yokai.png                      로비 카드 640×400
  games/yokai/public/art/boss/<id>.webp             보스 12종 동작 시트
  games/yokai/public/art/foe/<id>.webp              요괴 18종 동작 시트
  games/yokai/src/ui/art-meta.json                  위 시트들의 칸 정보 (시아던전 시트와 같은 모양)
  games/yokai/public/art/bg/<theme>.webp            맵 배경 12장 (좌우가 이어짐)
  games/yokai/public/art/tile/<theme>.webp          지형 12종 (384×432: 위 384×384 = 속 무늬 (6칸 × 6칸), 아래 왼쪽 192×48 = 겉면 띠 (3칸))
  games/yokai/public/art/tile/<part>.webp           발판 · 사다리 · 가시 · 무너지는 널 · 얼음 · 밀어내는 바닥
  games/yokai/public/art/prop/<name>.webp           소품
  games/yokai/public/art/story/<name>.webp          이야기 3 · 엔딩 3 (1280×720)
  games/yokai/public/art/tile/water*.webp · lava.webp   물 (파랑 · 늪 · 저승) · 용암 속 무늬 (384×384, 사방으로 이어짐)
  games/yokai/public/art/shot/<name>.webp           캐릭터 투사체 9 · 적 탄 9 (오른쪽으로 날아가는 모양) + 불 파도

  python art/spritecook/yokai/build.py [card] [sheet] [bg] [tile] [prop] [story] [fx]     (없으면 전부)

시트 규칙 (시아던전과 같음): 같은 크기 칸 격자, 모두 왼쪽 보기, foot = 발 기준선 (칸 그림의 맨 아래), cx = 그림 무게 가운데.
SpriteCook 시트는 오른쪽 보기로 받아 칸마다 뒤집는다 (noflip = 원본이 이미 왼쪽을 보는 칸).
"""
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = HERE / 'raw'
PREV = HERE / 'prev'
GAME = ROOT / 'games' / 'yokai'
ART = GAME / 'public' / 'art'
THEMES = ['graveyard', 'swamp', 'snow', 'bamboo', 'waterfall', 'cave', 'village', 'sky', 'castle', 'ship', 'underworld', 'palace']


def webp(im, path, q=86):
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, 'WEBP', quality=q, method=6)
    return path.stat().st_size // 1024


# ---------- 덩어리 나누기

def label(mask):
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32)
    n = 0
    for y, x in zip(*np.nonzero(mask)):
        if lab[y, x]:
            continue
        n += 1
        lab[y, x] = n
        q = deque([(y, x)])
        while q:
            cy, cx = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = n
                        q.append((ny, nx))
    return lab, n


def clean_alpha(rgba):
    """옅은 안개 (알파 1~50) 는 지우고 190 이상은 꽉 채운다."""
    a = rgba[..., 3].astype(float)
    a = np.clip((a - 50) / 140.0, 0, 1) * 255
    out = rgba.copy()
    out[..., 3] = a.astype(np.uint8)
    out[out[..., 3] == 0] = 0
    return out


def pieces(name, small_frac=0.22, row_gap=0.13):
    """시트의 그림 조각을 읽는 순서 (줄 → 왼쪽부터) 로. 작은 조각은 가장 가까운 큰 조각에 붙인다."""
    rgba = clean_alpha(np.asarray(Image.open(RAW / f'{name}.png').convert('RGBA')))
    H, W = rgba.shape[:2]
    a = rgba[..., 3] > 40
    sh, sw = H // 4, W // 4
    small = a[:sh * 4, :sw * 4].reshape(sh, 4, sw, 4).any(axis=(1, 3))
    lab, n = label(small)
    if n == 0:
        return []
    size = np.bincount(lab.ravel(), minlength=n + 1)
    box = {}
    for i in range(1, n + 1):
        ys, xs = np.nonzero(lab == i)
        box[i] = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    order = sorted(range(1, n + 1), key=lambda i: -size[i])
    top = [size[i] for i in order[:6]]
    ref = float(np.median(top))
    big = [i for i in order if size[i] >= ref * small_frac]

    def dist(i, j):
        ax0, ay0, ax1, ay1 = box[i]
        bx0, by0, bx1, by1 = box[j]
        dx = max(bx0 - ax1, ax0 - bx1, 0)
        dy = max(by0 - ay1, ay0 - by1, 0)
        return dx * dx + dy * dy

    owner = {i: i for i in big}
    for i in range(1, n + 1):
        if i in owner or size[i] < 3:
            continue
        owner[i] = min(big, key=lambda b: dist(i, b))
    own = np.zeros(n + 1, np.int32)
    for i, b in owner.items():
        own[i] = b
    full = np.repeat(np.repeat(own[lab], 4, axis=0), 4, axis=1)
    out = []
    for b in big:
        m = full == b
        ys, xs = np.nonzero(m)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        sub = rgba[y0:y1, x0:x1].copy()
        sub[~m[y0:y1, x0:x1]] = 0
        ys2, xs2 = np.nonzero(sub[..., 3] > 40)
        if len(ys2) == 0:
            continue
        sub = sub[ys2.min():ys2.max() + 1, xs2.min():xs2.max() + 1]
        out.append(dict(img=sub, cx=(x0 + x1) / 2, cy=(y0 + y1) / 2))
    out.sort(key=lambda c: c['cy'])
    rows, cur = [], [out[0]]
    for c in out[1:]:
        if c['cy'] - np.mean([k['cy'] for k in cur]) > H * row_gap:
            rows.append(cur)
            cur = [c]
        else:
            cur.append(c)
    rows.append(cur)
    res = []
    for r in rows:
        res += sorted(r, key=lambda c: c['cx'])
    return [c['img'] for c in res]


# ---------- 동작 시트

B10 = ['idle', 'walk', 'walk2', 'ready', 'charge', 'jump', 'slam', 'throw', 'hit', 'down']
F10 = ['idle', 'walk', 'walk2', 'ready', 'sweep', 'cast', 'throw', 'roar', 'hit', 'down']
# 이름 → (원본, 칸 이름 (읽는 순서, None = 버림), 서 있는 키 px, 뒤집지 않을 칸, 동작 이름 → 칸 이름들)
SHEETS = {
    'boss/dokkaebi': dict(src='boss-dokkaebi', names=B10, h=300, noflip=['slam'],
                          cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], charge=['charge'], jump=['jump'], slam=['slam'], throw=['throw'], hit=['hit'], down=['down'])),
    'boss/dueoksini': dict(src='boss-dueoksini', names=B10[:7] + ['cast', 'hit', 'down'], h=300, noflip=['slam'],
                           cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], charge=['charge'], jump=['jump'], slam=['slam'], cast=['cast'], hit=['hit'], down=['down'])),
    'boss/jangsanbeom': dict(src='boss-jangsanbeom', names=['idle', 'walk', 'walk2', 'charge', 'charge2', 'charge3', 'charge4', 'jump', 'ready', 'throw', 'hit', 'down'], h=250,
                             cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], charge=['charge', 'charge2', 'charge3', 'charge4'], jump=['jump'], slam=['ready'], throw=['throw'], roar=['throw'], hit=['hit'], down=['down'])),
    'boss/gumiho': dict(src='boss-gumiho', names=F10, h=280),
    'boss/imugi': dict(src='boss-imugi', names=F10, h=280),
    'boss/jine': dict(src='boss-jine', names=['idle', 'walk', 'walk2', 'ready', 'charge', 'charge2', 'roar', 'slam', 'cast', 'hit', 'down'], h=130,
                      cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], charge=['charge', 'charge2'], roar=['roar'], slam=['slam'], cast=['cast'], hit=['hit'], down=['down'])),
    'boss/gangcheori': dict(src='boss-gangcheori', names=F10, h=260),
    'boss/noegong': dict(src='boss-noegong', names=F10, h=300),
    'boss/sumunjang': dict(src='boss-sumunjang', names=B10, h=320, noflip=['slam'],
                           cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], charge=['charge'], jump=['jump'], slam=['slam'], throw=['throw'], cast=['throw'], hit=['hit'], down=['down'])),
    'boss/yagwanggwi': dict(src='boss-yagwanggwi', names=F10, h=300),
    'boss/saja': dict(src='boss-saja', names=F10, h=320),
    'boss/yeomra': dict(src='boss-yeomra', names=['idle', 'walk', 'walk2', 'ready', 'run', 'jump', 'slam', 'throw', 'hit', 'down'], h=320, split={7: 0.475},
                        cells=dict(idle=['idle'], walk=['walk', 'walk2'], ready=['ready'], jump=['jump'], slam=['slam'], cast=['jump'], throw=['throw'], hit=['hit'], down=['down'])),
    # 요괴: 한 장에 두 종 (윗줄 · 아랫줄 5칸씩)
    'foe/toad': dict(src='foe-a', names=['idle', 'ready', 'attack', 'fall', 'hit'] + [None] * 5, h=120,
                     cells=dict(idle=['idle'], ready=['ready'], attack=['attack'], walk=['idle'], hit=['hit'])),
    'foe/crab': dict(src='foe-a', names=[None] * 5 + ['idle', 'walk', 'walk2', 'attack', 'hit'], h=120,
                     cells=dict(idle=['idle'], walk=['walk', 'idle', 'walk2', 'idle'], attack=['attack'], hit=['hit'])),
    'foe/serpent': dict(src='foe-b', names=['idle', 'walk', 'walk2', 'attack', 'hit'] + [None] * 5, h=130,
                        cells=dict(idle=['idle'], walk=['walk', 'walk2'], attack=['attack'], hit=['hit'])),
    'foe/icicle': dict(src='foe-b', names=[None] * 5 + ['idle', 'ready', 'fall', 'hit', 'sleep'], h=170, noflip='all',
                       cells=dict(idle=['idle'], ready=['ready'], fall=['fall'], hit=['hit'])),
    'foe/crow': dict(src='foe-c', names=['idle', 'ready', 'fly', 'fly2', 'fly3'] + [None] * 5, h=130,
                     cells=dict(idle=['idle'], ready=['ready'], fly=['fly', 'fly2', 'fly3', 'fly2'], hit=['ready'])),
    'foe/bat': dict(src='foe-c', names=[None] * 5 + ['idle', 'ready', 'fly', 'fly2', 'fly3'], h=120,
                    cells=dict(idle=['idle'], ready=['ready'], fly=['fly', 'fly2', 'fly3', 'fly2'], hit=['ready'])),
    'foe/snowghost': dict(src='foe-d', names=['idle', 'fly', 'fly2', 'attack', 'hit'] + [None] * 5, h=130,
                          cells=dict(idle=['idle'], fly=['fly', 'idle', 'fly2', 'idle'], attack=['attack'], hit=['hit'])),
    'foe/foxfire': dict(src='foe-d', names=[None] * 5 + ['idle', 'fly', 'fly2', 'attack', 'hit'], h=130,
                        cells=dict(idle=['idle'], fly=['fly', 'fly2'], attack=['attack'], hit=['hit'])),
    'foe/cloud': dict(src='foe-e', names=['idle', 'idle2', 'ready', 'attack', 'hit'] + [None] * 5, h=110,
                      cells=dict(idle=['idle', 'idle2'], ready=['ready'], throw=['attack'], hit=['hit'])),
    # 2026-12-18: 던전 시트를 빌려 쓰던 9종 (REDRAW-QUEUE 26). 솟아오르는 칸 (rise) 은 쓰지 않는다 — 판에서 서 있는 칸을 땅에서 밀어 올린다
    'foe/imp': dict(src='foe-f', names=['idle', 'walk', 'walk2', 'attack', 'hit'] + [None] * 5, h=140,
                    cells=dict(idle=['idle'], walk=['walk', 'walk2'], attack=['attack'], hit=['hit'])),
    'foe/guard': dict(src='foe-f', names=[None] * 5 + ['idle', 'walk', 'walk2', 'attack', 'hit'], h=170,
                      cells=dict(idle=['idle'], walk=['walk', 'walk2'], attack=['attack'], hit=['hit'])),
    'foe/jiangshi': dict(src='foe-g', names=['idle', 'idle2', None, 'attack', 'hit'] + [None] * 5, h=150,
                         cells=dict(idle=['idle'], walk=['idle'], ready=['idle2'], attack=['attack'], hit=['hit'])),
    'foe/drowned': dict(src='foe-g', names=[None] * 5 + ['idle', 'walk', 'walk2', None, 'hit'], h=150,
                        cells=dict(idle=['idle'], walk=['walk', 'walk2'], hit=['hit'])),
    'foe/raccoon': dict(src='foe-h', names=['idle', None, 'ready', 'throw', 'hit'] + [None] * 5, h=140,
                        cells=dict(idle=['idle'], ready=['ready'], throw=['throw'], hit=['hit'])),
    'foe/archer': dict(src='foe-h', names=[None] * 5 + ['idle', None, 'ready', 'throw', 'hit'], h=150,
                       cells=dict(idle=['idle'], ready=['ready'], throw=['throw'], hit=['hit'])),
    'foe/fireimp': dict(src='foe-i', names=['idle', 'ready', 'attack', None, 'hit'] + [None] * 5, h=150,
                        cells=dict(idle=['idle'], ready=['ready'], attack=['attack'], walk=['idle'], hit=['hit'])),
    'foe/wraith': dict(src='foe-i', names=[None] * 5 + ['idle', 'ready', 'fly', 'fly2', 'hit'], h=140,
                       cells=dict(idle=['idle'], ready=['ready'], fly=['fly', 'fly', 'fly2', 'fly2'], hit=['hit'])),
    'foe/mage': dict(src='foe-j', names=['idle', None, 'ready', 'cast', 'hit'] + [None] * 5, h=140,
                     cells=dict(idle=['idle'], ready=['ready'], cast=['cast'], hit=['hit'])),
}
PAD = 4
_pieces = {}


def trim(p):
    ys, xs = np.nonzero(p[..., 3] > 40)
    return p[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def build_sheet(key, cfg):
    src = cfg['src']
    if src not in _pieces:
        _pieces[src] = pieces(src)
    ps = list(_pieces[src])
    for i, fr in cfg.get('split', {}).items():           # 서로 닿아 한 덩어리가 된 두 칸을 세로로 가른다
        p = ps[i]
        x = int(p.shape[1] * fr)
        ps[i:i + 1] = [trim(p[:, :x]), trim(p[:, x:])]
    names = cfg['names']
    if len(ps) != len(names):
        print(f'  ! {key}: 조각 {len(ps)}개, 이름 {len(names)}개')
    noflip = cfg.get('noflip', [])
    sprites = {}
    for nm, p in zip(names, ps):
        if nm is None:
            continue
        sprites[nm] = p if (noflip == 'all' or nm in noflip) else p[:, ::-1]
    scale = cfg['h'] / sprites['idle'].shape[0]
    small, order = {}, []
    for nm, cell in sprites.items():
        im = Image.fromarray(np.ascontiguousarray(cell), 'RGBA')
        size = (max(1, round(im.width * scale)), max(1, round(im.height * scale)))
        im = im.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')
        w = np.asarray(im)[..., 3].astype(float).sum(axis=0)
        cx = float((w * np.arange(len(w))).sum() / max(w.sum(), 1))
        small[nm] = (im, cx)
        order.append(nm)
    left = max(cx for _, cx in small.values())
    right = max(im.width - cx for im, cx in small.values())
    top = max(im.height for im, _ in small.values())
    fw = int(np.ceil(left + right)) + PAD * 2
    fh = top + PAD * 2
    cxo = int(round(left)) + PAD
    foot = fh - PAD
    cols = min(6, len(order))
    rows = (len(order) + cols - 1) // cols
    sheet = Image.new('RGBA', (fw * cols, fh * rows), (0, 0, 0, 0))
    for i, nm in enumerate(order):
        im, cx = small[nm]
        sheet.alpha_composite(im, ((i % cols) * fw + cxo - int(round(cx)), (i // cols) * fh + foot - im.height))
    kb = webp(sheet, ART / f'{key}.webp', 88)
    idx = {nm: i for i, nm in enumerate(order)}
    cells = cfg.get('cells') or {nm: [nm] for nm in order if nm != 'walk2'} | {'walk': ['walk', 'walk2']}
    meta = {'fw': fw, 'fh': fh, 'foot': foot, 'cx': cxo, 'cols': cols, 'idleH' if key.startswith('boss') else 'stand': cfg['h'],
            'cells': {k: [idx[n] for n in v] for k, v in cells.items()}}
    print(f'  {key}: {fw}x{fh} × {len(order)}칸, {kb} KB')
    # 확인판
    bg = Image.new('RGBA', sheet.size, (96, 104, 120, 255))
    bg.alpha_composite(sheet)
    PREV.mkdir(exist_ok=True)
    s = min(1.0, 1400 / bg.width)
    bg.convert('RGB').resize((int(bg.width * s), int(bg.height * s))).save(PREV / f"sheet-{key.replace('/', '-')}.jpg", quality=80)
    return meta


def do_sheets():
    out = GAME / 'src' / 'ui' / 'art-meta.json'
    old = json.loads(out.read_text(encoding='utf-8')) if out.exists() else {}
    meta = {}
    for key, cfg in SHEETS.items():
        if (RAW / f"{cfg['src']}.png").exists():
            meta[key] = build_sheet(key, cfg)
        elif key in old:                                  # 원본이 없는 시트는 전에 만든 칸 정보를 그대로 둔다
            meta[key] = old[key]
    (GAME / 'src' / 'ui' / 'art-meta.json').write_text(json.dumps(meta, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


# ---------- 카드 · 이야기

def do_card():
    im = Image.open(RAW / 'card.png').convert('RGB')        # 2752×1536 (16:9) → 16:10 으로 좌우를 조금 자른다
    w = int(im.height * 1.6)
    x = (im.width - w) // 2
    im = im.crop((x, 0, x + w, im.height)).resize((640, 400), Image.LANCZOS)
    out = ROOT / 'shared' / 'images' / 'card-yokai.png'
    im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(out, optimize=True)
    print('  card', out.stat().st_size // 1024, 'KB')


def do_story():
    for n in ['story-1', 'story-2', 'story-3', 'ending-1', 'ending-2', 'ending-3']:
        im = Image.open(RAW / f'{n}.png').convert('RGB').resize((1280, 714), Image.LANCZOS)
        out = Image.new('RGB', (1280, 720))
        out.paste(im.resize((1280, 720), Image.LANCZOS))
        print(' ', n, webp(out, ART / 'story' / f'{n}.webp', 82), 'KB')


# ---------- 배경

# 아래쪽 맨 바닥 띠를 잘라 낼 높이 (그림 높이 대비)
BG_KEEP = dict(graveyard=0.70, bamboo=0.85, village=0.86, castle=0.76, underworld=0.80)


def loop_x(arr, ov):
    """오른쪽 끝 ov 칸을 왼쪽 끝에 겹쳐 섞어 좌우가 이어지게 (너비가 ov 만큼 줄어든다)."""
    w = arr.shape[1]
    out = arr[:, :w - ov].astype(float).copy()
    t = np.linspace(0, 1, ov)[None, :, None]
    out[:, :ov] = arr[:, w - ov:].astype(float) * (1 - t) + arr[:, :ov].astype(float) * t
    return out.astype(np.uint8)


def loop_y(arr, ov):
    return np.transpose(loop_x(np.transpose(arr, (1, 0, 2)), ov), (1, 0, 2))


def do_bg():
    for t in THEMES:
        src = RAW / f'bg-{t}.png'
        if not src.exists():
            continue
        im = Image.open(src).convert('RGB')
        im = im.crop((0, 0, im.width, int(im.height * BG_KEEP.get(t, 1.0))))
        arr = loop_x(np.asarray(im), 220)
        im = Image.fromarray(arr)
        h = 810
        im = im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
        print(f'  bg {t}: {im.size}', webp(im, ART / 'bg' / f'{t}.webp', 80), 'KB')


# ---------- 지형

# 겉면 띠가 끝나는 높이 · 속 무늬가 시작하는 높이 (그림 높이 대비)
TILE_CUT = dict(graveyard=(0.245, 0.27), swamp=(0.24, 0.27), snow=(0.29, 0.32), bamboo=(0.24, 0.27), waterfall=(0.225, 0.24), cave=(0.245, 0.27),
                village=(0.245, 0.27), sky=(0.25, 0.28), castle=(0.235, 0.265), ship=(0.23, 0.25), underworld=(0.23, 0.26), palace=(0.17, 0.195))
TW = 192       # 3칸 × 32px × 2배


def do_tiles():
    for t in THEMES:
        src = RAW / f'tile-{t}.png'
        if not src.exists():
            continue
        rgb = np.asarray(Image.open(src).convert('RGB'))
        H, W = rgb.shape[:2]
        cap_b, fill_t = [int(v * H) for v in TILE_CUT[t]]
        # 위쪽 흰 바탕: 맨 윗줄에서 이어진 거의 흰 점만 지운다
        white = (rgb.min(axis=2) >= 246)
        seed = Image.fromarray((white * 255).astype(np.uint8), 'L')
        big = Image.new('L', (W, H + 1), 255)
        big.paste(seed, (0, 1))
        from PIL import ImageDraw
        ImageDraw.floodfill(big, (0, 0), 128)
        bgm = np.asarray(big)[1:] == 128
        bgm[cap_b:] = False
        top_row = np.array([np.argmax(~bgm[:, x]) for x in range(W)])
        surf = int(np.median(top_row))                      # 걷는 면 (가운데값)
        y0 = max(0, int(np.percentile(top_row, 2)) - 2)
        alpha = np.where(bgm, 0, 255).astype(np.uint8)
        alpha = np.asarray(Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(1.2)))
        ov = 96
        cap = np.dstack([rgb, alpha])[y0:cap_b]
        cap = loop_x(cap, ov)
        fill = loop_x(rgb[fill_t:], ov)
        side = fill.shape[1]
        if fill.shape[0] > side + ov:
            fill = fill[:side + ov]
        fill = loop_y(fill, fill.shape[0] - side) if fill.shape[0] > side else fill
        k = TW / cap.shape[1]
        # 겉면 띠: 걷는 면이 위에서 16px (= 8 세계 px) 에 오게, 아래 끝은 속 무늬로 스며들게
        capim = Image.fromarray(cap, 'RGBA').convert('RGBa').resize((TW, max(1, round(cap.shape[0] * k))), Image.LANCZOS).convert('RGBA')
        capa = np.asarray(capim).copy()
        fade = min(10, capa.shape[0] // 3)
        capa[-fade:, :, 3] = (capa[-fade:, :, 3] * np.linspace(1, 0, fade)[:, None]).astype(np.uint8)
        sy = round((surf - y0) * k)
        FW = TW * 2          # 속 무늬는 6칸마다 이어지게 (무늬가 너무 잘지 않게)
        atlas = Image.new('RGBA', (FW, FW + 48), (0, 0, 0, 0))
        atlas.paste(Image.fromarray(fill).resize((FW, FW), Image.LANCZOS), (0, 0))
        strip = Image.fromarray(capa, 'RGBA')
        dy = 16 - sy
        strip = strip.crop((0, max(0, -dy), TW, min(strip.height, 48 - dy)))
        atlas.paste(strip, (0, FW + max(0, dy)))
        print(f'  tile {t}: 겉면 {capa.shape[0]}px (걷는 면 {sy})', webp(atlas, ART / 'tile' / f'{t}.webp', 88), 'KB')
    do_parts()


def fit(im, w, h):
    return Image.fromarray(np.asarray(im), 'RGBA').convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')


def do_parts():
    if not (RAW / 'parts.png').exists():
        return
    ps = pieces('parts', small_frac=0.1)
    # 위치로 고른다: 넓이 · 모양 (읽는 순서가 줄마다 달라서)
    by = {}
    for p in ps:
        h, w = p.shape[:2]
        rgb = p[..., :3][p[..., 3] > 200].mean(axis=0)
        if h > w:
            by['ladder'] = p
        elif w / h < 2.6 and rgb[0] < 170 and abs(rgb[0] - rgb[2]) < 40 and 'spike' not in by and h / w > 0.35:
            by['spike'] = p
        elif rgb[2] > rgb[0] + 20:
            by['ice'] = p
        elif abs(rgb[0] - rgb[2]) < 45:
            by['conv'] = p
        else:
            by.setdefault('planks', []).append(p)
    planks = by.get('planks', [])          # 읽는 순서: 윗줄 = 발판, 아랫줄 = 무너지는 널
    out = {}
    if planks:
        p = planks[0]
        h, w = p.shape[:2]
        mid = p[:, int(w * 0.24):int(w * 0.76)]                # 밧줄 사이 (끝 · 밧줄 빼고)
        mid = loop_x(mid, mid.shape[1] // 6)
        out['plank'] = fit(Image.fromarray(mid, 'RGBA'), 128, 28)
    if len(planks) > 1:
        p = planks[1]
        h, w = p.shape[:2]
        c = p[:, int(w * 0.42):int(w * 0.86)]                  # 금 간 자리
        out['crumble'] = fit(Image.fromarray(c, 'RGBA'), 64, 30)
    if 'ladder' in by:
        p = by['ladder']
        h, w = p.shape[:2]
        seg = p[int(h * 0.222):int(h * 0.778)]                 # 가로대 3칸 (칸 사이 한가운데에서 자른다)
        out['ladder'] = fit(Image.fromarray(seg, 'RGBA'), 56, 64)        # 한 칸 (32px) 에 가로대 3개
    if 'spike' in by:
        out['spike'] = fit(Image.fromarray(by['spike'], 'RGBA'), 64, 34)
    if 'ice' in by:
        p = by['ice']
        h, w = p.shape[:2]
        mid = loop_x(p[:, int(w * 0.15):int(w * 0.85)], w // 10)
        out['ice'] = fit(Image.fromarray(mid, 'RGBA'), 128, 26)
    if 'conv' in by:
        p = by['conv']
        h, w = p.shape[:2]
        mid = loop_x(p[:, int(w * 0.04):int(w * 0.52)], w // 16)     # 화살표 하나
        out['conv'] = fit(Image.fromarray(mid, 'RGBA'), 64, 26)
    for nm, im in out.items():
        print(f'  part {nm}: {im.size}', webp(im, ART / 'tile' / f'{nm}.webp', 90), 'KB')


# ---------- 소품

PROPS1 = ['jar', 'chest', 'flag-off', 'flag-on', 'key', 'door', 'door-open', 'orb-shield', 'orb-weapon', 'boulder']
PROPS2 = ['cave', 'arrowtrap', 'flame', 'drip', 'slab', 'cloud', 'log', 'boat']
# 긴 쪽 px (세계 크기의 2배쯤)
PROP_SIZE = dict(jar=72, chest=72, key=64, door=176, boulder=72, cave=176, arrowtrap=80, flame=96, drip=96, slab=192, cloud=192, log=192, boat=192)
PROP_SIZE.update({'flag-off': 144, 'flag-on': 144, 'door-open': 176, 'orb-shield': 56, 'orb-weapon': 56})


def do_props():
    for src, names in (('props1', PROPS1), ('props2', PROPS2)):
        if not (RAW / f'{src}.png').exists():
            continue
        ps = pieces(src, small_frac=0.08)
        if len(ps) != len(names):
            print(f'  ! {src}: 조각 {len(ps)}개, 이름 {len(names)}개')
        for nm, p in zip(names, ps):
            im = Image.fromarray(np.ascontiguousarray(p), 'RGBA')
            k = PROP_SIZE[nm] / max(im.size)
            im = im.convert('RGBa').resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).convert('RGBA')
            a = np.asarray(im)[..., 3].astype(float)
            base = a[-max(2, im.height // 10):].sum(axis=0)
            bx = float((base * np.arange(im.width)).sum() / max(base.sum(), 1)) / im.width
            print(f'  prop {nm}: {im.size} 바닥 가운데 {bx:.2f}', webp(im, ART / 'prop' / f'{nm}.webp', 90), 'KB')


# ---------- 물 · 용암 · 투사체 (2026-12-18)

def hue_shift(rgb, dh, sat=1.0, val=1.0):
    """색상만 돌린다 (dh = 0~1), 채도 · 밝기 배율."""
    hsv = np.asarray(Image.fromarray(rgb, 'RGB').convert('HSV')).astype(float)
    hsv[..., 0] = (hsv[..., 0] + dh * 255) % 255
    hsv[..., 1] = np.clip(hsv[..., 1] * sat, 0, 255)
    hsv[..., 2] = np.clip(hsv[..., 2] * val, 0, 255)
    return np.asarray(Image.fromarray(hsv.astype(np.uint8), 'HSV').convert('RGB'))


# 읽는 순서 이름, 회전 (도, 반시계 — 원본이 비스듬한 것을 '오른쪽으로 날아가는' 모양으로), 긴 쪽 px
SHOTS = [('shuriken', 0, 56), ('mochi', 0, 48), ('pearl', 0, 72), ('poison', 0, 56), ('spear', 'axis', 96), ('wool', 0, 72),
         ('feather', 'axis', 64), ('bone', 'axis', 56), ('gourd', 0, 56)]
BULLETS = [('fire', 135, 64), ('arrow', 0, 64), ('orb', 0, 56), ('drop', 0, 56), ('rock', 0, 64), ('icicle', 0, 72),
           ('meteor', 0, 80), ('wave', 0, 128), ('shock', 0, 64)]


def axis_angle(p):
    """그림의 긴 축이 가로에서 얼마나 기울었나 (도, 왼쪽 아래 → 오른쪽 위가 +)."""
    ys, xs = np.nonzero(p[..., 3] > 128)
    x = xs - xs.mean()
    y = -(ys - ys.mean())
    cov = np.cov(np.vstack([x, y]))
    w, v = np.linalg.eigh(cov)
    ax = v[:, np.argmax(w)]
    ang = float(np.degrees(np.arctan2(ax[1], ax[0])))
    return ang - 180 if ang > 90 else ang + 180 if ang < -90 else ang      # 축의 방향은 정해지지 않으니 −90~90 으로


def do_fx():
    for src, outs in (('tex-water', [('water', 0, 1, 1), ('water-swamp', -0.2, 0.62, 0.72), ('water-under', 0.2, 0.8, 0.62)]), ('tex-lava', [('lava', 0, 1, 1)])):
        if not (RAW / f'{src}.png').exists():
            continue
        rgb = np.asarray(Image.open(RAW / f'{src}.png').convert('RGB'))
        ov = rgb.shape[0] // 10
        rgb = loop_y(loop_x(rgb, ov), ov)                    # 이미 이어지게 그려졌지만 끝을 한 번 더 섞는다
        for nm, dh, sat, val in outs:
            im = Image.fromarray(hue_shift(rgb, dh, sat, val) if (dh or sat != 1 or val != 1) else rgb).resize((384, 384), Image.LANCZOS)
            print(f'  tex {nm}', webp(im, ART / 'tile' / f'{nm}.webp', 84), 'KB')
    for src, names in (('shots', SHOTS), ('bullets', BULLETS)):
        if not (RAW / f'{src}.png').exists():
            continue
        ps = pieces(src, small_frac=0.08)
        if len(ps) != len(names):
            print(f'  ! {src}: 조각 {len(ps)}개, 이름 {len(names)}개')
        for (nm, rot, size), p in zip(names, ps):
            im = Image.fromarray(np.ascontiguousarray(p), 'RGBA')
            if rot == 'axis':
                rot = -axis_angle(p)
            if rot:
                im = im.convert('RGBa').rotate(rot, Image.BICUBIC, expand=True).convert('RGBA')
                im = Image.fromarray(trim(np.asarray(im)), 'RGBA')
            k = size / max(im.size)
            im = im.convert('RGBa').resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).convert('RGBA')
            print(f'  shot {nm}: {im.size}', webp(im, ART / 'shot' / f'{nm}.webp', 90), 'KB')
            if nm == 'wave':
                a = np.asarray(im)
                fire = np.dstack([hue_shift(np.ascontiguousarray(a[..., :3]), 0.47, 1.15, 1.05), a[..., 3]])
                print('  shot wave-fire', webp(Image.fromarray(fire, 'RGBA'), ART / 'shot' / 'wave-fire.webp', 90), 'KB')


if __name__ == '__main__':
    todo = sys.argv[1:] or ['card', 'sheet', 'bg', 'tile', 'prop', 'story', 'fx']
    for t, fn in (('card', do_card), ('sheet', do_sheets), ('bg', do_bg), ('tile', do_tiles), ('prop', do_props), ('story', do_story), ('fx', do_fx)):
        if t in todo:
            print(t)
            fn()
