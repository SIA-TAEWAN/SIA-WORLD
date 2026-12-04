"""SpriteCook 결과 내려받기: python dl.py <name> <sprite_url> -> raw/<name>-raw.png + preview/<name>.jpg (960폭, 확인용)"""
import sys, os, urllib.request
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
name, url = sys.argv[1], sys.argv[2]
p = os.path.join(HERE, 'raw', name + '-raw.png')
req = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch'})
with urllib.request.urlopen(req) as r, open(p, 'wb') as f: f.write(r.read())
im = Image.open(p).convert('RGB')
w = 960 if im.width >= im.height else 540
im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(os.path.join(HERE, 'preview', name + '.jpg'), quality=85)
print(name, im.size)
