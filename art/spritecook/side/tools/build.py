"""공용 옆모습 동작 시트 만들기 (시아보글 · 시아산책 · 시아대전 공용).

raw/<id>.png (SpriteCook 2048x1152, 5x2 자세) → shared/images/side/<id>.png (960x384, 192px 칸 5x2)
  1줄: idle, run1, run2, run3, run4      2줄: jumpUp, jumpDown, hurt, attack, hang
같이 만드는 것: art/spritecook/side/all.png (13장 모아 보기), run.png · run.gif (달리기 확인),
               notes.json 의 sheets (칸마다 테두리 상자 · 발 y).  notes.json 의 assets/credits 는 손으로 적은 것을 그대로 둔다.

실행: python art/spritecook/side/tools/build.py [id ...]     (id 없으면 13마리 전부)
필요: Pillow, numpy
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
SIDE = os.path.join(ROOT, 'art', 'spritecook', 'side')
OUT = os.path.join(ROOT, 'shared', 'images', 'side')
TWELVE = os.path.join(ROOT, 'games', 'twelve', 'public', 'art')

IDS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat']
KO = {'rat': '쥐', 'ox': '소', 'tiger': '호랑이', 'rabbit': '토끼', 'dragon': '용', 'snake': '뱀', 'horse': '말',
      'sheep': '양', 'monkey': '원숭이', 'rooster': '닭', 'dog': '개', 'pig': '돼지', 'cat': '고양이'}
NAMES = ['idle', 'run1', 'run2', 'run3', 'run4', 'jumpUp', 'jumpDown', 'hurt', 'attack', 'hang']
KO_FRAME = ['서기', '달리기1', '달리기2', '달리기3', '달리기4', '점프 오름', '점프 내림', '넘어짐', '공격(빈손)', '매달리기']
CELL = 192
BASE_Y = 186          # 땅을 딛는 칸의 발끝 y (칸 안 좌표, 이 줄 바로 위까지 그림)
GROUND = {0, 1, 3, 4, 8}
IDLE_H = 168          # 열두길 시트에서 키 186 인 캐릭터의 서 있는 키
TWELVE_H = 186
MAX_H = 188           # 한 칸에 넣을 수 있는 가장 큰 높이
FRAME_SHRINK = 0.92   # 키가 넘치는 칸만 따로 줄일 수 있는 한도
MAX_W = 188
HANG_TOP = 4          # 매달리기 칸: 손(맨 위)이 모든 캐릭터에서 같은 y
# 매달리기 칸을 따로 다시 그린 캐릭터 (raw/hang-a.png 의 5x2 순서). 첫 시트는 팔이 머리 뒤에 숨어 주먹만 뿔처럼 보였다.
HANG_IDS = ['rat', 'ox', 'tiger', 'dragon', 'horse', 'sheep', 'monkey', 'dog', 'pig', 'cat']
HANG_SQUASH = 0.84    # 다시 그린 매달리기 칸을 세로로만 누를 수 있는 한도
RUN2_LIFT = (6, 20)   # 달리기2(공중 자세)가 땅에서 뜨는 높이 범위


def clean_alpha(im):
    """배경에 깔린 옅은 갈색 안개(알파 1~60)를 지우고 가장자리를 다시 편다.
    알파 60 이하 -> 0, 190 이상 -> 255. 몸에서 떨어진 작은 점(먼지)도 지운다.
    (줄일 때는 알파를 미리 곱하므로 투명한 곳의 색이 가장자리에 묻어 어두운 테가 생기지 않는다)"""
    a = np.array(im.convert('RGBA')).astype(np.float32)
    al = np.clip((a[:, :, 3] - 60) * 255 / (190 - 60), 0, 255)
    # 먼지 지우기: 굵기 5px 이상인 덩어리에서 16px 안쪽만 남긴다
    solid = Image.fromarray(((al > 128) * 255).astype(np.uint8))
    near = solid.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(33))
    al[np.array(near) == 0] = 0
    a[:, :, 3] = al
    a[al == 0] = 0
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


def runs(v, min_len):
    r, s = [], None
    for i, x in enumerate(v):
        if x and s is None:
            s = i
        if not x and s is not None:
            r.append((s, i))
            s = None
    if s is not None:
        r.append((s, len(v)))
    return [x for x in r if x[1] - x[0] >= min_len]


def split_frames(im):
    """알파 투영으로 2줄 x 5칸을 찾는다. 반환: [(잘라낸 그림, 원본에서의 top, bottom, 줄)] 10개"""
    m = np.array(im)[:, :, 3] > 128
    rr = runs(m.sum(1) > 0, 60)
    if len(rr) != 2:
        # 줄 사이가 붙었으면 가장 빈 가로줄에서 나눈다
        prof = m.sum(1)
        mid = im.height // 2
        cut = mid - 150 + int(np.argmin(prof[mid - 150:mid + 150]))
        ys = np.where(prof > 0)[0]
        rr = [(ys[0], cut), (cut, ys[-1] + 1)]
    frames = []
    for ri, (y0, y1) in enumerate(rr):
        cc = runs(m[y0:y1].sum(0) > 0, 40)
        if len(cc) != 5:
            raise SystemExit(f'칸 수가 5가 아님: 줄 {ri} → {cc}')
        for (x0, x1) in cc:
            sub = im.crop((x0, y0, x1, y1))
            mm = np.array(sub)[:, :, 3] > 128
            ys = np.where(mm.sum(1) > 0)[0]
            xs = np.where(mm.sum(0) > 0)[0]
            # 이 칸의 가장 큰 덩어리와 떨어진 조각 중 먼 것은 이웃 칸 것이 아니라 같은 칸이므로 그대로 둔다
            f = sub.crop((max(0, xs[0] - 2), max(0, ys[0] - 2), min(sub.width, xs[-1] + 3), min(sub.height, ys[-1] + 3)))
            frames.append((f, y0 + ys[0], y0 + ys[-1] + 1, ri))
    return frames


def resize_premult(im, size):
    """알파를 미리 곱해 줄인다 (가장자리에 어두운·밝은 테가 생기지 않게)."""
    a = np.array(im).astype(np.float32) / 255
    a[:, :, :3] *= a[:, :, 3:4]
    chans = [Image.fromarray(a[:, :, c]).resize(size, Image.LANCZOS) for c in range(4)]
    b = np.stack([np.array(c) for c in chans], -1)
    al = np.clip(b[:, :, 3:4], 0, 1)
    rgb = np.where(al > 1e-4, b[:, :, :3] / np.maximum(al, 1e-4), 0)
    out = np.concatenate([np.clip(rgb, 0, 1), al], -1)
    out = (out * 255 + 0.5).astype(np.uint8)
    out[out[:, :, 3] < 8] = 0
    return Image.fromarray(out, 'RGBA')


def twelve_ratio(cid):
    """열두길 시트 옆모습 서기(둘째 줄 첫 칸)의 키 / 186 — 캐릭터끼리의 크기 비율을 그대로 따른다."""
    im = Image.open(os.path.join(TWELVE, f'hero-{cid}.png')).convert('RGBA').crop((0, 192, 192, 384))
    bb = im.getbbox()
    return (bb[3] - bb[1]) / TWELVE_H


def tight(im):
    m = np.array(im)[:, :, 3] > 128
    ys = np.where(m.sum(1) > 0)[0]
    xs = np.where(m.sum(0) > 0)[0]
    return int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1


def head_width(f, top_part=1.0):
    """가장 넓은 가로줄의 폭 (머리 폭). top_part: 위에서부터 볼 비율"""
    m = np.array(f)[:, :, 3] > 128
    m = m[:max(1, int(m.shape[0] * top_part))]
    w = [np.where(r)[0] for r in m]
    return max((x[-1] - x[0] + 1) for x in w if len(x))


_hang_sheet = None


def hang_frame(cid, frames):
    """매달리기 칸을 따로 그린 시트(raw/hang-a.png, HANG_IDS 순서)에서 가져와 머리 폭이 같아지게 맞춘다."""
    global _hang_sheet
    if _hang_sheet is None:
        _hang_sheet = split_frames(clean_alpha(Image.open(os.path.join(SIDE, 'raw', 'hang-a.png'))))
    f = _hang_sheet[HANG_IDS.index(cid)][0]
    k = head_width(frames[0][0], 0.55) / head_width(f)
    f = f.resize((round(f.width * k), round(f.height * k)), Image.LANCZOS)
    old = frames[9]
    return (f, old[2] - f.height, old[2], old[3])


def build(cid):
    raw = Image.open(os.path.join(SIDE, 'raw', cid + '.png'))
    frames = split_frames(clean_alpha(raw))
    if cid in HANG_IDS and os.path.exists(os.path.join(SIDE, 'raw', 'hang-a.png')):
        frames[9] = hang_frame(cid, frames)
    idle_h = frames[0][2] - frames[0][1]
    want = IDLE_H * twelve_ratio(cid)
    # 전체 배율: 서 있는 키를 맞추되 가장 넓은 칸이 칸 폭에 들어가야 한다.
    sc = min(want / idle_h, MAX_W / max(f[0].width - 4 for f in frames))
    # 팔을 위로 뻗어 키가 큰 칸(매달리기 등)은 그 칸만 최대 8% 줄여 넣고, 그래도 넘치면 전체 배율을 낮춘다.
    redrawn = cid in HANG_IDS and os.path.exists(os.path.join(SIDE, 'raw', 'hang-a.png'))
    tallest = max(f[2] - f[1] for i, f in enumerate(frames) if not (redrawn and i == 9))
    if tallest * sc * FRAME_SHRINK > MAX_H:
        sc = MAX_H / (tallest * FRAME_SHRINK)
    base = [frames[0][2], frames[8][2]]     # 줄마다 땅 높이: 서기 발끝, 공격 발끝
    sheet = Image.new('RGBA', (CELL * 5, CELL * 2))
    info = []
    for i, (f, top, bot, ri) in enumerate(frames):
        fs = sc * min(1.0, MAX_H / ((bot - top) * sc))      # 이 칸의 배율 (대부분 sc 그대로)
        vs = 1.0                                            # 세로만 더 누르는 비율
        if redrawn and i == 9:
            # 다시 그린 매달리기는 몸이 길게 늘어나 있다: 전체 8% 까지 줄이고, 남는 만큼은 세로로만 눌러 원래 비율에 가깝게
            fs = sc * max(FRAME_SHRINK, min(1.0, MAX_H / ((bot - top) * sc)))
            vs = min(1.0, MAX_H / ((bot - top) * fs))
            if vs < HANG_SQUASH:
                fs *= vs / HANG_SQUASH
                vs = HANG_SQUASH
        g = resize_premult(f, (max(1, round(f.width * fs)), max(1, round(f.height * fs * vs))))
        x0, y0, x1, y1 = tight(g)
        g = g.crop((x0, y0, x1, y1))
        w, h = g.size
        if i in GROUND:
            feet = BASE_Y
        elif i == 2:
            lift = round((base[0] - bot) * sc)
            feet = BASE_Y - min(max(lift, RUN2_LIFT[0]), RUN2_LIFT[1])
        elif i == 9:
            feet = HANG_TOP + h
        else:
            feet = BASE_Y + round((bot - base[ri]) * sc)
        y = min(max(feet - h, 2), CELL - 2 - h)
        # 가로: 알파 무게중심을 칸 가운데에 (꼬리 때문에 몸이 밀리지 않게), 칸 밖으로는 안 나가게
        al = np.array(g)[:, :, 3].astype(np.float32)
        cx = float((al.sum(0) * np.arange(w)).sum() / al.sum())
        x = min(max(round(CELL / 2 - cx), 2), CELL - 2 - w)
        ox, oy = (i % 5) * CELL, (i // 5) * CELL
        sheet.alpha_composite(g, (ox + x, oy + y))
        info.append(dict(name=NAMES[i], x=x, y=y, w=w, h=h, feetY=y + h, ground=i in GROUND, scale=round(fs / sc, 3), squashY=round(vs, 3)))
    return sheet, sc, info


def save_small(sheet, path):
    """256색 팔레트(알파 포함)로 줄여 저장. 색이 많이 틀어지면 원래 색 그대로 저장."""
    a = np.array(sheet)
    a[a[:, :, 3] == 0] = 0
    sheet = Image.fromarray(a, 'RGBA')
    q = sheet.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    back = np.array(q.convert('RGBA')).astype(np.float32)
    err = np.abs(back - a.astype(np.float32))[a[:, :, 3] > 0]
    mean = float(err.mean()) if err.size else 0
    if mean <= 3.0:
        q.save(path, optimize=True)
        mode = 'palette256'
    else:
        sheet.save(path, optimize=True)
        mode = 'rgba'
    return mode, round(mean, 2), os.path.getsize(path)


def font(size):
    for f in ('malgunbd.ttf', 'malgun.ttf'):
        p = os.path.join(r'C:\Windows\Fonts', f)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def contact(sheets):
    """all.png — 13장을 이름표와 함께. 빨간 줄 = 발끝 기준선(y 186)."""
    S = 96
    pad, lab = 12, 110
    W = lab + S * 10 + pad * 2
    H = pad + 28 + len(sheets) * (S + 6) + pad
    INK, PAPER = (58, 42, 34), (250, 244, 230)
    P = Image.new('RGBA', (W, H), PAPER)
    d = ImageDraw.Draw(P)
    for k, n in enumerate(KO_FRAME):
        d.text((lab + pad + k * S + S / 2, pad + 4), n, font=font(13), fill=INK, anchor='ma')
    for r, (cid, sh) in enumerate(sheets.items()):
        y = pad + 28 + r * (S + 6)
        d.text((pad, y + S / 2), f'{KO[cid]}\n{cid}', font=font(15), fill=INK, anchor='lm')
        for i in range(10):
            x = lab + pad + i * S
            d.rectangle((x, y, x + S - 1, y + S - 1), fill=(232, 224, 205), outline=(205, 193, 170))
            by = y + round(BASE_Y * S / CELL)
            d.line((x, by, x + S - 1, by), fill=(215, 130, 120))
            c = sh.crop(((i % 5) * CELL, (i // 5) * CELL, (i % 5) * CELL + CELL, (i // 5) * CELL + CELL))
            P.alpha_composite(c.resize((S, S), Image.LANCZOS), (x, y))
    P.convert('RGB').save(os.path.join(SIDE, 'all.png'), optimize=True)


def run_preview(sheets, ids=('rat', 'dragon', 'rooster', 'snake', 'cat')):
    """run.png (달리기 4칸 나란히) · run.gif (돌려 보기, 0.11초/칸)"""
    ids = [i for i in ids if i in sheets]
    if not ids:
        return
    PAPER = (250, 244, 230)
    strip = Image.new('RGBA', (CELL * 4, CELL * len(ids)), PAPER)
    d = ImageDraw.Draw(strip)
    for r, cid in enumerate(ids):
        d.line((0, r * CELL + BASE_Y, CELL * 4, r * CELL + BASE_Y), fill=(215, 130, 120))
        for k in range(4):
            strip.alpha_composite(sheets[cid].crop(((k + 1) * CELL, 0, (k + 2) * CELL, CELL)), (k * CELL, r * CELL))
    strip.convert('RGB').save(os.path.join(SIDE, 'run.png'), optimize=True)
    gif = []
    for k in range(4):
        fr = Image.new('RGBA', (CELL * len(ids), CELL), PAPER)
        ImageDraw.Draw(fr).line((0, BASE_Y, fr.width, BASE_Y), fill=(215, 130, 120))
        for r, cid in enumerate(ids):
            fr.alpha_composite(sheets[cid].crop(((k + 1) * CELL, 0, (k + 2) * CELL, CELL)), (r * CELL, 0))
        gif.append(fr.convert('RGB'))
    gif[0].save(os.path.join(SIDE, 'run.gif'), save_all=True, append_images=gif[1:], duration=110, loop=0)


def main():
    ids = sys.argv[1:] or IDS
    os.makedirs(OUT, exist_ok=True)
    notes_path = os.path.join(SIDE, 'notes.json')
    notes = json.load(open(notes_path, encoding='utf-8')) if os.path.exists(notes_path) else {}
    sheets_info = notes.get('sheets', {})
    for cid in ids:
        sheet, sc, info = build(cid)
        mode, err, size = save_small(sheet, os.path.join(OUT, cid + '.png'))
        sheets_info[cid] = dict(file=f'shared/images/side/{cid}.png', scaleFromRaw=round(sc, 4), png=mode,
                                colorError=err, bytes=size, idleH=info[0]['h'], frames=info)
        print(f'{cid:8s} sc {sc:.3f} idle {info[0]["h"]:3d} maxW {max(f["w"] for f in info):3d} '
              f'maxH {max(f["h"] for f in info):3d} {mode} err {err} {size // 1024} KB')
    notes['sheets'] = {k: sheets_info[k] for k in IDS if k in sheets_info}
    json.dump(notes, open(notes_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    done = {c: Image.open(os.path.join(OUT, c + '.png')).convert('RGBA') for c in IDS
            if os.path.exists(os.path.join(OUT, c + '.png'))}
    contact(done)
    run_preview(done)


if __name__ == '__main__':
    main()
