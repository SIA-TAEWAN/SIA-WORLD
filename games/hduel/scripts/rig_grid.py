"""좌표 읽기용: 그림을 키워 10px 눈금을 그린다.  python scripts/rig_grid.py <그림.png> <나올.png> [x0 y0 x1 y1] [배율]"""
import sys
from PIL import Image, ImageDraw
im = Image.open(sys.argv[1]).convert('RGBA')
box = [int(v) for v in sys.argv[3:7]] if len(sys.argv) >= 7 else [0, 0, im.width, im.height]
k = int(sys.argv[7]) if len(sys.argv) > 7 else (4 if len(sys.argv) < 7 else 8)
bg = Image.new('RGBA', im.size, (60, 70, 100, 255)); bg.alpha_composite(im)
c = bg.crop(box).resize(((box[2] - box[0]) * k, (box[3] - box[1]) * k), Image.NEAREST).convert('RGB')
d = ImageDraw.Draw(c)
for x in range(box[0] - box[0] % 10 + 10, box[2], 10):
    X = (x - box[0]) * k; d.line([(X, 0), (X, c.height)], fill=(255, 255, 255) if x % 50 == 0 else (150, 150, 150), width=1)
    if x % 20 == 0: d.text((X + 2, 2), str(x), fill=(255, 255, 0))
for y in range(box[1] - box[1] % 10 + 10, box[3], 10):
    Y = (y - box[1]) * k; d.line([(0, Y), (c.width, Y)], fill=(255, 255, 255) if y % 50 == 0 else (150, 150, 150), width=1)
    if y % 20 == 0: d.text((2, Y + 2), str(y), fill=(255, 255, 0))
c.save(sys.argv[2])
