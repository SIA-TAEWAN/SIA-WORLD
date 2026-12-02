# 화투 새 그림 미리보기: SpriteCook 시트(달마다 2x2 네 장, 글자·테두리 없는 그림)를 낱장으로 자르고
# PIL 로 테두리·종류 표시를 얹는다. 게임 파일(shared/images/hwatu)은 건드리지 않는다.
#   python build.py   → full/cards/<id>.png (240x372, 49장), full/gallery.png, full/gallery-small.png, full/index.html
# (시안 3장 cards/ · compare.png 은 처음 시안 때 만든 것 그대로 둔다.)
from PIL import Image, ImageDraw, ImageFont
import os, random
HERE = os.path.dirname(os.path.abspath(__file__))
FULL = os.path.join(HERE, 'full')
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OLD = os.path.join(REPO, 'shared', 'images', 'hwatu', 'cards')
W, H, S = 240, 372, 4            # 게임 크기, 그릴 때 배율
OUTLINE, RED, GOLD, CREAM = '#2a1a10', '#E0352B', '#f0a500', '#FBF3DC'
FONT = r'C:\Windows\Fonts\malgunbd.ttf'
FELT = '#3f7a52'

# ── 규칙 (240 폭 기준) ──
# 테두리: 바깥선 3 + 빨간 테두리 8 + 안선 3 (광만 안선이 금색), 모서리 반지름 20
# 종류 표시 = 왼쪽 위 원, 왼쪽 위 모서리에서 같은 여백(8). 겹친 손패(폭 50, 28씩)에서 보이는 왼쪽 134 안에 다 들어온다.
#   광   : 지름 84, 빨강 원 + 금테 + 흰 '光'
#   쌍피 : 지름 84, 먹색 원 + 크림테 + 금색 '쌍'
#   띠   : 지름 64, 리본색 원 + 크림테 + 흰 글자 — 홍(빨강) · 청(파랑) · 초(초록) · 비(갈색)
#   열끗 : 지름 64, 금색(--accent) 원 + 크림테 + 먹색 '열'
#   피   : 표시 없음
# 띠 색은 DESIGN.md 값: 홍단 #E8564A 대신 그림 리본과 같은 #E0352B, 청단 #3D8BFF, 초단 #4CB86A → 그림에 맞춰 조금 진하게, 비띠 #8A6A4A
DAN = {'hong': ('#E0352B', '홍'), 'cheong': ('#2F6FE8', '청'), 'cho': ('#2FA35A', '초'), 'bi': ('#8A6A4A', '비')}

MONTHS = ['송학', '매조', '벚꽃', '흑싸리', '난초', '모란', '홍싸리', '공산', '국화', '단풍', '오동', '비']
# 달마다 시트 칸 순서(왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래) = matgo.ts 카드 순서
ORDER = {
    1: ['gwang', 'tti', 'pi1', 'pi2'], 2: ['yeol', 'tti', 'pi1', 'pi2'], 3: ['gwang', 'tti', 'pi1', 'pi2'],
    4: ['yeol', 'tti', 'pi1', 'pi2'], 5: ['yeol', 'tti', 'pi1', 'pi2'], 6: ['yeol', 'tti', 'pi1', 'pi2'],
    7: ['yeol', 'tti', 'pi1', 'pi2'], 8: ['gwang', 'yeol', 'pi1', 'pi2'], 9: ['yeol', 'tti', 'pi1', 'pi2'],
    10: ['yeol', 'tti', 'pi1', 'pi2'], 11: ['gwang', 'ssangpi', 'pi1', 'pi2'], 12: ['gwang', 'yeol', 'tti', 'ssangpi'],
}
TTI = {1: 'hong', 2: 'hong', 3: 'hong', 4: 'cho', 5: 'cho', 7: 'cho', 6: 'cheong', 9: 'cheong', 10: 'cheong', 12: 'bi'}
KIND_KO = {'gwang': '광', 'yeol': '열끗', 'tti': '띠', 'pi1': '피', 'pi2': '피', 'ssangpi': '쌍피'}
# 칸을 카드 비율로 자를 때 세로 어디를 남길지 (0 = 위쪽, 1 = 아래쪽). 기본: 피 = 아래, 나머지 = 가운데
ANCHOR = {'m03-gwang': 0.6, 'm08-gwang': 1, 'm08-yeol': 1, 'm11-ssangpi': 0, 'm11-gwang': 1,
          'm12-gwang': 1, 'm12-yeol': 0, 'm12-tti': 0.5, 'm12-ssangpi': 0.2}
# 좌우 뒤집기: 피 둘째 장은 그림이 오른쪽에 몰려 겹친 손패(왼쪽만 보임)에서 빈 카드로 보여서
FLIP = {'m%02d-pi2' % m for m in (1, 2, 3, 4, 5, 6, 7, 9, 10)}
# 다시 그린 시트 {달: 파일 이름} — 1월(띠 얼룩·리본 폭), 8월(달이 테두리에 잘림), 11월(전통 '똥광' 구성: 먹색 오동잎 덩어리 + 닭 닮은 봉황 머리, 보라 꽃 뺌), 12월(광 우산이 표시에 닿음, 쌍피를 전통 쪽으로). 옛 시트는 raw/ 에 그대로
SHEET = {1: 'm01-sheet-v2.png', 8: 'm08-sheet-v2.png', 11: 'm11-sheet-v2.png', 12: 'm12-sheet-v2.png'}


def card_ids():
    return [('m%02d-%s' % (m, s), m, s) for m in range(1, 13) for s in ORDER[m]]


def divider(gray, axis):
    """시트 가운데 근처의 가름선(어두운 줄) 범위를 찾는다. axis 0 = 세로선(x), 1 = 가로선(y)."""
    w, h = gray.size
    n = w if axis == 0 else h
    px = gray.load()
    best = []
    for i in range(n // 2 - 90, n // 2 + 90):
        if axis == 0:
            dark = sum(1 for y in range(0, h, 4) if px[i, y] < 110) / (h / 4)
        else:
            dark = sum(1 for x in range(0, w, 4) if px[x, i] < 110) / (w / 4)
        if dark > 0.6:
            best.append(i)
    if not best:
        return n // 2 - 3, n // 2 + 3
    return best[0], best[-1]


def cells(sheet):
    g = sheet.convert('L')
    x0, x1 = divider(g, 0)
    y0, y1 = divider(g, 1)
    m, e = 9, 4                  # 가름선 옆 여유, 바깥 가장자리 여유
    w, h = sheet.size
    return [(e, e, x0 - m, y0 - m), (x1 + m, e, w - e, y0 - m), (e, y1 + m, x0 - m, h - e), (x1 + m, y1 + m, w - e, h - e)]


def badge(d, kind, dan=None):
    if kind in ('gwang', 'ssangpi'):
        r = 42
        fill, ring, ink, ch = {'gwang': (RED, GOLD, '#ffffff', '光'), 'ssangpi': (OUTLINE, CREAM, GOLD, '쌍')}[kind]
        fs = 50
    elif kind == 'yeol':
        r, fill, ring, ink, ch, fs = 32, GOLD, CREAM, OUTLINE, '열', 36
    else:
        r = 32
        fill, ch = DAN[dan]
        ring, ink, fs = CREAM, '#ffffff', 38
    cx = cy = (8 + r) * S
    r *= S
    rw = (5 if kind in ('gwang', 'ssangpi') else 4) * S
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=OUTLINE)
    d.ellipse([cx - r + 3 * S, cy - r + 3 * S, cx + r - 3 * S, cy + r - 3 * S], fill=ring)
    d.ellipse([cx - r + 3 * S + rw, cy - r + 3 * S + rw, cx + r - 3 * S - rw, cy + r - 3 * S - rw], fill=fill)
    if ch:
        f = ImageFont.truetype(FONT, fs * S)
        d.text((cx, cy - S), ch, font=f, fill=ink, anchor='mm', stroke_width=0 if kind == 'yeol' else S, stroke_fill=ink)


def frame(art, kind, dan=None):
    """art: 카드 안쪽에 들어갈 그림(아무 크기, 비율은 맞춰 둔 것)."""
    w, h = W * S, H * S
    b = 14 * S
    aw, ah = w - 2 * b, h - 2 * b
    art = art.resize((aw, ah), Image.LANCZOS)
    card = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle([0, 0, w - 1, h - 1], 20 * S, fill=OUTLINE)
    d.rounded_rectangle([3 * S, 3 * S, w - 1 - 3 * S, h - 1 - 3 * S], 17 * S, fill=RED)
    d.rounded_rectangle([11 * S, 11 * S, w - 1 - 11 * S, h - 1 - 11 * S], 9 * S, fill=GOLD if kind == 'gwang' else OUTLINE)
    m = Image.new('L', (aw, ah), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, aw - 1, ah - 1], 6 * S, fill=255)
    card.paste(art, (b, b), m)
    if kind in ('gwang', 'ssangpi', 'yeol'):
        badge(d, kind)
    elif kind == 'tti':
        badge(d, 'tti', dan)
    return card.resize((W, H), Image.LANCZOS)


def fit(img, box, anchor):
    """box 안에서 카드 안쪽 비율(212:344)로 자른다."""
    x0, y0, x1, y1 = box
    ratio = (W - 28) / (H - 28)
    cw, ch = x1 - x0, y1 - y0
    if cw / ch > ratio:          # 칸이 더 넓다 → 좌우를 자른다
        nw = round(ch * ratio); x0 += (cw - nw) // 2; x1 = x0 + nw
    else:
        nh = round(cw / ratio); y0 += round((ch - nh) * anchor); y1 = y0 + nh
    return img.crop((x0, y0, x1, y1))


def build_cards():
    out = {}
    for m in range(1, 13):
        sheet = Image.open(os.path.join(FULL, 'raw', SHEET.get(m, 'm%02d-sheet.png' % m))).convert('RGB')
        for box, suf in zip(cells(sheet), ORDER[m]):
            cid = 'm%02d-%s' % (m, suf)
            kind = 'pi' if suf in ('pi1', 'pi2') else suf
            art = fit(sheet, box, ANCHOR.get(cid, 1 if kind == 'pi' else 0.5))
            if cid in FLIP:
                art = art.transpose(Image.FLIP_LEFT_RIGHT)
            out[cid] = frame(art, kind, TTI.get(m))
    back = Image.open(os.path.join(FULL, 'raw', 'back-raw.png')).convert('RGB')
    out['back'] = frame(fit(back, (0, 0) + back.size, 0.5), 'back')
    os.makedirs(os.path.join(FULL, 'cards'), exist_ok=True)
    for cid, im in out.items():
        im.save(os.path.join(FULL, 'cards', cid + '.png'))
    return out


def old_card(cid):
    return Image.open(os.path.join(OLD, cid + '.png')).convert('RGBA')


def gallery(new):
    cw, ch, gap, lab, top = 180, 279, 10, 96, 56
    colw = 4 * (cw + gap)
    width = lab + colw + 40 + colw + 10
    rows = 13
    im = Image.new('RGB', (width, top + rows * (ch + 14) + 10), FELT)
    d = ImageDraw.Draw(im)
    f, fb = ImageFont.truetype(FONT, 22), ImageFont.truetype(FONT, 26)
    d.text((lab, 14), '새 그림', font=fb, fill='white')
    d.text((lab + colw + 40, 14), '지금 그림', font=fb, fill='white')
    for r in range(rows):
        y = top + r * (ch + 14)
        if r < 12:
            m = r + 1
            d.text((10, y + ch // 2 - 30), '%d월' % m, font=fb, fill='white')
            d.text((10, y + ch // 2 + 4), MONTHS[r], font=f, fill='#e8f3d8')
            ids = ['m%02d-%s' % (m, s) for s in ORDER[m]]
        else:
            d.text((10, y + ch // 2 - 14), '뒷면', font=fb, fill='white')
            ids = ['back']
        for i, cid in enumerate(ids):
            for col, src in ((0, new[cid]), (1, old_card(cid))):
                s = src.resize((cw, ch), Image.LANCZOS)
                im.paste(s, (lab + col * (colw + 40) + i * (cw + gap), y), s)
    im.save(os.path.join(FULL, 'gallery.png'))


def gallery_small(new):
    ids = [c[0] for c in card_ids()]
    old = {c: old_card(c) for c in ids + ['back']}
    rnd = random.Random(7)
    hands = [('아무 손패 10장', rnd.sample(ids, 10)), ('아무 손패 10장', rnd.sample(ids, 10)),
             ('띠만 (홍·청·초·비)', [c for c in ids if c.endswith('tti')]),
             ('열끗과 피 섞음', [c for m in (2, 4, 5, 6, 7, 9, 10) for c in ('m%02d-yeol' % m, 'm%02d-pi1' % m)][:12]),
             ('광 · 쌍피 · 피', ['m01-gwang', 'm01-pi1', 'm03-gwang', 'm08-gwang', 'm08-pi2', 'm11-gwang', 'm11-ssangpi', 'm11-pi1', 'm12-gwang', 'm12-ssangpi'])]
    f, fb = ImageFont.truetype(FONT, 18), ImageFont.truetype(FONT, 22)
    half = 20 + 3 * (4 * 64 + 26)
    h_all = 4 * 103 + 103 + 20
    height = 50 + h_all + 20 + len(hands) * 118 + 20
    im = Image.new('RGB', (half * 2 + 20, height), FELT)
    d = ImageDraw.Draw(im)
    for col, (name, src) in enumerate((('새 그림', new), ('지금 그림', old))):
        x0 = 20 + col * half
        d.text((x0, 12), name + ' — 게임 크기 (폭 60)', font=fb, fill='white')
        for m in range(1, 13):
            gx, gy = x0 + ((m - 1) % 3) * (4 * 64 + 26), 50 + ((m - 1) // 3) * 103
            for i, s in enumerate(ORDER[m]):
                c = src['m%02d-%s' % (m, s)].resize((60, 93), Image.LANCZOS)
                im.paste(c, (gx + i * 64, gy), c)
        c = src['back'].resize((60, 93), Image.LANCZOS)
        im.paste(c, (x0, 50 + 4 * 103 + 6), c)
        y = 50 + h_all + 20
        for label, hand in hands:
            d.text((x0, y), '손패처럼 겹침 (폭 50, 28씩) — ' + label, font=f, fill='white')
            for i, cid in enumerate(hand):
                c = src[cid].resize((50, 78), Image.LANCZOS)
                im.paste(c, (x0 + i * 28, y + 28), c)
            y += 118
    im.save(os.path.join(FULL, 'gallery-small.png'))


def html():
    rows = []
    for m in range(1, 13):
        cells_ = []
        for s in ORDER[m]:
            cid = 'm%02d-%s' % (m, s)
            name = KIND_KO[s] + (' (' + {'hong': '홍단', 'cheong': '청단', 'cho': '초단', 'bi': '비띠'}[TTI[m]] + ')' if s == 'tti' else '')
            cells_.append('<figure><div class="pair"><img class="new" src="cards/%s.png" alt="새 %s"><img class="old" src="../../../../shared/images/hwatu/cards/%s.png" alt="지금 %s"></div><figcaption>%s<small>%s</small></figcaption></figure>' % (cid, cid, cid, cid, name, cid))
        rows.append('<section><h2>%d월 <span>%s</span></h2><div class="row">%s</div></section>' % (m, MONTHS[m - 1], ''.join(cells_)))
    rows.append('<section><h2>뒷면</h2><div class="row"><figure><div class="pair"><img class="new" src="cards/back.png" alt="새 뒷면"><img class="old" src="../../../../shared/images/hwatu/cards/back.png" alt="지금 뒷면"></div><figcaption>뒷면<small>back</small></figcaption></figure></div></section>')
    page = '''<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>맞고 화투 새 그림 미리보기</title>
<style>
:root{--bg:#3f7a52;--panel:#FBF3DC;--ink:#2a1a10;--sub:#8A6A4A;--accent:#f0a500;--w:240px}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font-family:"Malgun Gothic","Apple SD Gothic Neo",sans-serif}
header{position:sticky;top:0;z-index:2;background:var(--panel);border-bottom:3px solid var(--ink);padding:10px 16px;display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center}
h1{font-size:18px;margin:0 8px 0 0}label{font-size:14px;display:flex;gap:6px;align-items:center;cursor:pointer}
main{padding:16px;max-width:2200px;margin:0 auto}
section{background:var(--panel);border:3px solid var(--ink);border-radius:16px;padding:12px 16px 16px;margin:0 0 16px}
h2{font-size:20px;margin:0 0 10px}h2 span{color:var(--sub);font-size:16px;margin-left:6px}
.row{display:flex;flex-wrap:wrap;gap:18px}figure{margin:0}
.pair{display:flex;gap:6px;background:var(--bg);border-radius:12px;padding:8px}
.pair img{width:var(--w);height:auto;display:block}
figcaption{font-weight:700;margin-top:6px;font-size:15px}figcaption small{font-weight:400;color:var(--sub);margin-left:8px}
body.only-new .old,body.only-old .new{display:none}
.tag{font-size:12px;color:var(--sub)}
</style></head><body>
<header><h1>맞고 화투 새 그림 미리보기</h1>
<label><input type="radio" name="v" value="" checked>나란히 (왼쪽 새 그림 · 오른쪽 지금 그림)</label>
<label><input type="radio" name="v" value="only-new">새 그림만</label>
<label><input type="radio" name="v" value="only-old">지금 그림만</label>
<label>크기 <input id="size" type="range" min="50" max="240" value="240"><span id="sv" class="tag">240</span></label>
<span class="tag">폭 60 = 게임 바닥패 크기, 50 = 손패</span></header>
<main>
%s
</main>
<script>
document.querySelectorAll('input[name=v]').forEach(function(r){r.addEventListener('change',function(){document.body.className=r.value})});
var s=document.getElementById('size');s.addEventListener('input',function(){document.documentElement.style.setProperty('--w',s.value+'px');document.getElementById('sv').textContent=s.value});
</script>
</body></html>
''' % '\n'.join(rows)
    with open(os.path.join(FULL, 'index.html'), 'w', encoding='utf-8') as fp:
        fp.write(page)


def main():
    new = build_cards()
    gallery(new)
    gallery_small(new)
    html()
    print(len(new), 'cards')


main()
