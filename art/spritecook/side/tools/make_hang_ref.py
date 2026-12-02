"""매달리기 칸만 다시 그리기 위한 참고 그림.
위 = 10마리의 서기 칸(raw 시트에서, 5x2 순서 HANG_IDS), 아래 = 자세 본보기(토끼 매달리기: 팔이 얼굴 앞으로 보임).
첫 시트에서는 머리가 큰 캐릭터의 팔이 머리 뒤에 숨어 주먹만 뿔처럼 보였다.
실행: python art/spritecook/side/tools/make_hang_ref.py  → raw/refs/ref-hang.png"""
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from build import HANG_IDS, SIDE, clean_alpha, split_frames  # noqa: E402


def frame(cid, i):
    return split_frames(clean_alpha(Image.open(os.path.join(SIDE, 'raw', cid + '.png'))))[i][0]


def fit(im, box):
    s = min(box / im.width, box / im.height)
    return im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)


if __name__ == '__main__':
    W, C = 1600, 320
    im = Image.new('RGBA', (W, C * 2 + 24 + 520), (255, 255, 255, 255))
    for k, cid in enumerate(HANG_IDS):
        f = fit(frame(cid, 0), 290)
        im.alpha_composite(f, ((k % 5) * C + (C - f.width) // 2, (k // 5) * C + (C - f.height) // 2))
    im.paste((120, 120, 120, 255), (0, C * 2 + 8, W, C * 2 + 16))
    ex = fit(frame('rabbit', 9), 480)
    im.alpha_composite(ex, ((W - ex.width) // 2, C * 2 + 24 + 20))
    out = os.path.join(SIDE, 'raw', 'refs', 'ref-hang.png')
    im.convert('RGB').save(out, optimize=True)
    print(out, im.size, os.path.getsize(out))
