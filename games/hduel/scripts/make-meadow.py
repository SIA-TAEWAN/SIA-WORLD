"""AI 쉬움의 전장 (초원): 키우기 1지역의 하늘 · 나무 + 버섯 던전 (dg_1) 의 돌바닥을 밝혀 한 장으로 (생성 없음).
  py -3 scripts/make-meadow.py <games 폴더> public/art/fields/meadow.webp"""
import sys
from pathlib import Path
from PIL import Image, ImageEnhance, ImageDraw, ImageFilter
G=Path(sys.argv[1]); F=G/'idle/public/art/fields'; S=1024
far=Image.open(F/'1_far.webp').convert('RGB'); k=560/far.height; far=far.resize((round(far.width*k),560),Image.LANCZOS)
c=Image.new('RGB',(S,S),(120,170,70)); x=(far.width-S)//2 if far.width>=S else 0
if far.width<S: far=far.resize((S,round(far.height*S/far.width)),Image.LANCZOS); x=0
c.paste(far.crop((x,0,x+S,far.height)),(0,-60))
d=Image.open(F/'dg_1.webp').convert('RGB'); w,h=d.size
fl=d.crop((int(w*.12),int(h*.57),int(w*.88),int(h*.865))).resize((S,S-440),Image.LANCZOS)
fl=ImageEnhance.Brightness(fl).enhance(1.4); fl=ImageEnhance.Color(fl).enhance(1.25)
r,g,b=fl.split(); fl=Image.merge('RGB',(r.point(lambda v:min(255,int(v*1.1+8))),g.point(lambda v:min(255,int(v*1.12+10))),b.point(lambda v:int(v*.8))))
m=Image.new('L',fl.size,255); dr=ImageDraw.Draw(m)
for y in range(70): dr.line((0,y,S,y),fill=int(255*y/70))
c.paste(fl,(0,440),m)
n=Image.open(F/'1_near.webp').convert('RGBA'); n=n.resize((S,round(n.height*S/n.width)),Image.LANCZOS)
a=n.getchannel('A'); fade=Image.new('L',n.size,255); dr=ImageDraw.Draw(fade)
for y in range(40): dr.line((0,n.height-1-y,S,n.height-1-y),fill=int(255*y/40))
from PIL import ImageChops
n.putalpha(ImageChops.multiply(a,fade)); c.paste(n,(0,500-n.height),n)
c.save(sys.argv[2],quality=82,method=6)
