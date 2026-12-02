"""원본 시트 여러 장을 흰 바탕에 세로로 이어 붙여 확인용 그림 저장.
실행: python view.py <out.png> <raw 이름...>   (raw/<이름>.png)"""
import os
import sys
from PIL import Image

SIDE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
out, names = sys.argv[1], sys.argv[2:]
W, H = 1280, 720
im = Image.new('RGB', (W, H * len(names)), (255, 255, 255))
for k, n in enumerate(names):
    r = Image.open(os.path.join(SIDE, 'raw', n + '.png')).convert('RGBA').resize((W, H), Image.LANCZOS)
    bg = Image.new('RGBA', (W, H), (255, 255, 255, 255))
    bg.alpha_composite(r)
    im.paste(bg.convert('RGB'), (0, H * k))
im.save(out)
