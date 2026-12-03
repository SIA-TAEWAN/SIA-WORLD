# 시아대전 그림 3차 자르기: raw/war3-*.png -> war/*.png (0.5배), 타일은 거울 붙이기
import sys
from PIL import Image, ImageFilter, ImageDraw
import numpy as np
RAW='raw/'; OUT='war/'
def load(n): return Image.open(f'{RAW}war3-{n}.png').convert('RGBA')
def tight(im, box, thr=24):
    c=im.crop(box); a=np.array(c)[:,:,3]>thr
    ys=np.where(a.any(1))[0]; xs=np.where(a.any(0))[0]
    return c.crop((xs[0],ys[0],xs[-1]+1,ys[-1]+1))
def half(im, s=0.5): return im.resize((max(1,round(im.width*s)),max(1,round(im.height*s))), Image.LANCZOS)
def P(b): return tuple(v*2 for v in b)   # 미리보기(1024) 좌표 -> 원본
def save(im,name): im.save(f'{OUT}{name}.png', optimize=True); print(name, im.size)
def mirror_h(a): 
    o=Image.new('RGBA',(a.width*2,a.height)); o.paste(a,(0,0)); o.paste(a.transpose(Image.FLIP_LEFT_RIGHT),(a.width,0)); return o
def mirror_hv(a):
    t=mirror_h(a); o=Image.new('RGBA',(t.width,t.height*2)); o.paste(t,(0,0)); o.paste(t.transpose(Image.FLIP_TOP_BOTTOM),(0,t.height)); return o
def seamless(a, b=40):
    # 이음매 없는 타일: 가장자리 b px 을 반대쪽과 섞어 접는다 (거울 붙이기는 무늬가 대칭으로 보여서 쓰지 않음)
    x=np.array(a.convert('RGB')).astype(float); h,w,_=x.shape
    t=np.linspace(0,1,b)[None,:,None]; x[:,:b]=x[:,:b]*t+x[:,w-b:]*(1-t); x=x[:,:w-b]
    t=np.linspace(0,1,b)[:,None,None]; x[:b]=x[:b]*t+x[h-b:]*(1-t); x=x[:h-b]
    return Image.fromarray(x.round().astype(np.uint8)).convert('RGBA')
def biggest(im, thr=40):
    # 가장 큰 덩어리만 남긴다 (옆 조각 부스러기 지우기)
    a=np.array(im); m=a[:,:,3]>thr; h,w=m.shape; lab=np.zeros((h,w),int); n=0; best=(0,0)
    for y in range(h):
        for x in range(w):
            if m[y,x] and not lab[y,x]:
                n+=1; st=[(y,x)]; lab[y,x]=n; c=0
                while st:
                    cy,cx=st.pop(); c+=1
                    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
                        yy,xx=cy+dy,cx+dx
                        if 0<=yy<h and 0<=xx<w and m[yy,xx] and not lab[yy,xx]: lab[yy,xx]=n; st.append((yy,xx))
                if c>best[0]: best=(c,n)
    a[lab!=best[1]]=0; im=Image.fromarray(a); return im.crop(im.getbbox())
def opaque_inner(im, pad):
    return im.crop((pad,pad,im.width-pad,im.height-pad))

# ---- 1 산 · 방어
t=load('terrain')
soil=tight(t,P((50,55,290,295))); soil=opaque_inner(soil,40)
save(seamless(half(soil,0.75)),'soil')
g=tight(t,P((360,140,980,230))); g=g.crop((60,0,g.width-60,g.height))
save(mirror_h(half(g)),'grass-edge')
save(half(tight(t,P((20,360,330,495)))),'mound')
save(half(tight(t,P((340,335,580,495)))),'stakes')
save(half(tight(t,P((585,365,800,500)))),'boulders')
for i,b in enumerate([(810,395,888,495),(888,395,946,495),(946,395,1005,495)]): save(half(tight(t,P(b))),f'tuft{i+1}')

# ---- 2 강 다리
b=load('bridge')
br=tight(b,P((20,80,1000,250))); br.save(RAW+'_bridge-raw.png'); print('bridge raw',br.size)
save(half(tight(b,P((25,310,290,475)))),'bridge-stub')
for i,bx in enumerate([(345,305,478,385),(345,383,500,440),(375,443,492,502)]): save(biggest(half(tight(b,P(bx)))),f'plank{i+1}')
w=tight(b,P((560,312,765,515))); w=opaque_inner(w,36)
save(seamless(half(w,0.75)),'water')
save(half(tight(b,P((805,325,995,505)))),'splash')

# ---- 3 열차
r=load('train')
tr=tight(r,P((20,40,1005,120))); tr.save(RAW+'_track-raw.png'); print('track raw',tr.size)
d=tight(r,P((20,140,1005,215))); d=d.crop((70,0,d.width-70,d.height)); save(mirror_h(half(d)),'dirt')
save(half(tight(r,P((120,230,240,550)))),'ladder')
sg=tight(r,P((335,230,425,540))); sg.save(RAW+'_signal-raw.png'); print('signal raw',sg.size); save(half(sg),'signal')
save(half(tight(r,P((490,390,615,495)))),'tuft4')
save(half(tight(r,P((650,430,755,495)))),'pebbles')
save(half(tight(r,P((785,355,915,505)))),'steam')

# ---- 4 지도 표시 (0.5배 낱장 + 128 아이콘)
m=load('map')
def icon(im,name,size=128,pad=4):
    s=min((size-2*pad)/im.width,(size-2*pad)/im.height); q=half(im,s)
    o=Image.new('RGBA',(size,size)); o.paste(q,((size-q.width)//2,(size-q.height)//2)); save(o,name)
for name,bx in [('icon-crown',(15,60,245,270)),('icon-fort',(270,80,500,260)),('icon-station',(525,65,770,275)),('icon-battle',(785,70,1005,275)),('icon-train',(15,325,250,510))]:
    icon(tight(m,P(bx)),name)
save(half(tight(m,P((295,330,475,510)))),'plate')
save(half(tight(m,P((525,370,755,470)))),'road')
save(half(tight(m,P((780,365,1010,475)))),'rail')

# ---- 5 버튼 그림
ic=load('icons')
cols=[0,275,510,770,1024]; rows=[(90,330),(375,645),(690,940)]
names=['icon-duel','icon-trophy','icon-book','icon-scroll','icon-money','icon-flag','icon-medal','icon-ship','icon-sleep','icon-chat','icon-clock','icon-link']
for k,n in enumerate(names):
    cx,ry=k%4,rows[k//4]; icon(tight(ic,(cols[cx],ry[0],cols[cx+1],ry[1])),n)

# ---- 다리: 판(걷는 곳)만 세로로 늘려 게임의 줄 4개(64px)를 덮게 한다. 2배 크기 888×198 (게임 444×99, 판 윗선 = 그림 y 28/2)
S=888/br.width
top=br.crop((0,0,br.width,70)).resize((888,round(70*S)),Image.LANCZOS)
mid=br.crop((0,70,br.width,150)).resize((888,100),Image.LANCZOS)
bot=br.crop((0,150,br.width,br.height)).resize((888,round((br.height-150)*S)),Image.LANCZOS)
B=Image.new('RGBA',(888,top.height+100+bot.height)); B.paste(top,(0,0)); B.paste(mid,(0,top.height)); B.paste(bot,(0,top.height+100))
save(B,'bridge'); print('deck top y', round(60*S), 'beam top', top.height+100+round(8*S))
# 무너진 다리: 가운데(게임 x 430~530 = 그림 344~544)를 들쭉날쭉 잘라 내고 자른 끝에 외곽선
mask=Image.new('L',B.size,255); dr=ImageDraw.Draw(mask)
H_=B.height; zig=[0,18,6,22,2,16,8,20,4]
L=[(344+zig[i%len(zig)], i*H_/8) for i in range(9)]; R=[(544-zig[(i+3)%len(zig)], i*H_/8) for i in range(9)]
dr.polygon(L+R[::-1],fill=0)
a=np.array(B); m=np.array(mask)
gone=Image.fromarray(((m==0)&(a[:,:,3]>40)).astype(np.uint8)*255).filter(ImageFilter.MaxFilter(9))
edge=(np.array(gone)>0)&(m>0)&(a[:,:,3]>40)
a[edge]=(46,17,1,255); a[:,:,3]=np.where(m==0,0,a[:,:,3])
# 가운데 받침 기둥도 같이 사라진다 (잘린 곳 아래)
save(Image.fromarray(a),'bridge-broken')
# ---- 선로: 침목 사이 가운데에서 가운데까지 잘라 그대로 이어 붙는 타일
save(half(tr.crop((153,0,1790,tr.height))),'track')
