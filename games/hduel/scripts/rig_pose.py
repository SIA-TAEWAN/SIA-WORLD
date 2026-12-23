"""뼈대 확인용 그림: 자른 부위(rig.json)를 몇 가지 자세로 다시 맞춰 한 장에 그린다.
  python scripts/rig_pose.py <art/rigs/out/키> <나올.png> [단계 2|3]"""
import json, math, sys
from pathlib import Path
from PIL import Image

POSES = {
    'idle': {},
    'walk1': {'leg_f': -0.7, 'shin_f': 0.5, 'leg_b': 0.3, 'shin_b': 0.6, 'arm_f': 0.5, 'arm_b': -0.5},
    'walk2': {'leg_f': 0.3, 'shin_f': 0.7, 'leg_b': -0.7, 'shin_b': 0.4, 'arm_f': -0.5, 'arm_b': 0.5},
    'attack': {'arm_f': -2.2, 'head': -0.12, 'torso': 0.15, 'leg_f': -0.4, 'shin_f': 0.4},
    'nod': {'head': 0.35, 'arm_f': -0.9, 'arm_b': 0.9, 'cape': 0.25},
}

def render(d, rig, pose, stage):
    W, H, fx, fy = 420, 400, 210, 360
    parts = {p['name']: p for p in rig['parts']}
    world = {}
    def tf(n):
        if n in world: return world[n]
        p = parts[n]; r = pose.get(n, 0.0)
        if p['parent'] == 'root' or p['parent'] not in parts:
            world[n] = (p['pivot'][0], p['pivot'][1], r)
        else:
            px, py, pr = tf(p['parent']); q = parts[p['parent']]
            dx, dy = p['pivot'][0] - q['pivot'][0], p['pivot'][1] - q['pivot'][1]
            world[n] = (px + dx * math.cos(pr) - dy * math.sin(pr), py + dx * math.sin(pr) + dy * math.cos(pr), pr + r)
        return world[n]
    rows = [(p['z'], 'p', p) for p in rig['parts']] + [(e.get('z', 0), 'e', e) for e in (rig.get('extras') or {}).get(str(stage), [])]
    out = Image.new('RGBA', (W, H), (70, 80, 110, 255))
    for _, kind, it in sorted(rows, key=lambda r: r[0]):
        layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        if kind == 'p':
            x, y, r = tf(it['name']); im = Image.open(d / it['texture']).convert('RGBA')
            cx, cy = fx + x, fy + y
            layer.paste(im, (round(cx + it['offset'][0]), round(cy + it['offset'][1])))
        else:
            bx, by, br = tf(it['bone']); im = Image.open(d / it['texture']).convert('RGBA')
            sc = it.get('scale', 1)
            if sc != 1: im = im.resize((max(1, round(im.width * sc)), max(1, round(im.height * sc))), Image.LANCZOS)
            g = it.get('grip', [im.width / 2 / sc, im.height / 2 / sc])
            cx = fx + bx + it['pos'][0] * math.cos(br) - it['pos'][1] * math.sin(br)
            cy = fy + by + it['pos'][0] * math.sin(br) + it['pos'][1] * math.cos(br)
            layer.paste(im, (round(cx - g[0] * sc), round(cy - g[1] * sc)))
            r = br + it.get('rot', 0)
        layer = layer.rotate(-math.degrees(r), center=(cx, cy), resample=Image.BICUBIC)
        out.alpha_composite(layer)
    return out

d = Path(sys.argv[1]); rig = json.load(open(d / 'rig.json', encoding='utf-8'))
stage = int(sys.argv[3]) if len(sys.argv) > 3 else (3 if d.name.endswith('_3') else 2)
ims = [render(d, rig, p, stage) for p in POSES.values()]
sheet = Image.new('RGB', (420 * len(ims), 400))
for i, im in enumerate(ims): sheet.paste(im.convert('RGB'), (420 * i, 0))
sheet.save(sys.argv[2])
