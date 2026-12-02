"""raw/<name>-raw.png (2048x1152) -> shared/images/regions/<name>.webp (1920x960).
loop 그림(r01~r12, w-river): 위 64px·아래 128px 를 잘라 2048x960, 오른쪽 끝 128px 를 왼쪽 끝에 겹쳐
가장 덜 티 나는 세로 이음선(최소 오차 경로)을 찾아 좁게 섞는다 -> 1920x960, 좌우가 이어진다.
한 화면 그림(b*): 같은 세로 자르기 뒤 1920x960 으로 줄인다.
쓰기: python tools/build.py [name ...]"""
import sys, os, glob, json
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OUT = os.path.normpath(os.path.join(ROOT, '..', '..', '..', 'shared', 'images', 'regions'))
TOP, H, W, OV, FEATHER = 64, 960, 1920, 128, 10

def seam_loop(a):
    """a: (960, 2048, 3) float. returns (960, 1920, 3)."""
    A = a[:, :OV]            # 왼쪽 끝 (이음 뒤 오른쪽 부분으로 이어지는 쪽)
    B = a[:, W:W + OV]       # 오른쪽 끝 넘친 부분
    d = ((A - B) ** 2).sum(2)
    d = d + np.roll(d, 1, 1) # 이웃 열까지
    cost = d.copy(); back = np.zeros(d.shape, np.int32); R = 3
    for y in range(1, H):
        prev = cost[y - 1]; best = np.full(OV, np.inf); arg = np.zeros(OV, np.int32)
        for s in range(-R, R + 1):
            sh = np.full(OV, np.inf)
            if s >= 0: sh[s:] = prev[:OV - s] if s else prev
            else: sh[:s] = prev[-s:]
            sh = sh + abs(s) * 30.0
            m = sh < best; best[m] = sh[m]; arg[m] = (np.arange(OV) - s)[m]
        cost[y] += best; back[y] = arg
    lo, hi = FEATHER + 2, OV - FEATHER - 2
    c = np.zeros(H, np.int32); c[-1] = lo + int(np.argmin(cost[-1, lo:hi]))
    for y in range(H - 1, 0, -1): c[y - 1] = np.clip(back[y, c[y]], lo, hi - 1)
    x = np.arange(OV)[None, :]
    w = np.clip((x - c[:, None]) / FEATHER * 0.5 + 0.5, 0, 1)[..., None]  # 0 = B, 1 = A
    out = a[:, :W].copy(); out[:, :OV] = B * (1 - w) + A * w
    return out, c

def build(name):
    im = Image.open(os.path.join(ROOT, 'raw', name + '-raw.png')).convert('RGB')
    assert im.size == (2048, 1152), im.size
    im = im.crop((0, TOP, 2048, TOP + H))
    if name.startswith('b'):
        res = im.resize((W, int(round(H * W / 2048))), Image.LANCZOS)   # 1920x900
        # 2:1 을 맞추려고 좌우를 그대로 두고 아래 맨 바닥을 늘린다
        canvas = Image.new('RGB', (W, H)); canvas.paste(res, (0, 0))
        strip = res.crop((0, res.height - 4, W, res.height)).resize((24, 1), Image.BOX).resize((W, 1), Image.BICUBIC)  # 세로 줄무늬가 안 생기게 가로로 뭉갠다
        canvas.paste(strip.resize((W, H - res.height)), (0, res.height))
        out = canvas
    else:
        arr, _ = seam_loop(np.asarray(im, np.float32))
        out = Image.fromarray(np.clip(arr + 0.5, 0, 255).astype(np.uint8))
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name + '.webp')
    q = 82
    while True:
        out.save(p, 'WEBP', quality=q, method=6)
        if os.path.getsize(p) < 250_000 or q <= 62: break
        q -= 4
    print(name, out.size, q, os.path.getsize(p) // 1024, 'KB')
    return out

if __name__ == '__main__':
    names = sys.argv[1:] or sorted(os.path.basename(f)[:-8] for f in glob.glob(os.path.join(ROOT, 'raw', '*-raw.png')))
    for n in names: build(n)
