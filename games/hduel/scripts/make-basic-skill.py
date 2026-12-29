"""기본 기술 그림 13장 (public/art/skill/<유닛>.webp): 가진 효과 그림을 겹치고 색만 돌려 만든다 (생성 없음). 각성 기술 그림은 <유닛>_4.webp.
  py -3 scripts/make-basic-skill.py <games 폴더> <elemental-knights/game/art> public/art/skill"""
import sys, colorsys
from pathlib import Path
import numpy as np
from PIL import Image
G=Path(sys.argv[1]); K=Path(sys.argv[2])/'fx'; O=Path(sys.argv[3]); O.mkdir(parents=True,exist_ok=True)
I=G/'idle/public/art/fx'; D=G/'hduel/public/art/fx'; S=G/'hduel/public/art/skill'
N=384
def op(p): return Image.open(p).convert('RGBA')
def hue(im,to=None,sat=1.,val=1.):
    a=np.asarray(im).astype(float)/255; r=a[...,:3]; mx=r.max(-1); mn=r.min(-1); d=mx-mn+1e-9
    h=np.where(mx==r[...,0],((r[...,1]-r[...,2])/d)%6,np.where(mx==r[...,1],(r[...,2]-r[...,0])/d+2,(r[...,0]-r[...,1])/d+4))/6
    s=np.clip(d/(mx+1e-9)*sat,0,1); v=np.clip(mx*val,0,1)
    if to is not None: h=to(h) if callable(to) else np.full_like(h,to)
    i=np.floor(h*6)%6; f=h*6-np.floor(h*6); p=v*(1-s); q=v*(1-f*s); t=v*(1-(1-f)*s)
    c=[np.select([i==k for k in range(6)],x) for x in ([v,q,p,p,t,v],[t,v,v,q,p,p],[p,p,t,v,v,q])]
    return Image.fromarray((np.dstack(c+[a[...,3]])*255).round().astype('uint8'),'RGBA')
def put(c,im,w,x=.5,y=.5,rot=0,alpha=1.,h=None):
    k=(N*w/im.width) if h is None else (N*h/im.height)
    im=im.resize((max(1,round(im.width*k)),max(1,round(im.height*k))),Image.LANCZOS)
    if rot: im=im.rotate(rot,Image.BICUBIC,expand=True)
    if alpha<1: im.putalpha(im.getchannel('A').point(lambda v:int(v*alpha)))
    L=Image.new('RGBA',(N,N)); L.paste(im,(round(N*x-im.width/2),round(N*y-im.height/2))); c.alpha_composite(L)
def new(): return Image.new('RGBA',(N,N))
def save(n,c):
    b=c.getchannel('A').point(lambda v:0 if v<=10 else v); c.putalpha(b); c=c.crop(b.getbbox()); k=256/max(c.size)
    c=c.resize((round(c.width*k),round(c.height*k)),Image.LANCZOS); c.save(O/(n+'.webp'),quality=88,method=6)
# 화염 베기: 불꽃 초승달 + 불꽃 칼
c=new(); put(c,op(I/'fire_burst.webp'),.62,.45,.52,alpha=.75); put(c,op(I/'fire_slash.webp'),0,.6,.5,h=.98); put(c,op(K/'fire_blade.png'),0,.4,.5,rot=-55,h=.95); save('k_fire',c)
# 치유의 물줄기
c=new(); put(c,op(I/'water_ring.webp'),.98,alpha=.6); put(c,op(I/'water_heal.webp'),.85,.5,.5); save('k_water',c)
# 질풍 연참: 바람 칼날 넷
c=new(); put(c,op(I/'wind_burst.webp'),.8,alpha=.55); put(c,op(K/'wind_cross.png'),.98); save('k_wind',c)
# 지진: 솟는 바위 셋
c=new(); put(c,op(I/'earth_pillar.webp'),0,.25,.58,h=.55); put(c,op(I/'earth_pillar.webp'),0,.75,.58,h=.55); put(c,op(I/'earth_pillar.webp'),0,.5,.45,h=.88); put(c,op(I/'earth_burst.webp'),.86,.5,.62); save('k_earth',c)
# 중력장: 고리 둘 + 눌린 돌
c=new(); r=op(D/'gravity_ring.webp'); put(c,r,1.); p=op(D/'gravity_pillar.webp'); put(c,p,0,.5,.5,rot=180,h=.62); put(c,r,.55,alpha=.9); save('k_gravity',c)
# 그림자 베기: 보랏빛 초승달 둘
c=new(); sl=hue(op(I/'fire_slash.webp'),lambda h:.80+(h-.08)*.35,1.,.86); put(c,op(D/'dark_burst.webp'),.7,alpha=.75); put(c,sl,0,.66,.5,rot=-18,h=.92); put(c,sl,0,.42,.5,rot=-18,h=.74); save('k_dark',c)
# 빛의 가호: 금빛 방패 + 고리
c=new(); put(c,op(D/'light_ring.webp'),1.); sh=hue(op(I/'earth_shield.webp'),lambda h:.115,1.5,1.75); put(c,op(D/'light_burst.webp'),.8,alpha=.8); put(c,sh,0,.5,.5,h=.56); save('k_light',c)
# 독안개: 보라 · 초록 구름
c=new(); sm=op(I/'smoke.webp'); g=hue(sm,.27,3.2,.8); v=hue(sm,.78,3.,.72)
for x,y,w,im,a in((.33,.36,.52,v,.85),(.67,.35,.5,g,.85),(.5,.52,.7,g,.8),(.3,.64,.5,g,.85),(.71,.64,.52,v,.85)): put(c,im,w,x,y,alpha=a)
put(c,op(D/'poison_burst.webp'),.72,.5,.52,alpha=.9); save('k_poison',c)
# 덩굴 화살
c=new(); put(c,op(D/'nature_ring.webp'),.8,alpha=.85); b=op(D/'nature_bolt.webp'); put(c,b,.98,.5,.5); save('k_nature',c)
# 독 뱉기: 독 덩어리 + 튀는 독
c=new(); put(c,op(D/'poison_burst.webp'),.66,.66,.5); put(c,op(D/'poison_bolt.webp'),.88,.45,.5); save('b_serpent',c)
# 서리 숨결: 숨결 모양을 얼음빛으로
c=new(); br=hue(op(S/'b_serpent_4.webp'),lambda h:.5+((h-.25)*.12),.55,1.25); put(c,br,.98); put(c,op(S/'b_dragon_4.webp'),.5,.72,.5,alpha=.7); save('b_dragon',c)
# 방전: 번개 고리 + 터짐
c=new(); put(c,op(D/'lightning_ring.webp'),1.); put(c,op(D/'lightning_burst.webp'),.72); save('b_giant',c)
# 수호의 빛: 빛기둥 + 고리
c=new(); put(c,op(D/'light_ring.webp'),.95,.5,.5,alpha=.9); put(c,op(D/'light_pillar.webp'),0,.5,.48,h=.98); save('b_guardian',c)
