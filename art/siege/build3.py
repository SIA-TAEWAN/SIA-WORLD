"""시아공성전 요괴 성 2단계(castle-y-1)에 1단계의 해골 · 오른쪽 등불 넣기 (2026-12-18, 크레딧 0).

  python art/siege/build3.py            (저장소 맨 위에서. Pillow + numpy)

2단계 그림은 고쳐 받은 시트(castle-yokai2)에서 와서 지붕의 해골과 오른쪽 등불이 빠져 있었다 → 단계가 바뀔 때 장식이 갑자기 사라졌다.
1단계(castle-y-0.webp)에서 해골 · 등불 조각을 떼어 2단계에 붙인다: 해골은 금 간 성답게 살짝 기울이고, 등불은 줄이 남은 자리에 그대로.
build.py 를 다시 돌리면 castle-y-1 이 장식 없는 그림으로 돌아가므로 그 뒤에 이 스크립트를 다시 돌린다 (여러 번 돌려도 같은 결과:
원본은 art/siege/raw/castle-y-1-plain.png 로 한 번 남겨 두고 거기서 다시 만든다. raw 는 git 에 없다 — 없으면 지금 webp 를 원본으로 삼는다).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / 'games' / 'siege' / 'src' / 'art'
RAW = ROOT / 'art' / 'siege' / 'raw'
SKULL = (218, 132, 300, 212)    # 1단계 그림에서 해골이 들어 있는 네모
LANTERN = (312, 178, 372, 272)  # 오른쪽 등불 (줄 포함)
SKULL_TILT = -9                 # 도 (시계 방향으로 살짝)
SKULL_MOVE = (2, 3)


def skull_mask(patch):
    """해골 = 크림색 덩어리 + 둘레의 외곽선 (지붕 보라색은 빼고)"""
    a = np.array(patch).astype(np.int32)
    cream = (a[:, :, 0] > 170) & (a[:, :, 1] > 150) & (a[:, :, 2] > 110) & (a[:, :, 0] - a[:, :, 2] < 90)
    m = Image.fromarray((cream * 255).astype(np.uint8))
    m = m.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(5))   # 눈 · 코 구멍 메우기
    m = m.filter(ImageFilter.MaxFilter(7))                                     # 외곽선까지
    return m.filter(ImageFilter.GaussianBlur(0.8))


def main():
    a = Image.open(ART / 'castle-y-0.webp').convert('RGBA')
    plain = RAW / 'castle-y-1-plain.png'
    if plain.exists():
        b = Image.open(plain).convert('RGBA')
    else:
        b = Image.open(ART / 'castle-y-1.webp').convert('RGBA')
        RAW.mkdir(parents=True, exist_ok=True)
        b.save(plain)
    # 등불: 남아 있던 줄 끝(작은 갈색 뚜껑)을 지우고 1단계의 등불을 그 자리에
    x0, y0, x1, y1 = LANTERN
    lan = a.crop(LANTERN)
    arr = np.array(b)
    arr[y0 + 14:y1, x0 + 4:x1] = 0
    b = Image.fromarray(arr, 'RGBA')
    b.alpha_composite(lan, (x0, y0))
    # 해골
    sk = a.crop(SKULL)
    m = skull_mask(sk)
    sk.putalpha(Image.composite(sk.getchannel('A'), Image.new('L', sk.size, 0), m.point(lambda v: 255 if v > 127 else 0)))
    al = np.minimum(np.array(sk.getchannel('A')), np.array(m))
    sk.putalpha(Image.fromarray(al))
    sk = sk.rotate(SKULL_TILT, resample=Image.BICUBIC, expand=True)
    b.alpha_composite(sk, (SKULL[0] + SKULL_MOVE[0] - (sk.width - (SKULL[2] - SKULL[0])) // 2, SKULL[1] + SKULL_MOVE[1] - (sk.height - (SKULL[3] - SKULL[1])) // 2))
    b.save(ART / 'castle-y-1.webp', quality=90, method=6)
    print('castle-y-1.webp', (ART / 'castle-y-1.webp').stat().st_size)


if __name__ == '__main__':
    main()
