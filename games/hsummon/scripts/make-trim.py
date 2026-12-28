"""카드 · 목록용 대표 그림 만들기: 빌려 쓰는 그림 가운데 한쪽에 빈 여백이 있는 것을, 여백만 잘라 내 따로 둔다 (새로 그리지 않는다 · 원본은 그대로).
  py -3 scripts/make-trim.py            다시 만든다
  py -3 scripts/make-trim.py --check    쓰지 않고, 이 게임이 쓰는 그림마다 여백을 잰다 (대표 그림이 없는 치우친 그림이 있으면 1 로 끝난다)
  games/idle/public/art/mobs/<몬스터>.webp  → public/art/units/m_<몬스터>_face.webp           (몬스터 1단계 — 옆 여백이 너비의 3% 를 넘는 것만)
  games/idle/public/art/knights/<기사>.webp → games/hduel/public/art/units/k_<원소>_face.webp (원작 기사 넷 — 듀얼의 faceOf 가 먼저 찾는 이름)
여백이 있으면 카드 · 상세 · 전투에서 캐릭터가 한쪽으로 치우치고 작아 보인다 (그림 칸의 가운데에 그림 파일의 가운데가 온다).
보스 넷 (b_fallen · b_treant · b_serpent · b_dragon) 의 대표 그림은 같은 방법으로 만들어 games/hduel/public/art/units 에 있다."""
import sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
GAMES = HERE.parent
MOBS, KNIGHTS = GAMES / 'idle' / 'public' / 'art' / 'mobs', GAMES / 'idle' / 'public' / 'art' / 'knights'
OWN, DUEL = HERE / 'public' / 'art' / 'units', GAMES / 'hduel' / 'public' / 'art' / 'units'
KNIGHT = {'fire': 'k_fire', 'water_f': 'k_water', 'wind': 'k_wind', 'earth': 'k_earth'}
BOSS = {'king_slime': 'b_slime', 'old_treant': 'b_treant', 'lake_serpent': 'b_serpent', 'sphinx': 'b_sphinx', 'frost_dragon': 'b_dragon', 'fallen_knight': 'b_fallen'}
LIMIT = 0.03


def box(im: Image.Image) -> tuple[int, int, int, int]:
    return im.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox()  # 흐린 티끌은 빼고 잰다


def side(p: Path) -> float:
    """옆 여백 가운데 큰 쪽 (너비에 대한 비율)"""
    im = Image.open(p).convert('RGBA')
    l, _, r, _ = box(im)
    return max(l, im.width - r) / im.width


def trim(src: Path, dst: Path) -> None:
    im = Image.open(src).convert('RGBA')
    im = im.crop(box(im))
    if im.height != 256: im = im.resize((max(1, round(im.width * 256 / im.height)), 256), Image.LANCZOS)
    im.save(dst, quality=92, method=6)
    print(f'{src.name} → {dst.relative_to(GAMES).as_posix()} {im.width}x{im.height}')


# 이 게임이 카드에 쓰는 빌린 그림과, 그 대표 그림이 놓일 자리
jobs = [(MOBS / f'{k}.webp', DUEL / f'{u}_face.webp') for k, u in BOSS.items()]
jobs += [(KNIGHTS / f'{k}.webp', DUEL / f'{u}_face.webp') for k, u in KNIGHT.items()]
jobs += [(p, OWN / f'm_{p.stem}_face.webp') for p in sorted(MOBS.glob('*.webp')) if p.stem not in BOSS and not p.stem.endswith(('_hit', '_hurt', '_wind')) and not (OWN / f'm_{p.stem}_1.webp').exists()]

if '--check' in sys.argv:
    bad = 0
    for src, dst in jobs:
        s = side(src)
        if s > LIMIT and not dst.exists(): bad += 1
        if s > LIMIT: print(f'{src.relative_to(GAMES).as_posix()}  옆 여백 {s:.0%}  {"→ " + dst.name if dst.exists() else "대표 그림 없음"}')
    for p in sorted([*OWN.glob('*.webp'), *DUEL.glob('*.webp')]):
        if side(p) > 0.13: print(f'{p.relative_to(GAMES).as_posix()}  옆 여백 {side(p):.0%} (좌우 같은 여백 — 가운데에 놓인다)')
    print('대표 그림이 없는 치우친 그림:', bad)
    sys.exit(1 if bad else 0)

for src, dst in jobs:
    # 보스의 대표 그림은 이미 있는 것을 그대로 둔다 (듀얼의 그림 폴더)
    if side(src) > LIMIT and not (src.stem in BOSS and dst.exists()): trim(src, dst)
