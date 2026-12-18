"""시아보글 판 테두리 · 정보판 굽기 (2026-12-18).

  python art/spritecook/bubble/build_ui.py <raw 폴더> [--view <모아 보기.png>]

raw 폴더 (SpriteCook 원본, git 에 넣지 않는다 — asset id 는 games/bubble/spritecook-assets.json):
  frame2.png    나무 액자 테두리 (정사각, 가운데 빔, 모서리 장식 없음)
  clusters.png  비눗방울 뭉치 둘 (왼쪽 = 셋, 오른쪽 = 넷)
  panel.png     세로 정보판 (나무 테 + 크림 바탕, 왼쪽 위 · 오른쪽 아래에 방울이 붙어 있어 깨끗한 두 모서리를 뒤집어 쓴다)
결과 (games/bubble/public/art, 모두 화면 크기의 2배):
  frame.webp    판 테두리 한 장 — 판(640 × 520) 바깥 10px + 안쪽 10px 을 덮는 나무 액자, 네 모서리에 방울 뭉치.
                PlayScene 이 (BX - 10, BY - 10) 에 660 × 540 으로 그린다
  panel.webp    정보판 9조각 원본 (146 × 146, 모서리 PANEL_SLICE 53). PlayScene 이 nineslice 로 늘려 절반 크기로 그린다
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parents[3] / 'games' / 'bubble' / 'public' / 'art'
K = 2                    # 화면 크기의 몇 배로 굽나
BOARD = (640, 520)
EDGE_OUT, EDGE_IN = 10, 10   # 판 밖 · 판 안으로 덮는 두께 (화면 px)
INK = (42, 26, 16)       # DESIGN.md --outline


def load(p):
    return Image.open(p).convert('RGBA')


def trim(im):
    return im.crop(im.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox())


def resize(im, w, h):
    """알파를 미리 곱해 줄인다 (가장자리에 어두운 테가 생기지 않게)"""
    a = np.array(im).astype(np.float32)
    a[:, :, :3] *= a[:, :, 3:4] / 255
    p = Image.fromarray(a.astype(np.uint8), 'RGBA').resize((max(1, round(w)), max(1, round(h))), Image.LANCZOS)
    b = np.array(p).astype(np.float32)
    al = np.maximum(b[:, :, 3:4], 1)
    b[:, :, :3] = np.clip(b[:, :, :3] * 255 / al, 0, 255)
    return Image.fromarray(b.astype(np.uint8), 'RGBA')


def thicken(im, px=1):
    """줄이면서 가늘어진 갈색 외곽선을 px 만큼 굵게 (DESIGN.md: 외곽선으로 입체감)"""
    a = np.array(im)
    lum = a[:, :, :3].astype(np.int32).sum(2)
    dark = ((lum < 300) & (a[:, :, 3] > 150)).astype(np.uint8) * 255
    grown = np.array(Image.fromarray(dark).filter(ImageFilter.MaxFilter(2 * px + 1))) > 0
    a[grown, 0], a[grown, 1], a[grown, 2] = INK
    a[grown, 3] = np.maximum(a[grown, 3], 255)
    return Image.fromarray(a, 'RGBA')


def nine(src, c, w, h, k):
    """src 를 모서리 c(원본 px) 9조각으로 나눠 w × h 로 (모서리 · 두께는 k 배, 가운데 띠만 늘린다)"""
    d = round(c * k)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    sw, sh = src.size
    xs = [(0, c, 0, d), (c, sw - c, d, w - d), (sw - c, sw, w - d, w)]
    ys = [(0, c, 0, d), (c, sh - c, d, h - d), (sh - c, sh, h - d, h)]
    for sy0, sy1, dy0, dy1 in ys:
        for sx0, sx1, dx0, dx1 in xs:
            out.paste(resize(src.crop((sx0, sy0, sx1, sy1)), dx1 - dx0, dy1 - dy0), (dx0, dy0))
    return out


def build_frame(raw):
    src = trim(load(raw / 'frame2.png'))
    # 액자 두께 (가운데 줄에서 잰다)
    al = np.array(src)[:, :, 3][src.height // 2] > 128
    i0 = int(np.argmax(al))
    thick = i0 + int(np.argmin(al[i0:]))
    k = (EDGE_OUT + EDGE_IN) * K / thick
    w, h = (BOARD[0] + 2 * EDGE_OUT) * K, (BOARD[1] + 2 * EDGE_OUT) * K
    frame = thicken(nine(src, round(thick * 1.35), w, h, k))
    # 가운데는 완전히 비운다 (늘린 띠에 남은 옅은 알파 지우기)
    t = (EDGE_OUT + EDGE_IN) * K
    a = np.array(frame)
    a[t + 2:h - t - 2, t + 2:w - t - 2] = 0
    frame = Image.fromarray(a, 'RGBA')
    # 방울 뭉치: 왼쪽 위 · 오른쪽 아래 = 셋, 오른쪽 위 · 왼쪽 아래 = 넷 (뒤집어서)
    cl = load(raw / 'clusters.png')
    a3, a4 = trim(cl.crop((0, 0, cl.width // 2, cl.height))), trim(cl.crop((cl.width // 2, 0, cl.width, cl.height)))

    def put(c, size, corner):
        s = size * K / max(c.size)
        c = thicken(resize(c, c.width * s, c.height * s))
        x = 0 if corner[0] == 0 else w - c.width
        y = 0 if corner[1] == 0 else h - c.height
        frame.alpha_composite(c, (x, y))

    FLIP = Image.FLIP_LEFT_RIGHT
    put(a3, 44, (0, 0))
    put(a4, 40, (1, 0))
    put(a4.transpose(FLIP).transpose(Image.FLIP_TOP_BOTTOM), 36, (0, 1))
    put(a3.transpose(FLIP).transpose(Image.FLIP_TOP_BOTTOM), 40, (1, 1))
    frame.save(OUT / 'frame.webp', quality=92, method=6)
    print('frame', frame.size, (OUT / 'frame.webp').stat().st_size)
    return frame


PANEL_K = 0.24           # 원본 → 구운 그림 배율 (화면에서는 그 절반: 나무 테 약 7px)
PANEL_C = 220            # 원본에서 모서리 조각 크기
PANEL_SLICE = round(PANEL_C * PANEL_K)   # = 53, 구운 panel.webp 의 9조각 모서리 (그림 px) — PlayScene 의 PANEL_SLICE 와 같은 값


def build_panel(raw):
    src = load(raw / 'panel.png')
    # 판 몸통만 (방울이 판 밖으로 튀어나와 있어 테두리 상자로 자르면 좌우가 어긋난다): 가운데 줄 · 가운데 칸의 불투명 범위
    al = np.array(src)[:, :, 3] > 128
    xs = np.where(al[int(src.height * 0.45)])[0]
    ys = np.where(al[:, src.width // 2])[0]
    src = src.crop((xs[0], ys[0], xs[-1] + 1, ys[-1] + 1))
    w, h = src.size
    hw, hh = w // 2, h // 2
    tr = src.crop((w - hw, 0, w, hh))
    bl = src.crop((0, hh, hw, h))
    clean = Image.new('RGBA', (hw * 2, hh + (h - hh)), (0, 0, 0, 0))
    clean.paste(tr.transpose(Image.FLIP_LEFT_RIGHT), (0, 0))
    clean.paste(tr, (hw, 0))
    clean.paste(bl, (0, hh))
    clean.paste(bl.transpose(Image.FLIP_LEFT_RIGHT), (hw, hh))
    # 9조각으로 늘려 쓸 것이라 가운데는 짧게 줄인다 (모서리 · 테 두께만 PANEL_K 배)
    side = PANEL_SLICE * 2 + 40
    out = thicken(nine(clean, PANEL_C, side, side, PANEL_K))
    out.save(OUT / 'panel.webp', quality=92, method=6)
    print('panel', out.size, (OUT / 'panel.webp').stat().st_size)
    return out


def main():
    args = sys.argv[1:]
    view = None
    if '--view' in args:
        i = args.index('--view')
        view = args[i + 1]
        del args[i:i + 2]
    raw = Path(args[0])
    f, p = build_frame(raw), build_panel(raw)
    if view:
        v = Image.new('RGBA', (f.width + p.width + 60, f.height + 40), (60, 50, 90, 255))
        v.alpha_composite(f, (20, 20))
        v.alpha_composite(p, (f.width + 40, 20))
        v.convert('RGB').save(view)


if __name__ == '__main__':
    main()
