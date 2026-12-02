"""참고 그림 만들기: 위 = 열두길 hero-<id>.png (캐릭터 디자인), 아래 = 쥐 옆모습 시트(자세 안내).
참고 그림 한 장이면 생성 22크레딧, 두 장이면 30크레딧이라 한 장으로 합친다.
실행: python art/spritecook/side/tools/make_refs.py"""
import os
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
SIDE = os.path.join(ROOT, 'art', 'spritecook', 'side')
IDS = ['ox','tiger','rabbit','dragon','snake','horse','sheep','monkey','rooster','dog','pig','cat']
W = 1536
pose = Image.open(os.path.join(SIDE, 'raw', 'rat.png')).convert('RGBA').resize((W, 864), Image.LANCZOS)
os.makedirs(os.path.join(SIDE, 'raw', 'refs'), exist_ok=True)
for i in IDS:
    hero = Image.open(os.path.join(ROOT, 'games', 'twelve', 'public', 'art', f'hero-{i}.png')).convert('RGBA')
    hero = hero.resize((W, round(576 * W / 960)), Image.LANCZOS)
    im = Image.new('RGBA', (W, hero.height + 24 + 864), (255, 255, 255, 255))
    im.alpha_composite(hero, (0, 0))
    im.paste((120, 120, 120, 255), (0, hero.height + 8, W, hero.height + 16))
    im.alpha_composite(pose, (0, hero.height + 24))
    im.convert('RGB').save(os.path.join(SIDE, 'raw', 'refs', f'ref-{i}.png'), optimize=True)
    print(i, im.size, os.path.getsize(os.path.join(SIDE, 'raw', 'refs', f'ref-{i}.png')))
