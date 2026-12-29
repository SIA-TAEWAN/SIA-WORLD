"""새 원소 이펙트 · 기술 연출 · 전장 배경 · 안내 캐릭터 그림을 게임 크기로 줄여 넣는다.

Scenario 에서 받은 1024px PNG 원본 폴더(저장소 밖)를 받아 public/art 아래에 WebP 로 쓴다.
원본 이름은 ASSETS.md 의 "돈 들여 만든 것" 표를 따른다.

  python -I scripts/make-fx.py <원본 폴더>
"""
import os
import sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'art')
ELEMS = ['lightning', 'nature', 'poison', 'gravity', 'light', 'dark']
KINDS = ['bolt', 'pillar', 'ring', 'burst']
# 원본 이름 → 파일 이름 (기술 연출). _4 = 각성 기술. 처음 만든 16장 가운데 아홉은 그림이 각성 기술의 이름과 맞아 _4 로 옮겼다
SKILL = {
    'sk_lightning': 'k_lightning', 'sk_nature': 'k_nature_4', 'sk_poison': 'k_poison_4',
    'sk_gravity': 'k_gravity_4', 'sk_light': 'k_light_4', 'sk_dark': 'k_dark_4',
    'b_slime': 'b_slime', 'b_roots': 'b_treant', 'b_venom': 'b_serpent_4', 'b_sun': 'b_sphinx',
    'b_blizzard': 'b_dragon_4', 'b_ruin': 'b_fallen', 'b_tower': 'b_tower', 'b_crystal': 'b_giant_4',
    'b_sanct': 'b_guardian_4', 'b_sky': 'b_sky',
    # 각성 기술로 새로 그린 일곱 (2026-12-29)
    'k_lightning_4': 'k_lightning_4', 'b_slime_4': 'b_slime_4', 'b_treant_4': 'b_treant_4', 'b_sphinx_4': 'b_sphinx_4',
    'b_fallen_4': 'b_fallen_4', 'b_tower_4': 'b_tower_4', 'b_sky_4': 'b_sky_4',
}
FIELDS = {'f_arena': 'arena', 'f_dusk': 'dusk', 'f_tower_2': 'tower_2', 'f_tower_3': 'tower_3'}
GUIDE = {'guide2': 'point', 'guide_cheer': 'cheer'}


def cut(src, dst, size, floor=10):
    """투명한 가장자리를 잘라 내고 긴 쪽을 size 로 줄인다. 아주 옅은 번짐(floor 이하)은 지운다."""
    im = Image.open(src).convert('RGBA')
    a = im.getchannel('A').point(lambda v: 0 if v <= floor else v)
    im.putalpha(a)
    box = a.getbbox()
    if box:
        im = im.crop(box)
    k = size / max(im.size)
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, 'WEBP', quality=88, method=6)
    return im.size, os.path.getsize(dst)


def main(src):
    total = 0
    for e in ELEMS:
        for k in KINDS:
            s, n = cut(os.path.join(src, f'{e}_{k}.png'), os.path.join(OUT, 'fx', f'{e}_{k}.webp'), 256)
            total += n
            print(f'fx/{e}_{k}', s, n)
    for name, unit in SKILL.items():
        s, n = cut(os.path.join(src, name + '.png'), os.path.join(OUT, 'skill', unit + '.webp'), 256)
        total += n
        print(f'skill/{unit}', s, n)
    for name, out in GUIDE.items():
        s, n = cut(os.path.join(src, name + '.png'), os.path.join(OUT, 'guide', out + '.webp'), 224, floor=40)
        total += n
        print(f'guide/{out}', s, n)
    for name, out in FIELDS.items():
        im = Image.open(os.path.join(src, name + '.png')).convert('RGB')
        dst = os.path.join(OUT, 'fields', out + '.webp')
        im.save(dst, 'WEBP', quality=80, method=6)
        total += os.path.getsize(dst)
        print(f'fields/{out}', im.size, os.path.getsize(dst))
    print('total bytes', total)


if __name__ == '__main__':
    main(sys.argv[1])
