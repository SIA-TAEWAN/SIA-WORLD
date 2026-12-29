"""지역 풍경 그림 10장 (map_1 … map_10): 키우기 들판 (먼 그림 · 가까운 그림 · 땅) 과 이 게임의 배경 · 배너를 겹쳐 720x432 로. py -3 scripts/make-maps.py <games 폴더> public/art/ui"""
import sys
from pathlib import Path
from PIL import Image
G=Path(sys.argv[1]); O=Path(sys.argv[2]); O.mkdir(parents=True,exist_ok=True)
F=G/'idle/public/art/fields'; U=G/'hsummon/public/art/ui'; W,H=720,432
def cover(im,w,h,cy=.5):
    k=max(w/im.width,h/im.height); im=im.resize((round(im.width*k),round(im.height*k)),Image.LANCZOS)
    y=round((im.height-h)*cy); x=(im.width-w)//2; return im.crop((x,y,x+w,y+h))
for r in range(1,11):
    if r<=6:
        c=cover(Image.open(F/f'{r}_far.webp').convert('RGB'),W,H,1)
        g=Image.open(F/f'{r}_ground.webp').convert('RGBA'); g=g.resize((W,round(g.height*W/g.width)),Image.LANCZOS)
        n=Image.open(F/f'{r}_near.webp').convert('RGBA'); n=n.resize((W,round(n.height*W/n.width)),Image.LANCZOS)
        gy=H-66; c.paste(n,(0,gy-n.height+34),n); c.paste(g,(0,gy),g)
    elif r==7: c=cover(Image.open(U/'tbanner.webp').convert('RGB'),W,H,.2)
    else: c=cover(Image.open(U/f'bg_{r}.webp').convert('RGB').crop((40,0,984,620)),W,H,0)
    c.save(O/f'map_{r}.webp',quality=82,method=6); print(r,(O/f'map_{r}.webp').stat().st_size)
