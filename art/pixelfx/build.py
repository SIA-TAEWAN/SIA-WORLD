"""pixelfx 효과 묶음 만들기 → shared/images/pixelfx/<이름>.webp + shared/pixelfx-pack.js

  python art/pixelfx/build.py <pixelfx 체크아웃 폴더> [이름,이름…]     (git clone https://github.com/patch-gg/pixelfx, 저장소 바깥)

이름을 주면 그 효과만 굽고 나머지는 pixelfx-pack.js 의 지금 값을 그대로 둔다 — 효과를 더할 때는 이렇게 한다
(전부 다시 구우면 몇몇 그림이 기기마다 조금 다르게 나와 shared/pixelfx.js FX_CENTER 를 다시 재야 한다).

pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx) 의 효과를 tools/render.mjs --sheet 로
스프라이트 시트로 구운 뒤 게임에서 쓰기 좋게 바꾼다:
- 초당 FPS 장으로 줄이고, 긴 효과는 가장 꽉 찬 순간 앞뒤로 CAP 초만 남긴다 (잘린 끝은 재생할 때 흐려진다: fade)
- 한 장 = 프레임 n 개 + 빛 프레임 n 개 (같은 칸 순서). 앞 n 칸은 불투명 픽셀(보통 그리기),
  뒤 n 칸은 반투명 빛(더하기 'lighter' / Phaser ADD) — 밝은 배경에서도 빛이 탁해지지 않는다.
재생은 shared/pixelfx.js (캔버스 · Phaser 공용).
"""
import json, os, re, subprocess, sys
from PIL import Image

FPS = 15
# 이름: (pixelfx id, 최대 길이 초)
FX = {
    'slash':    ('melee/sword-slash', 0.75),
    'cleave':   ('melee/heavy-cleave', 1.0),
    'claw':     ('melee/claw-swipe', 0.9),
    'thrust':   ('melee/thrust', 0.75),
    'spin':     ('melee/spin-slash', 0.8),
    'hit':      ('impacts/hit-spark', 0.5),
    'crit':     ('impacts/crit-hit', 0.9),
    'blunt':    ('impacts/blunt-hit', 0.9),
    'boom':     ('explosions/small-explosion', 1.4),
    'plasma':   ('explosions/plasma-explosion', 1.4),
    'fireball': ('fire/fireball', 1.2),
    'bolt':     ('lightning/lightning-strike', 1.0),
    'zap':      ('lightning/zap-hit', 0.9),
    'frost':    ('ice/snowflake-burst', 1.2),
    'shatter':  ('ice/ice-shatter', 1.2),
    'poof':     ('spawn/poof', 1.0),
    'collect':  ('pickups/collect-burst', 1.35),
    'heal':     ('holy/heal', 1.2),
    'smite':    ('holy/smite', 1.2),
    'splash':   ('water/splash', 1.2),
    'confetti': ('ui/confetti', 2.0),
    # 시아던전 마법 (2026-12-09)
    'mana':     ('arcane/mana-burst', 1.0),
    'bigboom':  ('explosions/big-explosion', 1.4),
    'nova':     ('ice/frost-nova', 1.4),
    'wind':     ('nature/leaf-storm', 1.2),
    'healaoe':  ('holy/heal-aoe', 1.6),
    'grasp':    ('shadow/grasping-hands', 1.8),
    'blessing': ('holy/blessing', 1.5),
    'pillar':   ('holy/holy-pillar', 1.8),
}

def main(src, only=None):
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    out = os.path.join(root, 'shared', 'images', 'pixelfx')
    os.makedirs(out, exist_ok=True)
    pack_js = os.path.join(root, 'shared', 'pixelfx-pack.js')
    pack = {'fx': {}}
    if only and only - set(FX): sys.exit(f'FX 에 없는 이름: {sorted(only - set(FX))}')
    if only:
        for m in re.finditer(r'^  (\w+): (\{.*\}),$', open(pack_js, encoding='utf-8').read(), re.M):
            pack['fx'][m.group(1)] = json.loads(m.group(2))
    for name, (fid, cap) in FX.items():
        if only and name not in only: continue
        subprocess.run(['node', 'tools/render.mjs', fid, '--sheet'], cwd=src, check=True, stdout=subprocess.DEVNULL)
        base = fid.split('/')[-1]
        meta = json.load(open(os.path.join(src, 'records', fid, base + '.json')))['meta']['pixelfx']
        sheet = Image.open(os.path.join(src, 'records', fid, base + '.png')).convert('RGBA')
        w, h = meta['frameSize']; cols = meta['columns']; n = meta['frames']; sfps = meta['fps']
        frames = [sheet.crop(((i % cols) * w, (i // cols) * h, (i % cols) * w + w, (i // cols) * h + h)) for i in range(n)]
        dur = n / sfps
        loop = bool(meta['loop'])
        start, end = 0.0, dur
        if not loop and dur > cap:
            full = [sum(1 for a in f.getchannel('A').tobytes() if a >= 250) for f in frames]
            peak = max(range(n), key=lambda i: full[i]) / sfps
            start = max(0.0, min(dur - cap, peak - cap * 0.25)); end = start + cap
        elif loop:
            end = min(dur, cap)
        picks = []
        t = start
        while t < end - 1e-6:
            picks.append(frames[min(n - 1, int(round(t * sfps)))]); t += 1 / FPS
        # 쓰지 않는 바깥 여백을 잘라낸다 (모든 칸 공통 상자)
        box = None
        for f in picks:
            bb = f.getbbox()
            if bb: box = bb if box is None else (min(box[0], bb[0]), min(box[1], bb[1]), max(box[2], bb[2]), max(box[3], bb[3]))
        box = box or (0, 0, w, h)
        cw, ch = box[2] - box[0], box[3] - box[1]
        k = len(picks); c = min(k, 8); rows = (k + c - 1) // c
        img = Image.new('RGBA', (cw * c, ch * rows * 2), (0, 0, 0, 0))
        for i, f in enumerate(picks):
            f = f.crop(box)
            solid = Image.new('RGBA', f.size, (0, 0, 0, 0)); glow = Image.new('RGBA', f.size, (0, 0, 0, 0))
            sp, gp = solid.load(), glow.load(); fp = f.load()
            for y in range(f.height):
                for x in range(f.width):
                    r, g, b, a = fp[x, y]
                    if a >= 250: sp[x, y] = (r, g, b, 255)
                    elif a > 0: gp[x, y] = (r, g, b, a)
            x0, y0 = (i % c) * cw, (i // c) * ch
            img.paste(solid, (x0, y0)); img.paste(glow, (x0, y0 + rows * ch))
        img.save(os.path.join(out, name + '.webp'), 'WEBP', lossless=True, method=6)
        pack['fx'][name] = {
            'src': fid, 'w': cw, 'h': ch, 'cols': c, 'rows': rows, 'frames': k, 'fps': FPS, 'loop': loop,
            'pivot': [meta['pivot'][0] - box[0], meta['pivot'][1] - box[1]],
            'fade': (not loop) and end < dur - 1e-6,
        }
        print(f'{name:10s} {fid:28s} {k:2d}장 {cw}x{ch}  {os.path.getsize(os.path.join(out, name + ".webp")) // 1024} KB')
    with open(pack_js, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write('// art/pixelfx/build.py 가 만든다 — 손으로 고치지 않는다. pixelfx (MIT) https://github.com/patch-gg/pixelfx\n')
        fh.write('/** @type {Record<string, {src: string, w: number, h: number, cols: number, rows: number, frames: number, fps: number, loop: boolean, pivot: number[], fade: boolean}>} */\n')
        fh.write('export const PIXELFX = {\n')
        for k, v in pack['fx'].items():
            fh.write(f"  {k}: {json.dumps(v, separators=(', ', ': '))},\n")
        fh.write('};\n')
    with open(os.path.join(out, 'LICENSE.txt'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(open(os.path.join(src, 'LICENSE'), encoding='utf-8').read())

if __name__ == '__main__':
    main(sys.argv[1], set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None)
