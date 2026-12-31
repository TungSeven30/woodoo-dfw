"""Make the studio's wood, stone and floor textures from Woodoo's own door photos.

Usage: python3 scripts/make-studio-textures.py PATH_TO_DOOR_STYLE_PHOTOS
Writes public/textures/studio/*.webp. The photos are not in this repo.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

if len(sys.argv) != 2:
    sys.exit(__doc__)
R = os.path.join(sys.argv[1], "")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "textures", "studio", "")
os.makedirs(OUT, exist_ok=True)
rng=np.random.default_rng(3)
def flat(path,crop,blur):
    im=Image.open(path).convert("RGB").crop(crop); a=np.asarray(im,np.float32)/255
    b=np.asarray(im.filter(ImageFilter.GaussianBlur(blur)),np.float32)/255
    # even out the photo's lighting, keep the wood's own colour
    return np.clip(a/b*b.mean((0,1)),0,1)
def hblend(parts,W,ov):
    # lay strips side by side with a soft join; wraps at the edge
    H=parts[0].shape[0]; acc=np.zeros((H,W,3),np.float32); wt=np.zeros((1,W,1),np.float32)
    x=0
    for p in parts:
        w=p.shape[1]; r=np.minimum(np.arange(w)+1,np.arange(w)[::-1]+1)/ov; m=np.clip(r,0,1)[None,:,None]; m=m*m*(3-2*m)+1e-4
        idx=(np.arange(w)+x)%W; acc[:,idx]+=p*m; wt[:,idx]+=m; x+=w-ov
    return acc/wt
def vwrap(a,ov):
    H=a.shape[0]-ov; m=np.linspace(0,1,ov)[:,None,None]; m=m*m*(3-2*m)
    o=a[:H].copy(); o[:ov]=a[:ov]*m+a[H:H+ov]*(1-m); return o
def build(src,strips,W,H,name,mean,gain,ovx,ovy):
    parts=[]; need=W; n=len(strips)
    w=(W//n)+ovx
    for (k,x,fx,fy) in strips:
        s=src[k]; y=0
        p=s[:, x:x+w]; 
        if fx: p=p[:,::-1]
        if fy: p=p[::-1]
        parts.append(p)
    a=hblend(parts,W,ovx); a=vwrap(a,ovy)
    im=Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8)).resize((1024,1024),Image.LANCZOS)
    a=np.asarray(im,np.float32)/255
    a=a/a.mean((0,1))
    lum=a.mean(2)
    # colour: keep hue shifts, scale contrast, set the mean
    c=np.clip((1+(a-1)*gain)*np.array(mean),0,1)
    Image.fromarray((c*255).astype(np.uint8)).save(OUT+name+".webp",quality=88)
    # pores are darker, rougher and lower than the face
    h=lum-np.asarray(Image.fromarray(np.uint8(np.clip(lum*128,0,255))).filter(ImageFilter.GaussianBlur(12)),np.float32)/128
    return h
def normal(h,name,k):
    dx=(np.roll(h,-1,1)-np.roll(h,1,1))*k; dy=(np.roll(h,-1,0)-np.roll(h,1,0))*k
    n=np.dstack([-dx,dy,np.ones_like(h)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
    Image.fromarray(((n*.5+.5)*255).astype(np.uint8)).save(OUT+name+"_n.webp",quality=86)
hexc=lambda s:np.array([int(s[i:i+2],16) for i in (0,2,4)])/255
oakA=flat(R+"flat_oak.jpg",(90,110,1960,2450),90)
print("oak mean",(oakA.mean((0,1))*255).round())
h=build([oakA],[(0,40,0,0),(0,900,1,0)],1660,1660,"oak",oakA.mean((0,1)),1.0,120,200) if False else None
def go(src,xs,W,H,ovx,ovy,name,mean,gain):
    s=src[:H+ovy]; w=W//len(xs)+ovx
    parts=[ (s[:,x:x+w][:,::-1] if fx else s[:,x:x+w]) for x,fx in xs]
    return build([p for p in parts],[(i,0,0,0) for i in range(len(parts))],W,H,name,mean,gain,ovx,ovy)
h=go(oakA,[(20,0),(780,1)],1800,2000,160,300,"oak",hexc("b48f64"),1.0); normal(h,"oak",2.6)
go(oakA,[(20,0),(780,1)],1800,2000,160,300,"ivory",hexc("d9cbb5"),.62)
wal=flat(R+"flat_classic-walnut.png",(30,40,730,1000),110)
print("walnut mean",(wal.mean((0,1))*255).round())
h=go(wal,[(10,0),(110,1)],1000,800,90,140,"walnut",hexc("7f5439"),1.0); normal(h,"walnut",2.0)
# floor: wide pale oak planks cut from the same grain
def floor(name,mean,gain,tone):
    N=2048; P=8; out=np.zeros((N,N,3),np.float32); pw=N//P
    g=oakA/oakA.mean((0,1)); g=np.asarray(Image.fromarray((np.clip(g*.5,0,1)*255).astype(np.uint8)).resize((900,1700),Image.LANCZOS),np.float32)/127.5
    w2=wal/wal.mean((0,1)); w2=np.asarray(Image.fromarray((np.clip(w2*.5,0,1)*255).astype(np.uint8)).resize((900,1700),Image.LANCZOS),np.float32)/127.5
    for c in range(P):
        off=int(rng.integers(N)); cuts=sorted(rng.choice(np.arange(200,N-200,80),2,replace=False)); 
        if cuts[1]-cuts[0]<500: cuts=[300,1300]
        segs=[(cuts[0],cuts[0]+N)] if c%2 else [(cuts[0],cuts[1]),(cuts[1],cuts[0]+N)]
        for a,b in segs:
            L=b-a; isw=rng.random()<.35; src=(w2 if isw else g); x=int(rng.integers(0,900-pw)); 
            y0=int(rng.integers(0,200)); col=src[(np.abs((np.arange(L)+y0)%(3398)-1699))%1700][:,x:x+pw]
            if rng.random()<.5: col=col[:,::-1]
            lum=col.mean(2,keepdims=True); col=lum*.8+col*.2
            t=1+(rng.random()-.5)*tone; tint=np.array([1,1-(rng.random()-.5)*.01,1-(rng.random()-.5)*.025])
            pl=(1+(col-1)*gain*(.55 if isw else 1.1))*np.array(mean)*t*tint
            pl[:2]*=.72; pl[:, :2]*=.74; pl[:,-1:]*=.86
            out[(np.arange(L)+a+off)%N, c*pw:(c+1)*pw]=pl
    Image.fromarray((np.clip(out,0,1)*255).astype(np.uint8)).resize((1536,1536),Image.LANCZOS).save(OUT+name+".webp",quality=84)
floor("floor-pale",hexc("cdb79a"),.5,.07); floor("floor-honey",hexc("b78c5e"),.6,.09); floor("floor-dark",hexc("5a4232"),.8,.12)
# stone
def noise(N,oct,seed,p=.5):
    r=np.random.default_rng(seed); f=np.fft.fftfreq(N)*N; k=np.sqrt(f[:,None]**2+f[None]**2); k[0,0]=1
    amp=k**(-oct); ph=np.exp(2j*np.pi*r.random((N,N))); n=np.fft.ifft2(ph*amp).real; n-=n.mean(); return n/n.std()
def warp(N,seed,amt,oct=1.9): return noise(N,oct,seed)*amt, noise(N,oct,seed+50)*amt
def stone(name,base,vein,seed,ang,freq,width,strength,cloud,extra=None,N=1536):
    yy,xx=np.mgrid[0:N,0:N]/N
    wx,wy=warp(N,seed,.055)
    a=np.ones((N,N),np.float32)*0
    for i,(k1,k2,wd,st) in enumerate(freq):
        n=noise(N,1.7,seed+7*i+1)
        t=(xx+wx)*k1+(yy+wy)*k2+n*.10
        d=np.abs(((t+.5)%1)-.5)/np.hypot(k1,k2)
        mod=np.clip(.45+.5*noise(N,1.6,seed+90+i),0,1.3)
        core=np.exp(-(d/(wd*(.4+mod)))**1.3); halo=np.exp(-(d/(wd*7))**1.1)*.35
        a+=(core+halo)*st*mod
    a=np.clip(a*strength,0,.92)[...,None]
    c=np.array(base)*(1+cloud*noise(N,1.5,seed+200)[...,None]*.5)*(1+.006*np.random.default_rng(1).standard_normal((N,N,1)))
    c=c*(1-a)+np.array(vein)*a
    Image.fromarray((np.clip(c,0,1)*255).astype(np.uint8)).save(OUT+name+".webp",quality=86)
stone("stone-calacatta",hexc("eeebe6"),hexc("8e8a86"),11,0,[(1,1,.006,1.0),(2,1,.0025,.6),(1,2,.0018,.5)],0,.8,.035)
stone("stone-taj",hexc("e2d8c8"),hexc("b59c7c"),23,0,[(1,2,.012,.7),(2,3,.004,.5)],0,.55,.05)
stone("stone-soapstone",hexc("3b3e3f"),hexc("b9bcba"),31,0,[(1,1,.0016,1.0),(1,2,.001,.6)],0,.55,.10)
# handmade tile, stacked upright: 8 x 3 tiles over 0.60 m x 0.60 m
def tile():
    N=1024; cols,rows=8,3; r=np.random.default_rng(9); w,h=N//cols,N/rows
    yy,xx=np.mgrid[0:N,0:N].astype(np.float32); c=np.floor(xx/w).astype(int); q=np.floor(yy/h).astype(int)
    fx=np.minimum(xx%w,w-xx%w); fy=np.minimum(yy%h,h-yy%h); e=np.minimum(fx,fy)
    tone=(r.random((rows,cols))-.5)*.07; warm=(r.random((rows,cols))-.5)*.025
    n=noise(N,1.8,77)*.008
    col=np.array(hexc("ebe5da"))*(1+tone[q,c]+n)[...,None]; col[...,2]*=(1+warm[q,c])
    g=np.clip((e-1.5)/2.0,0,1)[...,None]; col=col*g+np.array(hexc("cfc7b9"))*(1-g)
    Image.fromarray((np.clip(col,0,1)*255).astype(np.uint8)).save(OUT+"tile.webp",quality=88)
    tx=(r.random((rows,cols))-.5)*.05; ty=(r.random((rows,cols))-.5)*.05
    H=np.clip(e/7,0,1)**.5*3+noise(N,2.2,5)*.5
    dx=(np.roll(H,-1,1)-np.roll(H,1,1))*.45+tx[q,c]; dy=(np.roll(H,-1,0)-np.roll(H,1,0))*.45+ty[q,c]
    nn=np.dstack([-dx,dy,np.ones_like(H)]); nn/=np.linalg.norm(nn,axis=2,keepdims=True)
    Image.fromarray(((nn*.5+.5)*255).astype(np.uint8)).save(OUT+"tile_n.webp",quality=88)
tile()
# what stands outside the windows: sky, soft trees, a bright terrace, far out of focus
def garden():
    W,H=1024,768; r=np.random.default_rng(4); yy=np.linspace(0,1,H)[:,None]; N=1024
    n=noise(N,1.5,8)[:H,:W]; m=noise(N,1.1,12)[:H,:W]
    sky=np.array(hexc("dfeaf5"))[None,None]*(1-yy[...,None])+np.array(hexc("f6f4ee"))[None,None]*yy[...,None]
    line=.42+.06*n[300][None,:]; t=1/(1+np.exp(-(yy-line-.05*n)*30))
    green=np.array(hexc("93a57c"))[None,None]*(1+.22*m+.12*n)[...,None]
    g2=1/(1+np.exp(-(yy-.78)*24)); terr=np.array(hexc("e9dfcd"))[None,None]*np.ones((H,W,1))
    a=sky*(1-t[...,None])+green*t[...,None]; a=a*(1-g2[...,None])+terr*g2[...,None]
    Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(9)).resize((512,384)).save(OUT+"outside.webp",quality=82)
garden()
