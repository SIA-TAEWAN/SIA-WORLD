"""이음 확인: 그림마다 오른쪽 끝 + 왼쪽 끝을 붙여(가운데가 이음) 한 장으로. python tools/seamcheck.py <out.jpg> [names]"""
import sys, os, glob
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', '..', '..', 'shared', 'images', 'regions'))
names = sys.argv[2:] or sorted(os.path.basename(f)[:-5] for f in glob.glob(os.path.join(OUT, '*.webp')) if not os.path.basename(f).startswith('b'))
Wd = 640
sh = Image.new('RGB', (Wd * 2 * 2, 780 * ((len(names) + 1) // 2)))
for i, n in enumerate(names):
    im = Image.open(os.path.join(OUT, n + '.webp'))
    t = Image.new('RGB', (Wd * 2, 780))
    t.paste(im.crop((1920 - Wd, 0, 1920, 780)), (0, 0)); t.paste(im.crop((0, 0, Wd, 780)), (Wd, 0))
    sh.paste(t, ((i % 2) * Wd * 2, (i // 2) * 780))
sh.save(sys.argv[1], quality=88)
