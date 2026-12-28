"""엘리멘탈 소환사 그림 넣기: Scenario 에서 받은 1024px PNG 를 게임에 쓰는 WebP 로 바꾼다.
  py -3 scripts/make-art.py <원본 PNG 폴더>
원본 이름: m_<몬스터>_<단계>.png → public/art/units (높이 256px, 투명 여백을 잘라 발이 바닥에 닿게 — games/idle 의 몬스터 그림과 같은 꼴),
ic_<이름>.png → public/art/ui/<이름>.webp (128px 정사각), key.png → public/art/ui/key.webp (가로 720px),
gbanner.png · tbanner.png (장비 뽑기 · 끝없는 탑 배너, 3:2) → public/art/ui/gbanner.webp (가로 720px), hd_<이름>.png (상점 · 더보기 머리 그림, 3:1) → public/art/ui/hd_<이름>.webp (가로 960px),
towerbg.png (탑 · 천공의 성 전투 배경, 1:1) → public/art/ui/towerbg.webp (가로 1024px),
b_<보스>_<단계>.png (새 지역 보스 1 · 2 · 4단계) → public/art/units (몬스터와 같은 꼴), bg_<지역>.png (지역 8 … 10 의 전투 배경, 1:1) → public/art/ui/bg_<지역>.webp (가로 1024px).
gate_<이름>.png (소환 문: closed · silver · blue · gold — 넷이 겹치게 자르지 않고 그대로) → public/art/ui/gate_<이름>.webp (448px 정사각),
em_<이름>.png (승리 · 레벨 업 · 새 지역 문양) → public/art/ui/em_<이름>.webp (256px 정사각), hand.png (튜토리얼 손가락) → public/art/ui/hand.webp (높이 160px),
guide_<기사>_<표정>.png (안내 인물의 얼굴: talk · wow · cheer) → public/art/ui/guide_<기사>_<표정>.webp (144px 정사각).
원본은 저장소에 두지 않는다 (ASSETS.md 의 asset id 로 다시 받는다)."""
import sys
from pathlib import Path
from PIL import Image

src = Path(sys.argv[1])
root = Path(__file__).resolve().parent.parent / 'public' / 'art'
units, ui = root / 'units', root / 'ui'
units.mkdir(parents=True, exist_ok=True)
ui.mkdir(parents=True, exist_ok=True)


def trim(p: Path) -> Image.Image:
    im = Image.open(p).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox()  # 흐린 티끌은 빼고 잰다
    return im.crop(box)


n = 0
for p in sorted(src.glob('*.png')):
    if p.stem.startswith('m_') or p.stem.startswith('b_'):
        im = trim(p)
        w = max(1, round(im.width * 256 / im.height))
        im.resize((w, 256), Image.LANCZOS).save(units / f'{p.stem}.webp', quality=90, method=6)
    elif p.stem.startswith('ic_'):
        im = trim(p)
        side = max(im.size)
        sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
        sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
        sq.resize((128, 128), Image.LANCZOS).save(ui / f'{p.stem[3:]}.webp', quality=92, method=6)
    elif p.stem == 'key':
        im = Image.open(p).convert('RGB')
        im.resize((720, round(im.height * 720 / im.width)), Image.LANCZOS).save(ui / 'key.webp', quality=82, method=6)
    elif p.stem in ('gbanner', 'tbanner', 'towerbg') or p.stem.startswith('hd_') or p.stem.startswith('bg_'):
        im = Image.open(p).convert('RGB')
        w = 1024 if p.stem == 'towerbg' or p.stem.startswith('bg_') else 960 if p.stem.startswith('hd_') else 720
        im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(ui / f'{p.stem}.webp', quality=82, method=6)
    elif p.stem.startswith('gate_'):
        Image.open(p).convert('RGBA').resize((448, 448), Image.LANCZOS).save(ui / f'{p.stem}.webp', quality=86, method=6)
    elif p.stem.startswith('em_') or p.stem.startswith('guide_'):
        im = trim(p)
        side, px = max(im.size), 256 if p.stem.startswith('em_') else 144
        sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
        sq.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
        sq.resize((px, px), Image.LANCZOS).save(ui / f'{p.stem}.webp', quality=90, method=6)
    elif p.stem == 'hand':
        im = trim(p)
        im.resize((max(1, round(im.width * 160 / im.height)), 160), Image.LANCZOS).save(ui / 'hand.webp', quality=90, method=6)
    else:
        continue
    n += 1
print(n, 'files')
