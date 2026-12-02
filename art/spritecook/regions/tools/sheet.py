"""이름표 붙인 모아 보기 all.png. python tools/sheet.py"""
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
SRC = os.path.normpath(os.path.join(ROOT, '..', '..', '..', 'shared', 'images', 'regions'))
ITEMS = [('r01','들판 마을'),('r02','논밭'),('r03','대나무숲'),('r04','달빛 언덕 · 달나라'),('r05','연못 정원'),('r06','바위 계곡'),
 ('r07','넓은 초원'),('r08','구름 목장'),('r09','산속 사원'),('r10','장터 지붕'),('r11','밤 골목 · 밤의 공원'),('r12','축제 광장'),
 ('b01','보글 곳간'),('b02','보글 외양간'),('b05','보글 용궁'),('b06','보글 동굴'),('b12','보글 요괴 궁궐'),('w-river','대전 강 전장')]
TW, TH, LB, COLS = 640, 320, 34, 3
font = ImageFont.truetype(r'C:\Windows\Fonts\malgunbd.ttf', 22)
rows = (len(ITEMS) + COLS - 1) // COLS
sh = Image.new('RGB', (COLS * TW, rows * (TH + LB)), '#FFF8E8'); d = ImageDraw.Draw(sh)
for i, (n, label) in enumerate(ITEMS):
    x, y = (i % COLS) * TW, (i // COLS) * (TH + LB)
    sh.paste(Image.open(os.path.join(SRC, n + '.webp')).convert('RGB').resize((TW, TH), Image.LANCZOS), (x, y + LB))
    d.text((x + 8, y + 3), f'{n}  {label}', fill='#2A1A10', font=font)
sh.save(os.path.join(ROOT, 'all.png')); print(sh.size)
