"""raw 시트를 회색 바탕 미리보기로 (확인용)."""
import sys
from PIL import Image
for n in sys.argv[1:]:
    im = Image.open(f'raw/{n}.png').convert('RGBA')
    bg = Image.new('RGBA', im.size, (110, 120, 110, 255)); bg.alpha_composite(im)
    bg = bg.convert('RGB'); bg.thumbnail((1600, 1600)); bg.save(f'raw/_pv-{n}.jpg', quality=85)
    a = im.getchannel('A'); print(n, im.size, 'alpha', a.getextrema())
