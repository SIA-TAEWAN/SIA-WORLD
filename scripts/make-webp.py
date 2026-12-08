"""공용 그림(shared/images)의 PNG 옆에 같은 이름의 .webp 를 만든다. 저장소 루트에서:

    python scripts/make-webp.py            # 아래 GLOBS 전부
    python scripts/make-webp.py shared/images/card-tank.png   # 몇 장만

- PNG 는 지우지 않는다: 생성 스크립트 · 아직 main 에 없는 브랜치 · 다른 빌드가 PNG 경로를 쓸 수 있다.
  실행 중에 그림을 받는 코드(shared/games.js cardImage, shared/zodiac.js · characters.js, 각 게임 assets)만 .webp 를 가리킨다.
- 손실 압축 quality 88, 투명 그대로, 크기(px) 그대로. 픽셀을 읽는(getImageData) 그림은 여기에 넣지 않는다.
- webp 가 PNG 보다 크면 만들지 않는다 (있던 webp 는 지운다) → 그 그림은 PNG 를 계속 쓴다.
  지금 GLOBS 의 그림은 모두 webp 가 더 작다. 코드는 webp 가 있다고 보고 주소를 만드니,
  만들지 않은 것이 생기면 그 그림을 쓰는 코드도 .png 로 돌려야 한다 (scripts/check-webp.mjs 가 알려 준다).
- PNG 를 새로 그렸으면 이 스크립트를 다시 돌린다 (그림 생성 스크립트는 부르지 않는다 — 돌린 뒤 손으로).
  만든 webp 의 원본 PNG 해시를 shared/images/webp-sources.json 에 적는다: check-webp.mjs 가 PNG 가 바뀌었는데
  webp 를 다시 만들지 않은 것을 이것으로 찾는다 (얕은 clone 인 CI 에서도 된다).
"""
import glob
import hashlib
import json
import os
import sys

from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

# webp 로 받는 공용 그림. scripts/check-webp.mjs 의 GLOBS 와 같이 고친다.
GLOBS = [
    'shared/images/card-*.png',          # 로비 카드
    'shared/images/zodiac/face/*.png',   # 십이지 + 고양이 얼굴
    'shared/images/zodiac/full/*.png',   # 십이지 + 고양이 전신
    'shared/images/hwatu/*.png',         # 맞고 12달 식물
    'shared/images/cards/back.png',      # 카지노 트럼프 뒷면
]
# 넣지 않은 것: hwatu/cards (화투 49장) — 이미 256색 PNG 라 11장은 webp 가 더 크고, 나머지도 25%만 줄어 PNG 그대로 쓴다.
# zodiac/*.png (탱크 그림) · side/ (옆모습 시트) · app/ (PWA 아이콘, PNG 여야 한다)도 그대로.
QUALITY = 88
SOURCES = os.path.join(ROOT, 'shared/images/webp-sources.json')


def sha(path: str) -> str:
    with open(path, 'rb') as fh:
        return hashlib.sha256(fh.read()).hexdigest()[:16]


def convert(png: str) -> tuple[int, int] | None:
    """png 옆에 webp 를 만든다. (png 바이트, webp 바이트), webp 가 더 크면 None"""
    webp = png[:-4] + '.webp'
    im = Image.open(png)
    im.load()
    has_alpha = im.mode in ('RGBA', 'LA', 'PA') or (im.mode == 'P' and 'transparency' in im.info)
    im = im.convert('RGBA' if has_alpha else 'RGB')
    tmp = webp + '.tmp'
    im.save(tmp, 'WEBP', quality=QUALITY, method=6)
    a, b = os.path.getsize(png), os.path.getsize(tmp)
    if b >= a:
        os.remove(tmp)
        if os.path.exists(webp):
            os.remove(webp)
        return None
    os.replace(tmp, webp)
    return a, b


def main() -> None:
    files = [os.path.abspath(f) for f in sys.argv[1:]] or sorted(
        f for g in GLOBS for f in glob.glob(os.path.join(ROOT, g)))
    total_png = total_webp = 0
    skipped = []
    sources = json.load(open(SOURCES, encoding='utf-8')) if os.path.exists(SOURCES) else {}
    for f in files:
        r = convert(f)
        rel = os.path.relpath(f, ROOT).replace(os.sep, '/')
        if r is None:
            skipped.append(rel)
            sources.pop(rel, None)
            continue
        sources[rel] = sha(f)
        total_png += r[0]
        total_webp += r[1]
    with open(SOURCES, 'w', encoding='utf-8', newline=chr(10)) as fh:
        json.dump(dict(sorted(sources.items())), fh, ensure_ascii=False, indent=1)
        fh.write(chr(10))
    print(f'webp {len(files) - len(skipped)}장: PNG {total_png:,} B → webp {total_webp:,} B')
    for s in skipped:
        print(f'  webp 가 더 커서 만들지 않음 (PNG 그대로): {s}')


if __name__ == '__main__':
    main()
