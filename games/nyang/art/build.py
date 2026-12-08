"""
시아집사 그림 → 게임용 사본.

  python art/build.py

1) 고양이 자세 (art/spritecook/poses/*.png + assets.json 의 foot · scale) 와 츄르 핥기 8칸 (art/spritecook/churu/lick-*.png,
   assets-world.json 의 foot · scale) → public/art/cat/<자세>.webp (무손실, 픽셀 그대로) + src/data/poses.gen.ts
   (같은 그림의 PNG 는 art/cat/<자세>.png — 사이트에는 안 올라가고 tests/cat-head.test.ts 가 머리 높이를 잰다)
   모든 자세를 같은 배율(K × scale)로 줄이고 가장자리에 여백(PAD)을 덧댄다. 그래서 화면에서는 모든 자세를 같은 크기로 그리고
   기준점(foot)을 바닥의 같은 자리에 놓으면 자세를 바꿔도 고양이가 튀지 않는다.
2) 방 · 베란다 · 물건 · 식물 · 가구 (art/spritecook/<폴더>/ + assets-world.json) → public/art/world/*.webp + src/data/world.gen.ts
   방 배경은 세 조각으로 나눈다: 벽(줄무늬 한 주기 42px × 9 = 378px 를 가로로 되풀이) · 바닥(늘려 씀) · 창(유리 투명, 뒤에 창밖 풍경).
   그래야 방 화면의 가로세로 비가 그림(9:16)과 달라도 창을 자르지 않고 원하는 자리에 둘 수 있다.
_sheets · _rejected · *.html · lick-sheet · lick.webp · card-original 은 쓰지 않는다 (원본 보관용).
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
SC = HERE / 'spritecook'
SRC = SC / 'poses'
OUT = HERE.parent / 'public' / 'art' / 'cat'
PNG_OUT = HERE / 'cat'
WOUT = HERE.parent / 'public' / 'art' / 'world'
GEN = HERE.parent / 'src' / 'data' / 'poses.gen.ts'
WGEN = HERE.parent / 'src' / 'data' / 'world.gen.ts'
K = 0.36   # sit(1024px) → 약 370px
PAD = 6

# ---------- 1) 고양이 자세 + 츄르 핥기 ----------
meta = json.loads((SRC / 'assets.json').read_text(encoding='utf8'))
world = json.loads((SC / 'assets-world.json').read_text(encoding='utf8'))
OUT.mkdir(parents=True, exist_ok=True)
PNG_OUT.mkdir(parents=True, exist_ok=True)
items = [(name, SRC / p['file'], p['foot'], p['scale'], p['anchor']) for name, p in meta['poses'].items()]
for i in range(8):
    a = world['assets'][f'churu/lick-{i}']
    # 8칸이 모두 같은 자리에 서 있도록 0번 칸의 발 기준점을 같이 쓴다 (칸마다 1px 씩 흔들리지 않게)
    items.append((f'lick-{i}', SC / a['file'], world['assets']['churu/lick-0']['foot'], a['scale'], 'feet'))
# 걷기 8칸 (SpriteCook 애니메이션): 츄르 핥기처럼 a0 의 발 기준점을 8칸 모두에 (칸마다 흔들리지 않게)
wa = meta['walk_anim']
for i, fr in enumerate(wa['frames']):
    items.append((f'walk-a{i}', SRC / fr['file'], wa['foot'], wa['scale'], 'feet'))
rows = []
for name, path, foot, scale, anchor in items:
    im = Image.open(path).convert('RGBA')
    k = K * scale
    w, h = round(im.width * k), round(im.height * k)
    small = im.resize((w, h), Image.LANCZOS)
    canvas = Image.new('RGBA', (w + PAD * 2, h + PAD * 2), (0, 0, 0, 0))
    canvas.paste(small, (PAD, PAD))
    canvas.save(PNG_OUT / f'{name}.png', optimize=True)
    # 사이트용은 무손실 WebP (PNG 보다 약 32% 작다; exact = 투명 픽셀의 색도 그대로 — 털 색 바꾸기 결과가 같다)
    canvas.save(OUT / f'{name}.webp', 'WEBP', lossless=True, exact=True, quality=100, method=6)
    fx, fy = foot
    rows.append(f"  '{name}': {{ w: {w + PAD * 2}, h: {h + PAD * 2}, fx: {round(fx * k) + PAD}, fy: {round(fy * k) + PAD}, anchor: '{anchor}' }},")
    print(name, canvas.size)

GEN.write_text(
    '// art/build.py 가 만든다 — 고치지 말 것. 자세 그림(public/art/cat/<자세>.webp)의 크기와 발 바닥 기준점 (px)\n'
    'export const POSE_ART = {\n' + '\n'.join(rows) + '\n} as const;\n', encoding='utf8')
print('->', GEN)

# ---------- 2) 방 · 베란다 · 물건 · 식물 · 가구 ----------
WOUT.mkdir(parents=True, exist_ok=True)
for old in WOUT.glob('*'):
    # 계절 창밖 풍경(view-day-* · view-night-*: snow · spring · summer · autumn)은 SpriteCook 에서 바로 만든 사본이라
    # 여기서 다시 만들지 않는다 (지우지 않는다. 봄 · 여름 · 가을은 art/spritecook/season/build.py)
    if not (old.name.startswith('view-day-') or old.name.startswith('view-night-')):
        old.unlink()
sizes = {}


def save(img: Image.Image, name: str, q: int = 88):
    img.save(WOUT / f'{name}.webp', 'WEBP', quality=q, method=6)
    sizes[name] = img.size


def fit(img: Image.Image, max_w: int, max_h: int = 10_000) -> Image.Image:
    k = min(1, max_w / img.width, max_h / img.height)
    return img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS) if k < 1 else img


lay = world['room_layout']
cut = Image.open(SC / 'room' / 'room-window-cut.png').convert('RGBA')
wf = lay['wall_floor_y']
save(cut.crop((2, 0, 380, wf)).convert('RGB'), 'wall', 86)          # 벽 + 걸레받이 (가로로 되풀이)
save(cut.crop((0, wf, cut.width, cut.height)).convert('RGB').resize((640, 573), Image.LANCZOS), 'floor', 84)
fx0, fy0, fx1, fy1 = lay['window_frame_bbox']
gx0, gy0, gx1, gy1 = lay['window_glass_bbox']
win = cut.crop((fx0, fy0, fx1 + 1, fy1 + 1))
save(win, 'window', 90)
glass = [(gx0 - fx0) / win.width, (gy0 - fy0) / win.height, (gx1 - gx0 + 1) / win.width, (gy1 - gy0 + 1) / win.height]
for t in ['morning', 'day', 'sunset', 'night']:
    save(fit(Image.open(SC / 'room' / f'view-{t}.png').convert('RGB'), 300), f'view-{t}', 84)
save(Image.open(SC / 'veranda' / 'veranda.png').convert('RGB'), 'veranda', 84)

# 다락방 (두 번째 방, 친밀도 7단계): room/room-attic.png (768×1376, 바닥선 688) → 벽 · 바닥 두 조각.
# 벽은 박공(가운데 창 · 오른쪽 지붕창)이 한 장이라 되풀이할 수 없다 — 양옆에 나무 판자 벽을 304px 씩 덧대 1376×688 로 만들고
# (방 화면은 벽 높이에 맞춰 가운데를 보여 준다), 두 창의 하늘색 유리는 투명하게 오려 뒤에 창밖 풍경(view-*)이 보이게 한다.
al = world['attic_layout']
att = np.array(Image.open(SC / 'room' / 'room-attic.png').convert('RGBA')).astype(np.float32)
for x0, y0, x1, y1 in al['glass_bbox']:
    box = att[y0 - 3:y1 + 4, x0 - 3:x1 + 4]
    # 하늘색일수록 투명하게 (b − r 가 클수록 유리, 테두리 섞인 픽셀은 반투명)
    k = np.clip((box[..., 2] - box[..., 0] - 20) / 140, 0, 1)
    box[..., 3] = np.minimum(box[..., 3], 255 * (1 - k))
aw = att[:wf]
E = al['side_ext']
p0, p1 = al['plank_strip_x']
strip = aw[:, p0:p1]
band = strip[al['plank_rows'][0]:al['plank_rows'][1]]
TW = 768 + E * 2
side = np.zeros((wf, TW, 4), np.float32)
bb = al['baseboard_y'][0]
for y in range(bb):
    for x in range(TW):
        side[y, x] = band[y % band.shape[0], x % strip.shape[1]]
for y in range(bb, wf):
    for x in range(TW):
        side[y, x] = strip[y, x % strip.shape[1]]
# 위쪽은 지붕 밑이라 조금 어둡게
shade = np.clip(1 - (1 - np.arange(bb) / al['shade_rows']) * 0.16, 0.84, 1)[:, None, None]
side[:bb, :, :3] *= np.where(np.arange(bb)[:, None, None] < al['shade_rows'], shade, 1)
full = side.copy()
# 그림 가장자리를 판자 벽에 스며들게 (왼쪽 · 오른쪽 ramp px)
ramp = np.ones(768, np.float32)
rl, rr = al['blend_px']
ramp[:rl] = np.linspace(0, 1, rl)
ramp[768 - rr:] = np.linspace(1, 0, rr)
mid = full[:, E:E + 768]
a = ramp[None, :, None]
glass_alpha = aw[..., 3:4] / 255
rgb = aw[..., :3] * a + mid[..., :3] * (1 - a)
alpha = (glass_alpha * a + (1 - a)) * 255
full[:, E:E + 768, :3] = rgb
full[:, E:E + 768, 3:4] = alpha
save(Image.fromarray(np.clip(full, 0, 255).astype(np.uint8), 'RGBA'), 'attic-wall', 88)
att_rgb = Image.open(SC / 'room' / 'room-attic.png').convert('RGB')
save(att_rgb.crop((0, wf, att_rgb.width, att_rgb.height)).resize((640, 573), Image.LANCZOS), 'attic-floor', 84)
attic_glass = [[(x0 - 3 + E) / full.shape[1], (y0 - 3) / wf, (x1 - x0 + 7) / full.shape[1], (y1 - y0 + 7) / wf] for x0, y0, x1, y1 in al['glass_bbox']]

# 물건 · 식물 · 가구: 게임에서 쓰는 가장 큰 크기의 2배쯤으로
# icons: 아래 띠 · 정보 창 단추 그림 (24 ~ 30px 로 쓴다 — 기기 배율 3배까지)
LIMIT = {'objects': 200, 'plants': 160, 'furniture': 260, 'icons': 96}
for key, a in world['assets'].items():
    folder, name = key.split('/')
    if folder not in LIMIT:
        continue
    im = Image.open(SC / a['file']).convert('RGBA')
    lim = {'zodiac-shelf': 460, 'star-lights': 400, 'blanket-cover': 320}.get(name, LIMIT[folder])
    # 식물은 모두 같은 캔버스라 같은 배율로 (화분이 단계마다 움직이지 않게)
    save(fit(im, lim) if folder != 'plants' else im.resize((160, 248), Image.LANCZOS), f'{folder}-{name}', 90)

vl = world['veranda_layout']
attic_glass_ts = ', '.join('[' + ', '.join(f'{v:.4f}' for v in g) + ']' for g in attic_glass)
WGEN.write_text(
    '// art/build.py 가 만든다 — 고치지 말 것. 방 · 베란다 그림(public/art/world/<이름>.webp)의 크기와 자리\n'
    'export const WORLD_ART = {\n' + '\n'.join(f"  '{k}': [{w}, {h}]," for k, (w, h) in sorted(sizes.items())) + '\n} as const;\n'
    'export type WorldArt = keyof typeof WORLD_ART;\n'
    f'/** 창 그림 안의 유리 자리 (창 그림에 대한 비율: 왼쪽 · 위 · 너비 · 높이) */\nexport const WINDOW_GLASS = [{", ".join(f"{v:.4f}" for v in glass)}] as const;\n'
    f'/** 다락방 벽 그림(attic-wall) 안의 유리 자리 (가운데 창 · 오른쪽 지붕창 — 벽 그림에 대한 비율: 왼쪽 · 위 · 너비 · 높이) */\n'
    f'export const ATTIC_GLASS = [{attic_glass_ts}] as const;\n'
    f'/** 베란다 그림(가로 {vl["size"][0]} · 세로 {vl["size"][1]})의 선반 윗단 · 아랫단 화분 바닥 · 타일 바닥 시작 (그림 세로에 대한 비율) */\n'
    f'export const VERANDA = {{ w: {vl["size"][0]}, h: {vl["size"][1]}, top: {vl["shelf_top_pot_y"] / vl["size"][1]:.4f}, bottom: {vl["shelf_bottom_pot_y"] / vl["size"][1]:.4f}, floor: {vl["floor_y"] / vl["size"][1]:.4f} }} as const;\n',
    encoding='utf8')
print('->', WGEN, len(sizes), 'world images')
