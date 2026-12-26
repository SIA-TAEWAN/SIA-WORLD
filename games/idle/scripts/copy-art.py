#!/usr/bin/env python3
"""원작(elemental-knights 저장소)의 그림 · 글꼴 · 소리를 키우기용으로 옮긴다. 원작 폴더는 읽기만 한다.

    python games/idle/scripts/copy-art.py <elemental-knights 폴더> [--ffmpeg <ffmpeg 실행 파일>] [--card]
    python games/idle/scripts/copy-art.py <elemental-knights 폴더> --fields      지역 배경만 다시 만든다

필요: Pillow, fonttools + brotli (글꼴을 woff2 로 줄일 때). ffmpeg 을 주면 효과음 · 배경음도 mp3 로 만든다.
만드는 것 (모두 다시 만들 수 있다):
  games/idle/public/art/rigs/<리그>.webp      기사 부위 그림을 한 장으로 모은 것 (자리 · 관절은 src/data/rigs.gen.json)
  games/idle/public/art/{mobs,fields,ui,icons,items,skills,fx,pets}/
  games/idle/public/fonts/Pretendard-*.woff2 + OFL.txt   (한글 2,350자 + 영문 · 숫자 · 기호)
  games/idle/public/sfx/*.mp3 · shared/audio/bgm/idle/{main,boss}.mp3
  --card: shared/images/card-idle.png (로비 카드: 원작 배경 · 기사 그림을 모아 만든 것. 뒤에 scripts/make-webp.py 를 돌린다)
"""
import json
import os
import shutil
import subprocess
import sys
from multiprocessing import Pool

from PIL import Image, ImageDraw, ImageFont

import seamless

HERE = os.path.dirname(os.path.abspath(__file__))
IDLE = os.path.normpath(os.path.join(HERE, '..'))
ROOT = os.path.normpath(os.path.join(IDLE, '..', '..'))
OUT = os.path.join(IDLE, 'public')

ELEMS = ['fire', 'water', 'wind', 'earth']
RIGS = ['apprentice', 'apprentice_f'] + [e + s for e in ELEMS for s in ('', '_f', '_3', '_f_3')]
FACES = ['blink', 'attack', 'hurt', 'happy', 'dead']
MOBS = ['slime', 'rabbit', 'bee', 'mushroom', 'treant', 'boar', 'bat', 'spider', 'droplet', 'scorpion', 'sand_lizard', 'mummy',
        'snow_wolf', 'ice_golem', 'yeti', 'lava_slime', 'fire_lizard', 'imp']
BOSSES = ['king_slime', 'old_treant', 'lake_serpent', 'sphinx', 'frost_dragon', 'fallen_knight']
UI = ['panel', 'plate', 'card', 'button', 'button_pressed', 'button_disabled', 'button_gold', 'button_gold_pressed', 'button_gold_disabled',
      'title', 'bar', 'bar_fill', 'tag', 'slot', 'badge', 'gem', 'minibar', 'minibar_boss', 'minibar_party']
ICONS = ['el_fire', 'el_water', 'el_wind', 'el_earth', 'exp', 'orb', 'happycoin', 'lock', 'settings', 'rank', 'close', 'check', 'new', 'trophy',
         'quest', 'smithy', 'guild', 'skill', 'stat_str', 'stat_vit', 'stat_luk', 'party', 'dungeon', 'goal', 'ghost', 'attendance']
ITEMS = ['coin', 'weapon', 'armor', 'gloves', 'helmet', 'shoes', 'ring', 'box_epic', 'box_legendary', 'scroll', 'potion_small', 'exp_charm']
SKILLS = ['basic', 'flame_slash', 'flame_storm', 'phoenix_descent', 'healing_stream', 'whirlpool', 'great_deluge', 'gale_combo', 'storm_blades',
          'sky_tempest', 'quake', 'guardian_wall', 'gaia_wrath']
FX = ['slash', 'spark', 'smoke', 'star', 'crit', 'ring', 'rune_circle', 'water_heal', 'earth_shield', 'ult_phoenix', 'ult_deluge', 'ult_tempest', 'ult_gaia'] + \
     [e + '_' + k for e in ELEMS for k in ('slash', 'burst', 'ring', 'bolt', 'pillar')]
PETS = ['angel', 'tiger', 'tortoise', 'vermilion', 'azure', 'devil']
# 지역 배경은 옆으로 되풀이해 깔린다 (scene.ts 의 TileSprite). 원작 그림은 양 끝이 맞지 않아 세로 줄이 보이므로 오른쪽 끝을 왼쪽 끝에
# 폭의 이만큼 겹쳐 잇는다 (seamless.py). 0.05~0.2 를 훑어 두 끝이 가장 비슷하게 만나는 값을 눈으로 보고 골랐다
LAP = {'far': [0.12, 0.105, 0.165, 0.18, 0.18, 0.105], 'near': [0.075, 0.18, 0.105, 0.075, 0.06, 0.075], 'ground': [0.06, 0.125, 0.055, 0.185, 0.11, 0.11]}
SFX = ['button', 'coin', 'crit', 'hit', 'hit_heavy', 'hurt', 'job_up', 'kill_pop', 'levelup', 'monster_die', 'skill_fire', 'skill_water',
       'skill_wind', 'skill_earth', 'swing', 'boss_appear', 'enter']


def shrink(img, max_side):
    if not max_side or max(img.size) <= max_side:
        return img
    k = max_side / max(img.size)
    return img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)


def webp(img, path, q=86, max_side=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    shrink(img, max_side).save(path, 'WEBP', quality=q, method=6)


def pack(images, max_w=1024, pad=2):
    """높이 순으로 줄을 채운다. 돌려주는 값: (그림, {이름: [x, y, w, h]})"""
    order = sorted(images.items(), key=lambda kv: (-kv[1].height, kv[0]))
    x = y = row = 0
    frames = {}
    width = 0
    for name, im in order:
        if x + im.width + pad > max_w:
            x = 0
            y += row + pad
            row = 0
        frames[name] = [x, y, im.width, im.height]
        x += im.width + pad
        row = max(row, im.height)
        width = max(width, x)
    sheet = Image.new('RGBA', (width, y + row), (0, 0, 0, 0))
    for name, im in order:
        sheet.paste(im, tuple(frames[name][:2]))
    return sheet, frames


def rigs(game):
    out = {}
    for key in RIGS:
        d = os.path.join(game, 'art', 'rigs', key)
        with open(os.path.join(d, 'rig.json'), encoding='utf-8') as f:
            rig = json.load(f)
        images = {}
        for p in rig['parts']:
            images[p['name']] = Image.open(os.path.join(d, p['texture'])).convert('RGBA')
        head = images['head']
        for face in FACES:
            fp = os.path.join(d, 'head_%s.png' % face)
            if os.path.exists(fp):
                im = Image.open(fp).convert('RGBA')
                if im.size == head.size:
                    images['head_' + face] = im
        extras = {}
        for stage, rows in (rig.get('extras') or {}).items():
            keep = []
            for e in rows:
                tex = e['texture']
                if tex.startswith('res://'):
                    src = os.path.join(game, tex[len('res://'):])
                    name = 'x_' + os.path.splitext(os.path.basename(tex))[0]
                    if not os.path.exists(src):
                        continue
                    images.setdefault(name, Image.open(src).convert('RGBA'))
                else:
                    name = os.path.splitext(tex)[0]
                    if name not in images:
                        continue
                row = {k: v for k, v in e.items() if k != 'texture'}
                row['frame'] = name
                keep.append(row)
            extras[stage] = keep
        sheet, frames = pack(images)
        webp(sheet, os.path.join(OUT, 'art', 'rigs', key + '.webp'), 90)
        out[key] = {
            'size': rig['size'], 'scale': rig.get('scale', 1.0), 'frames': frames, 'extras': extras,
            'parts': [{k: p[k] for k in ('name', 'parent', 'z', 'pivot', 'offset', 'sole', 'toe', 'heel') if k in p} for p in rig['parts']],
        }
    os.makedirs(os.path.join(IDLE, 'src', 'data'), exist_ok=True)
    with open(os.path.join(IDLE, 'src', 'data', 'rigs.gen.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
    print('rigs', len(out))


def pictures(game):
    art = os.path.join(game, 'art')
    sizes = {}
    for m in MOBS:
        for pose in ('', '_hit', '_hurt', '_wind'):
            src = os.path.join(art, 'monsters', m + '.png') if not pose else os.path.join(art, 'monsters', 'poses', m + pose + '.png')
            im = Image.open(src).convert('RGBA')
            sizes[m + pose] = list(im.size)
            webp(im, os.path.join(OUT, 'art', 'mobs', m + pose + '.webp'))
    for b in BOSSES:
        im = Image.open(os.path.join(art, 'monsters', b + '.png')).convert('RGBA')
        sizes[b] = list(im.size)
        webp(im, os.path.join(OUT, 'art', 'mobs', b + '.webp'), 88)
    with open(os.path.join(IDLE, 'src', 'data', 'mobs.gen.json'), 'w', encoding='utf-8') as f:
        json.dump(sizes, f, separators=(',', ':'))
    os.makedirs(os.path.join(OUT, 'art', 'ui'), exist_ok=True)
    for u in UI:  # 아홉 조각 틀은 가장자리가 흐려지지 않게 PNG 그대로
        shutil.copyfile(os.path.join(art, 'ui', u + '.png'), os.path.join(OUT, 'art', 'ui', u + '.png'))
    for folder, names, side in (('ui/icons', ICONS, 96), ('items', ITEMS, 96), ('skills', SKILLS, 96), ('fx', FX, 256)):
        for n in names:
            src = os.path.join(art, folder, n + '.png')
            if not os.path.exists(src):
                print('없음:', src)
                continue
            webp(Image.open(src).convert('RGBA'), os.path.join(OUT, 'art', folder.split('/')[-1], n + '.webp'), 88, side)
    for p in PETS:
        for st in (1, 2, 3):
            webp(Image.open(os.path.join(art, 'pets', '%s_%d.png' % (p, st))).convert('RGBA'), os.path.join(OUT, 'art', 'pets', '%s_%d.webp' % (p, st)), 88, 192)
    # 기사 얼굴 (고르기 · 기사 탭): 옆모습 전신 그림
    for e in ELEMS:
        for g in ('', '_f'):
            webp(Image.open(os.path.join(art, 'knights', e + g + '.png')).convert('RGBA'), os.path.join(OUT, 'art', 'knights', e + g + '.webp'), 88, 320)
    print('pictures ok')


def field(game, n, layer):
    ext, mode, q, side = {'far': ('jpg', 'RGB', 78, 960), 'near': ('png', 'RGBA', 80, 1024), 'ground': ('png', 'RGBA', 82, None)}[layer]
    img = Image.open(os.path.join(game, 'art', 'fields', '%d_%s.%s' % (n, layer, ext))).convert(mode)
    webp(seamless.join(shrink(img, side), LAP[layer][n - 1]), os.path.join(OUT, 'art', 'fields', '%d_%s.webp' % (n, layer)), q)


def fields(game):
    """지역 배경 세 겹 (먼 풍경 · 가까운 풍경 · 땅). 되풀이해 깔아도 이어지게 만든다. 한 장에 3초쯤 걸려 한꺼번에 돌린다"""
    with Pool() as p:
        p.starmap(field, [(game, n, layer) for layer in LAP for n in range(1, 7)])
    print('fields ok')


def fonts(game):
    from fontTools import subset
    os.makedirs(os.path.join(OUT, 'fonts'), exist_ok=True)
    # KS X 1001 한글 2,350자 + 영문 · 숫자 · 흔한 기호
    hangul = ''.join(bytes([a, b]).decode('euc-kr') for a in range(0xB0, 0xC9) for b in range(0xA1, 0xFF))
    text = hangul + ''.join(chr(c) for c in range(0x20, 0x7F)) + '·…→←↑↓×÷±%‘’“”▶◀▲▼★☆♥✓–—•°'
    for w in ('Regular', 'Bold'):
        opt = subset.Options()
        opt.flavor = 'woff2'
        opt.layout_features = ['kern', 'liga', 'tnum']
        font = subset.load_font(os.path.join(game, 'fonts', 'Pretendard-%s.otf' % w), opt)
        s = subset.Subsetter(opt)
        s.populate(text=text)
        s.subset(font)
        subset.save_font(font, os.path.join(OUT, 'fonts', 'Pretendard-%s.woff2' % w), opt)
    shutil.copyfile(os.path.join(game, 'fonts', 'OFL.txt'), os.path.join(OUT, 'fonts', 'OFL.txt'))
    print('fonts ok')


def audio(game, ffmpeg):
    os.makedirs(os.path.join(OUT, 'sfx'), exist_ok=True)
    run = lambda src, dst, rate: subprocess.run([ffmpeg, '-y', '-loglevel', 'error', '-i', src, '-ac', '2' if rate > 64 else '1', '-b:a', '%dk' % rate, dst], check=True)
    for n in SFX:
        run(os.path.join(game, 'audio', 'sfx', n + '.wav'), os.path.join(OUT, 'sfx', n + '.mp3'), 64)
    bgm = os.path.join(ROOT, 'shared', 'audio', 'bgm', 'idle')
    os.makedirs(bgm, exist_ok=True)
    run(os.path.join(game, 'audio', 'music', 'field1.ogg'), os.path.join(bgm, 'main.mp3'), 96)
    run(os.path.join(game, 'audio', 'music', 'boss.ogg'), os.path.join(bgm, 'boss.mp3'), 96)
    print('audio ok')


def card(game):
    """로비 카드 640×400: 초원 배경 위에 네 기사와 슬라임, 아래에 이름"""
    art = os.path.join(game, 'art')
    W, H = 640, 400
    im = Image.open(os.path.join(art, 'fields', '1_far.jpg')).convert('RGBA').resize((712, 400), Image.LANCZOS).crop((36, 0, 676, 400))
    near = Image.open(os.path.join(art, 'fields', '1_near.png')).convert('RGBA').resize((768, 320), Image.LANCZOS)
    im.alpha_composite(near.crop((60, 0, 700, 320)), (0, 30))
    ground = Image.open(os.path.join(art, 'fields', '1_ground.png')).convert('RGBA').resize((640, 150), Image.LANCZOS)
    im.alpha_composite(ground, (0, 322))

    def put(path, height, cx, foot, flip=False):
        p = Image.open(path).convert('RGBA')
        p = p.crop(p.getbbox())
        k = height / p.height
        p = p.resize((round(p.width * k), height), Image.LANCZOS)
        if flip:
            p = p.transpose(Image.FLIP_LEFT_RIGHT)
        im.alpha_composite(p, (round(cx - p.width / 2), foot - height))

    for e, x in (('water_f', 70), ('wind_f', 170), ('earth', 272), ('fire', 376)):
        put(os.path.join(art, 'knights', 'side', e + '.png'), 190, x, 352)
    put(os.path.join(art, 'monsters', 'slime.png'), 110, 500, 352)
    put(os.path.join(art, 'monsters', 'rabbit.png'), 96, 586, 352)
    # 이름 띠
    band = Image.new('RGBA', (W, 86), (0, 0, 0, 0))
    d = ImageDraw.Draw(band)
    for y in range(86):
        d.line([(0, y), (W, y)], fill=(18, 16, 48, min(230, y * 5)))
    im.alpha_composite(band, (0, H - 86))
    d = ImageDraw.Draw(im)
    bold = os.path.join(game, 'fonts', 'Pretendard-Bold.otf')
    f1 = ImageFont.truetype(bold, 40)
    f2 = ImageFont.truetype(bold, 20)
    title = '엘리멘탈 나이츠 키우기'
    tw = d.textlength(title, font=f1)
    for dx, dy in ((-2, 0), (2, 0), (0, -2), (0, 2), (2, 3)):
        d.text(((W - tw) / 2 + dx, H - 66 + dy), title, font=f1, fill=(30, 20, 60))
    d.text(((W - tw) / 2, H - 66), title, font=f1, fill=(255, 214, 102))
    sub = '네 원소 기사단 · 방치형 RPG'
    sw = d.textlength(sub, font=f2)
    d.text(((W - sw) / 2, 16), sub, font=f2, fill=(255, 255, 255), stroke_width=3, stroke_fill=(30, 40, 90))
    im.convert('RGB').save(os.path.join(ROOT, 'shared', 'images', 'card-idle.png'), optimize=True)
    print('card ok')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args or not os.path.isdir(os.path.join(args[0], 'game', 'art')):
        sys.exit('쓰는 법: copy-art.py <elemental-knights 폴더> [--ffmpeg <ffmpeg>] [--card] | --fields')
    game = os.path.join(args[0], 'game')
    if '--fields' in sys.argv:
        fields(game)
        return
    rigs(game)
    pictures(game)
    fields(game)
    try:
        fonts(game)
    except ImportError:
        print('fonttools 가 없어 글꼴은 건너뜀')
    if '--ffmpeg' in sys.argv:
        audio(game, sys.argv[sys.argv.index('--ffmpeg') + 1])
    if '--card' in sys.argv:
        card(game)


if __name__ == '__main__':
    main()
