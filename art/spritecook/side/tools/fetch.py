"""SpriteCook 원본 내려받기 + 흰 바탕 확인용 그림. 실행: python fetch.py <이름> <sprite_url> [확인그림경로]"""
import sys, os, urllib.request
from PIL import Image
SIDE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
name, url = sys.argv[1], sys.argv[2]
out = os.path.join(SIDE, 'raw', name + '.png')
req = urllib.request.Request(url, headers={'User-Agent': 'curl/8'})
open(out, 'wb').write(urllib.request.urlopen(req).read())
im = Image.open(out).convert('RGBA'); print(name, im.size)
if len(sys.argv) > 3:
    bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im)
    bg.convert('RGB').resize((1536, 864), Image.LANCZOS).save(sys.argv[3])
