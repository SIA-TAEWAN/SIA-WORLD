"""시아던전 배경 만들기: raw/<name>-raw.png -> games/dungeon/public/art/bg/*.webp + bg.json, ../card/card-bg.png, all.png, seam/*.jpg.

  boss-<region> · ending-<id> (2048x1152): 위 64 · 아래 128 잘라 2048x960 -> 1920x900 으로 줄이고 아래 맨 바닥 60px 를 이어 붙임
      (shared/images/regions 의 b* 와 같은 방식). groundY = 바닥이 시작하는 줄 (960 기준, 재서 적음).
  title · map: 1920x1080 으로 줄임.   card: 가운데 16:10 을 잘라 640x400 PNG (팔레트 256) -> ../card/card-bg.png
      (로비 카드 바탕 — card/build.py 의 입력일 뿐이라 사이트에 싣지 않는다, bg.json 에도 없음).
  lift-<kind> (1152x2048): 960 폭으로 줄이고 아래 끝 128px 를 위 끝에 겹쳐 최소 오차 이음선으로 섞음 -> 960x1472, 세로로 이어짐.
  floors-a|b|c (2048x1152, 띠 4개): 흰 줄로 나뉜 띠를 찾아 자르고, 오른쪽 끝 128px 를 왼쪽 끝에 겹쳐 이음 -> 1920x320, 가로로 이어짐.

  road-<theme> (2048x1152, 2026-12-04 던전풍 길 4종: cave · ruin · shrine · forest): 보스방과 똑같이 자름 -> road-<theme>.webp 1920x960 (groundY · meanColor).
      놀이에서는 석 장을 나란히 (가운데는 뒤집어) 그린다.   floors-d (띠 4개, 같은 순서) -> floor-<theme>.webp 1920x320.

쓰기: python build.py            (전부 — raw 가 다 있을 때)
      python build.py extra      (숨은 방 · 좁은 구간 벽만)
      python build.py road       (던전풍 길 4 + 그 바닥 띠 4 만, bg.json 에는 그 항목만 바꿔 넣음)
      python build.py section    (구간 전용 길 3 — moon · coral · feast — + 그 바닥 띠 3 만)
"""
import os, json, hashlib
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw')
OUT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..', 'games', 'dungeon', 'public', 'art', 'bg'))
SEAM = os.path.join(HERE, 'seam')
W, H, OV, FEATHER = 1920, 960, 128, 10

BOSS = ['tiger', 'rabbit', 'horse', 'sheep', 'monkey', 'rooster', 'dog']
ENDINGS = ['moon-shrine', 'moon-roof', 'cave-shrine', 'cave-roof']
FLOORS = {'floors-a': ['rat', 'ox', 'dragon', 'horse'], 'floors-b': ['tiger', 'rabbit', 'snake', 'sheep'], 'floors-c': ['monkey', 'rooster', 'dog', 'pig']}


def raw(name):
    return Image.open(os.path.join(RAW, name + '-raw.png')).convert('RGB')


def seam_loop(a, ov=OV):
    """a: (h, w + ov, 3) float. 오른쪽 끝 ov 를 왼쪽 끝에 겹쳐 섞는다 -> (h, w, 3). 좌우가 이어진다."""
    h = a.shape[0]; w = a.shape[1] - ov
    A = a[:, :ov]; B = a[:, w:w + ov]
    d = ((A - B) ** 2).sum(2); d = d + np.roll(d, 1, 1)
    cost = d.copy(); back = np.zeros(d.shape, np.int32); R = 3
    for y in range(1, h):
        prev = cost[y - 1]; best = np.full(ov, np.inf); arg = np.zeros(ov, np.int32)
        for s in range(-R, R + 1):
            sh = np.full(ov, np.inf)
            if s >= 0: sh[s:] = prev[:ov - s] if s else prev
            else: sh[:s] = prev[-s:]
            sh = sh + abs(s) * 30.0
            m = sh < best; best[m] = sh[m]; arg[m] = (np.arange(ov) - s)[m]
        cost[y] += best; back[y] = arg
    lo, hi = FEATHER + 2, ov - FEATHER - 2
    c = np.zeros(h, np.int32); c[-1] = lo + int(np.argmin(cost[-1, lo:hi]))
    for y in range(h - 1, 0, -1): c[y - 1] = np.clip(back[y, c[y]], lo, hi - 1)
    x = np.arange(ov)[None, :]
    wgt = np.clip((x - c[:, None]) / FEATHER * 0.5 + 0.5, 0, 1)[..., None]
    out = a[:, :w].copy(); out[:, :ov] = B * (1 - wgt) + A * wgt
    return out


def to_img(arr):
    return Image.fromarray(np.clip(arr + 0.5, 0, 255).astype(np.uint8))


def save_webp(im, name, limit=250_000, q=80):
    p = os.path.join(OUT, name)
    while True:
        im.save(p, 'WEBP', quality=q, method=6)
        if os.path.getsize(p) < limit or q <= 60: break
        q -= 4
    return q


def ground_y(im):
    """아래에서 위로 올라가며 줄이 '민무늬' 가 아니게 되는 첫 줄 = 바닥 시작."""
    a = np.asarray(im, np.float32)
    base = a[-40:].mean((0, 1))
    y = im.height - 1
    while y > 0:
        row = a[y]
        if np.abs(row.mean(0) - base).max() > 14 or row.std(0).max() > 12: break
        y -= 1
    return y + 1


def single(name):
    """보스방 · 엔딩: 한 화면 그림 1920x960."""
    im = raw(name).crop((0, 64, 2048, 64 + 960))
    res = im.resize((W, 900), Image.LANCZOS)
    canvas = Image.new('RGB', (W, H)); canvas.paste(res, (0, 0))
    strip = res.crop((0, 896, W, 900)).resize((24, 1), Image.BOX).resize((W, 1), Image.BICUBIC)
    canvas.paste(strip.resize((W, 60)), (0, 900))
    return canvas


def lift(name):
    im = raw(name)
    im = im.resize((960, round(im.height * 960 / im.width)), Image.LANCZOS)  # 960x1707
    a = np.asarray(im, np.float32)[:1600]                                   # 1600 = 1472 + 128
    out = seam_loop(a.transpose(1, 0, 2)).transpose(1, 0, 2)                # 세로로 이음
    return to_img(out)


def floor_bands(sheet):
    """흰 줄로 나뉜 띠 4개의 (y0, y1)."""
    a = np.asarray(sheet, np.float32)
    white = (a.min(2) > 235).mean(1) > 0.9
    ys = np.where(white)[0]
    cuts = []
    for y in ys:
        if cuts and y - cuts[-1][1] <= 3: cuts[-1][1] = y
        else: cuts.append([y, y])
    edges = [0] + [v for c in cuts for v in (c[0], c[1] + 1)] + [sheet.height]
    bands = [(edges[i], edges[i + 1]) for i in range(0, len(edges), 2) if edges[i + 1] - edges[i] > 120]
    if len(bands) != 4:
        q = sheet.height // 4; bands = [(i * q, (i + 1) * q) for i in range(4)]
        print('  ! 띠를 못 찾아 4등분', cuts)
    return bands


def floor(sheet, band):
    y0, y1 = band
    m = 10                                             # 흰 줄 번짐을 피해 안쪽으로
    im = sheet.crop((0, y0 + m, sheet.width, y1 - m))
    a = seam_loop(np.asarray(im, np.float32))          # 2048 -> 1920
    return to_img(a).resize((W, 320), Image.LANCZOS)


def sha12(p):
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()[:12]


def main():
    os.makedirs(OUT, exist_ok=True); os.makedirs(SEAM, exist_ok=True)
    files = []
    thumbs = []

    def rec(name, im, kind, **extra):
        q = None
        if name.endswith('.webp'): q = save_webp(im, name, limit=extra.pop('limit', 250_000))
        else:
            im.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(os.path.join(OUT, name), optimize=True)
        p = os.path.join(OUT, name)
        e = {'file': name, 'kind': kind, 'w': im.width, 'h': im.height, 'bytes': os.path.getsize(p), **extra}
        files.append(e); thumbs.append((name, im))
        print(name, im.size, q, os.path.getsize(p) // 1024, 'KB', extra)

    for r in BOSS:
        im = single('boss-' + r)
        rec(f'boss-{r}.webp', im, 'boss', region=r, groundY=ground_y(im))
    for e in ENDINGS:
        im = single('ending-' + e)
        rec(f'ending-{e}.webp', im, 'ending', ending=e, groundY=ground_y(im))
    rec('title.webp', raw('title').resize((1920, 1080), Image.LANCZOS), 'title')
    rec('map.webp', raw('map').resize((1920, 1080), Image.LANCZOS), 'map')
    c = raw('card'); cw = round(c.height * 1.6)
    card = c.crop(((c.width - cw) // 2, 0, (c.width + cw) // 2, c.height)).resize((640, 400), Image.LANCZOS)
    card.quantize(256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(os.path.join(HERE, '..', 'card', 'card-bg.png'), optimize=True)
    thumbs.append(('card-bg.png', card))
    for k in ('cave', 'cloud'):
        im = lift('lift-' + k)
        rec(f'lift-{k}.webp', im, 'lift', tile='vertical', seamChecked=True, limit=300_000)
        two = Image.new('RGB', (960, 800)); two.paste(im.crop((0, im.height - 400, 960, im.height)), (0, 0)); two.paste(im.crop((0, 0, 960, 400)), (0, 400))
        two.save(os.path.join(SEAM, f'lift-{k}.jpg'), quality=88)
    for sheet_name, regions in FLOORS.items():
        if not os.path.exists(os.path.join(RAW, sheet_name + '-raw.png')): continue
        sheet = raw(sheet_name); bands = floor_bands(sheet)
        for r, b in zip(regions, bands):
            im = floor(sheet, b)
            mean = [int(v) for v in np.asarray(im, np.float32).mean((0, 1))]
            rec(f'floor-{r}.webp', im, 'floor', region=r, tile='horizontal', seamChecked=True, meanColor='#%02x%02x%02x' % tuple(mean), limit=120_000)
            two = Image.new('RGB', (1200, 320)); two.paste(im.crop((1320, 0, 1920, 320)), (0, 0)); two.paste(im.crop((0, 0, 600, 320)), (600, 0))
            two.save(os.path.join(SEAM, f'floor-{r}.jpg'), quality=88)

    total = sum(f['bytes'] for f in files)
    note = {
        'note': 'boss-* · ending-* = 1920x960 한 화면 그림 (좌우 반복 아님). groundY = 960 높이에서 민무늬 바닥이 시작하는 y. '
                'lift-* = 세로로 이어짐, floor-* = 가로로 이어짐 (seamChecked = 이어 붙여 눈으로 확인). 만들기: art/spritecook/dungeon/bg/build.py',
        'totalBytes': total, 'files': files,
    }
    json.dump(note, open(os.path.join(OUT, 'bg.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('total', total // 1024, 'KB')

    # 한눈에 보기
    cw_, ch_ = 480, 270; cols = 4
    rows = (len(thumbs) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * cw_, rows * ch_), (30, 30, 34))
    for i, (name, im) in enumerate(thumbs):
        t = im.copy(); t.thumbnail((cw_ - 8, ch_ - 8), Image.LANCZOS)
        sheet.paste(t, ((i % cols) * cw_ + (cw_ - t.width) // 2, (i // cols) * ch_ + (ch_ - t.height) // 2))
    sheet.save(os.path.join(HERE, 'all.png'))


# ---------------- 2차 (2026-12-04): 숨은 방 · 좁은 구간 뒤쪽 벽 ----------------
WALL_TONE = {'rock': (122, 114, 108)}             # 동굴 길 (r06) 은 낮의 바위 골짜기 — 보랏빛 어두운 바위는 따로 논다
WALLS = ['plank', 'bamboo', 'rock', 'stone']        # walls-raw.png 의 띠 순서 (곳간 판자 · 대나무 울 · 동굴 바위 · 밤 골목 돌담)


def extra():
    """room.webp (1920x960 한 화면) + wall-<kind>.webp (1366x192, 가로로 이어짐). bg.json 에는 그 항목만 바꿔 넣는다."""
    pj = os.path.join(OUT, 'bg.json')
    note = json.load(open(pj, encoding='utf-8'))
    files = {f['file']: f for f in note['files']}

    def rec(name, im, kind, limit=250_000, **extra_):
        q = save_webp(im, name, limit=limit)
        files[name] = {'file': name, 'kind': kind, 'w': im.width, 'h': im.height, 'bytes': os.path.getsize(os.path.join(OUT, name)), **extra_}
        print(name, im.size, q, files[name]['bytes'] // 1024, 'KB', extra_)

    if os.path.exists(os.path.join(RAW, 'room-raw.png')):
        im = single('room')
        rec('room.webp', im, 'room', groundY=ground_y(im))
    if os.path.exists(os.path.join(RAW, 'walls-raw.png')):
        sheet = raw('walls'); bands = floor_bands(sheet)
        os.makedirs(SEAM, exist_ok=True)
        for k, (y0, y1) in zip(WALLS, bands):
            m = 6
            a = seam_loop(np.asarray(sheet.crop((0, y0 + m, sheet.width, y1 - m)), np.float32))
            if k in WALL_TONE:          # 길 배경의 바위 빛에 맞춘다 (밝기 · 빛깔만 옮김, 무늬는 그대로)
                a = (a - a.mean((0, 1))) * 1.15 + np.array(WALL_TONE[k], np.float32)
            im = to_img(a); im = im.resize((round(im.width * 192 / im.height), 192), Image.LANCZOS)
            mean = [int(v) for v in np.asarray(im, np.float32).mean((0, 1))]
            rec(f'wall-{k}.webp', im, 'wall', limit=90_000, tile='horizontal', seamChecked=True, meanColor='#%02x%02x%02x' % tuple(mean))
            two = Image.new('RGB', (800, 192)); two.paste(im.crop((im.width - 400, 0, im.width, 192)), (0, 0)); two.paste(im.crop((0, 0, 400, 192)), (400, 0))
            two.save(os.path.join(SEAM, f'wall-{k}.jpg'), quality=88)
    note['files'] = list(files.values())
    note['totalBytes'] = sum(f['bytes'] for f in note['files'])
    if 'wall-*' not in note['note']:
        note['note'] += ' · room = 숨은 방 (1920x960) · wall-* = 좁은 구간 뒤쪽 벽 (가로로 이어짐): build.py extra'
    json.dump(note, open(pj, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


# ---------------- 3차 (2026-12-04): 던전풍 길 배경 4 + 바닥 띠 4 ----------------
ROADS = ['cave', 'ruin', 'shrine', 'forest']        # floors-d-raw.png 의 띠 순서도 같다


def mean_hex(im):
    return '#%02x%02x%02x' % tuple(int(v) for v in np.asarray(im, np.float32).mean((0, 1)))


def road():
    """road-<theme>.webp (1920x960, 보스방과 같은 자르기) + floor-<theme>.webp (1920x320, 가로로 이어짐). bg.json 에는 그 항목만 바꿔 넣는다."""
    pj = os.path.join(OUT, 'bg.json')
    note = json.load(open(pj, encoding='utf-8'))
    files = {f['file']: f for f in note['files']}
    os.makedirs(SEAM, exist_ok=True)

    def rec(name, im, kind, limit=250_000, **extra_):
        q = save_webp(im, name, limit=limit)
        files[name] = {'file': name, 'kind': kind, 'w': im.width, 'h': im.height, 'bytes': os.path.getsize(os.path.join(OUT, name)), **extra_}
        print(name, im.size, q, files[name]['bytes'] // 1024, 'KB', extra_)

    for t in ROADS:
        if not os.path.exists(os.path.join(RAW, f'road-{t}-raw.png')): continue
        im = single('road-' + t)
        gy = ground_y(im)
        rec(f'road-{t}.webp', im, 'road', theme=t, groundY=gy, meanColor=mean_hex(im.crop((0, 0, W, gy))), groundColor=mean_hex(im.crop((0, gy, W, H))))
        # 놀이처럼: 그림 | 뒤집은 그림 이 맞닿는 곳 (오른쪽 끝) 과 뒤집은 그림 | 그림 (왼쪽 끝)
        two = Image.new('RGB', (1920, 480)); h = im.resize((960, 480), Image.LANCZOS); m = h.transpose(Image.FLIP_LEFT_RIGHT)
        two.paste(h.crop((480, 0, 960, 480)), (0, 0)); two.paste(m.crop((0, 0, 480, 480)), (480, 0))
        two.paste(m.crop((480, 0, 960, 480)), (960, 0)); two.paste(h.crop((0, 0, 480, 480)), (1440, 0))
        two.save(os.path.join(SEAM, f'road-{t}.jpg'), quality=88)
    if os.path.exists(os.path.join(RAW, 'floors-d-raw.png')):
        sheet = raw('floors-d'); bands = floor_bands(sheet)
        for t, b in zip(ROADS, bands):
            im = floor(sheet, b)
            rec(f'floor-{t}.webp', im, 'floor', theme=t, tile='horizontal', seamChecked=True, meanColor=mean_hex(im), limit=120_000)
            two = Image.new('RGB', (1200, 320)); two.paste(im.crop((1320, 0, 1920, 320)), (0, 0)); two.paste(im.crop((0, 0, 600, 320)), (600, 0))
            two.save(os.path.join(SEAM, f'floor-{t}.jpg'), quality=88)
    note['files'] = list(files.values())
    note['totalBytes'] = sum(f['bytes'] for f in note['files'])
    if 'road-*' not in note['note']:
        note['note'] += ' · road-* = 던전풍 길 배경 (1920x960, 석 장을 나란히 · 가운데는 뒤집어 그림, meanColor = 바닥 위쪽 평균 · groundColor = 맨 바닥 평균) + 그 바닥 띠 floor-cave|ruin|shrine|forest: build.py road'
    json.dump(note, open(pj, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


# ---------------- 4차 (2026-12-17): 구간 전용 길 배경 3 + 바닥 띠 3 (REDRAW-QUEUE 24) ----------------
SECTIONS = ['moon', 'coral', 'feast']             # 달토끼 사당 · 산호 동굴 · 버려진 잔치 마당. floors-e-raw.png 의 띠 순서도 같다 (띠 3개)


def bands_n(sheet, n):
    """흰 줄로 나뉜 띠 n 개의 (y0, y1) — 못 찾으면 n 등분."""
    a = np.asarray(sheet, np.float32)
    ys = np.where((a.min(2) > 235).mean(1) > 0.9)[0]
    cuts = []
    for y in ys:
        if cuts and y - cuts[-1][1] <= 3: cuts[-1][1] = y
        else: cuts.append([y, y])
    edges = [0] + [v for c in cuts for v in (c[0], c[1] + 1)] + [sheet.height]
    bands = [(edges[i], edges[i + 1]) for i in range(0, len(edges), 2) if edges[i + 1] - edges[i] > 120]
    if len(bands) != n:
        q = sheet.height // n; bands = [(i * q, (i + 1) * q) for i in range(n)]
        print('  ! 띠를 못 찾아 등분', cuts)
    return bands


def section():
    """road-moon|coral|feast.webp (1920x960, road 와 같은 자르기) + floor-<같은 이름>.webp (1920x320). bg.json 에는 그 항목만 바꿔 넣는다."""
    pj = os.path.join(OUT, 'bg.json')
    note = json.load(open(pj, encoding='utf-8'))
    files = {f['file']: f for f in note['files']}
    os.makedirs(SEAM, exist_ok=True)

    def rec(name, im, kind, limit=250_000, **extra_):
        q = save_webp(im, name, limit=limit)
        files[name] = {'file': name, 'kind': kind, 'w': im.width, 'h': im.height, 'bytes': os.path.getsize(os.path.join(OUT, name)), **extra_}
        print(name, im.size, q, files[name]['bytes'] // 1024, 'KB', extra_)

    for t in SECTIONS:
        if not os.path.exists(os.path.join(RAW, f'road-{t}-raw.png')): continue
        im = single('road-' + t)
        gy = ground_y(im)
        rec(f'road-{t}.webp', im, 'road', theme=t, groundY=gy, meanColor=mean_hex(im.crop((0, 0, W, gy))), groundColor=mean_hex(im.crop((0, gy, W, H))))
        two = Image.new('RGB', (1920, 480)); h = im.resize((960, 480), Image.LANCZOS); m = h.transpose(Image.FLIP_LEFT_RIGHT)
        two.paste(h.crop((480, 0, 960, 480)), (0, 0)); two.paste(m.crop((0, 0, 480, 480)), (480, 0))
        two.paste(m.crop((480, 0, 960, 480)), (960, 0)); two.paste(h.crop((0, 0, 480, 480)), (1440, 0))
        two.save(os.path.join(SEAM, f'road-{t}.jpg'), quality=88)
    if os.path.exists(os.path.join(RAW, 'floors-e-raw.png')):
        sheet = raw('floors-e')
        for t, b in zip(SECTIONS, bands_n(sheet, len(SECTIONS))):
            im = floor(sheet, b)
            rec(f'floor-{t}.webp', im, 'floor', theme=t, tile='horizontal', seamChecked=True, meanColor=mean_hex(im), limit=120_000)
            two = Image.new('RGB', (1200, 320)); two.paste(im.crop((1320, 0, 1920, 320)), (0, 0)); two.paste(im.crop((0, 0, 600, 320)), (600, 0))
            two.save(os.path.join(SEAM, f'floor-{t}.jpg'), quality=88)
    note['files'] = list(files.values())
    note['totalBytes'] = sum(f['bytes'] for f in note['files'])
    if 'road-moon' not in note['note']:
        note['note'] += ' · road-moon|coral|feast = 구간 전용 길 배경 (달토끼 사당 · 산호 동굴 · 버려진 잔치 마당) + 그 바닥 띠 floor-moon|coral|feast: build.py section'
    json.dump(note, open(pj, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    import sys
    if 'section' in sys.argv[1:]: section()
    elif 'extra' in sys.argv[1:]: extra()
    elif 'road' in sys.argv[1:]: road()
    else: main()
