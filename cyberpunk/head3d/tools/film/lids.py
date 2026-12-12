"""Upper eyelids: the film only shows them half closed, so the projected texture is a patchwork of
creases, lashes and light spill.  Replace it by smooth skin grown from around the eye."""
from uv import *
LID={'R':([33,246,161,160,159,158,157,173,133],[46,53,52,65,55]),'L':([263,466,388,387,386,385,384,398,362],[276,283,282,295,285])}
LOW={'R':[33,7,163,144,145,153,154,155,133],'L':[263,249,390,373,374,380,381,382,362]}
_ct={i:(np.array(c['t']),np.array(c['b'])) for i,c in zip(J['ids'],J['corr'])}
_rows={}
for _r in NF:
    for _k in range(3):_rows.setdefault(int(_r[_k]),vt[_r[3+_k]])
def uv_of(i):
    t,b=_ct[i];p=[_rows.get(int(x)) for x in t]
    if any(x is None for x in p):p=[_rows[int(t[b.argmax()])]]*3
    q=(np.array(p)*b[:,None]).sum(0);return np.array([q[0],1-q[1]])
def masks(n):
    """lid: between the lashes and the brow; slit: the opening and its rims; h: 0 at the lashes, 1 at the brow"""
    lid=np.zeros((n,n),np.float32);slit=lid.copy();hh=lid.copy()
    for s in 'RL':
        up=np.array([uv_of(i) for i in LID[s][0] if i in _ct]);br=np.array([uv_of(i) for i in LID[s][1] if i in _ct]);lo=np.array([uv_of(i) for i in LOW[s] if i in _ct])
        sg=-1 if s=='R' else 1
        w=abs(up[0,0]-up[-1,0]);out=up[0]+[sg*.30*w,-.02*w];inn=up[-1]+[-sg*.10*w,-.08*w]
        brl=br+[0,.012];poly=np.concatenate([[out],up,[inn],brl[::-1]]);m=np.zeros((n,n),np.uint8);cv2.fillPoly(m,[(poly*n*16).round().astype(np.int32)],1,cv2.LINE_8,4);lid=np.maximum(lid,m)
        e=np.concatenate([up,lo[::-1]]);m=np.zeros((n,n),np.uint8);cv2.fillPoly(m,[(e*n*16).round().astype(np.int32)],1,cv2.LINE_8,4);slit=np.maximum(slit,m)
        o=np.argsort(up[:,0]);x=(np.arange(n)+.5)/n;yu=np.interp(x,up[o,0],up[o,1]);o=np.argsort(br[:,0]);yb=np.interp(x,brl[o,0],brl[o,1]);y=((np.arange(n)+.5)/n)[:,None];h=np.clip((yu[None]-y)/np.maximum(yu-yb,1e-3)[None],0,1)
        side=(x<.5) if up[:,0].mean()<.5 else (x>=.5);hh[:,side]=h[:,side]
    return lid,slit,hh
def fill(c,w):
    n=c.shape[0]
    if n<=2:return (c*w[...,None]).sum((0,1),keepdims=True)/np.maximum(w.sum(),1e-6)*np.ones_like(c)
    c2=cv2.resize(c*w[...,None],(n//2,n//2),interpolation=cv2.INTER_AREA);w2=cv2.resize(w,(n//2,n//2),interpolation=cv2.INTER_AREA);f=fill(c2/np.maximum(w2,1e-8)[...,None],np.minimum(1,w2*4));f=cv2.resize(f,(n,n),interpolation=cv2.INTER_LINEAR);return c*w[...,None]+f*(1-w[...,None])
_ss=lambda a,b,x:(lambda u:u*u*(3-2*u))(np.clip((x-a)/(b-a),0,1))
def fix_skin(S,rng=np.random.default_rng(5)):
    """S: srgb atlas, 0..1"""
    N=S.shape[0];k=N/2048;S=S.astype(np.float32).copy();g=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s*k)
    R=lambda x0,y0,x1,y1:(slice(int(y0*k),int(y1*k)),slice(int(x0*k),int(x1*k)))
    # strands of hair over the outer end of her right brow: the other side is clean
    m=np.zeros((N,N),np.float32);m[R(492,380,612,598)]=1;m=g(m,9)[...,None];S=S*(1-m)+S[:,::-1]*m
    r=R(490,560,700,830);a=(S[r]*255).round().astype(np.uint8);bh=cv2.morphologyEx(a.mean(2).astype(np.uint8),cv2.MORPH_BLACKHAT,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(13,13)))
    yy,xx=np.mgrid[:a.shape[0],:a.shape[1]];ln=((bh>9)&(xx<150*k-.0*yy)&~((xx>110*k)&(yy<115*k))).astype(np.uint8);n_,lb,st,_=cv2.connectedComponentsWithStats(ln);keep=np.isin(lb,[i for i in range(1,n_) if max(st[i,2],st[i,3])>26*k]);ln=cv2.dilate(keep.astype(np.uint8),np.ones((5,5),np.uint8))
    S[r]=np.where(ln[...,None]>0,cv2.inpaint(a,ln,5,cv2.INPAINT_TELEA).astype(np.float32)/255,S[r])
    # a stray bright tile on the forehead
    m=np.zeros((N,N),np.float32);m[R(806,352,860,402)]=1;m=g(m,5);S=S*(1-m[...,None])+fill(S,1-(m>.02).astype(np.float32))*m[...,None]
    # lids
    lid,slit,h=masks(N);ker=lambda d:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(int(d*k)|1,)*2)
    core=np.maximum(lid,cv2.dilate(slit,ker(17)));lum=S.mean(2)
    hole=cv2.dilate(core,ker(61));box=cv2.dilate(hole,ker(91));w=((hole<.5)&(box>0)).astype(np.float32)*_ss(.47,.55,g(lum,2));w=np.maximum(w,1e-4*(box<1))
    base=g(fill(S,w),16)
    t=1-_ss(0,.75,h);t=np.where(lid>0,t,1.)*cv2.dilate(core,ker(21));t=g(t,7)[...,None];base=base*(1-t*(1-np.array([.83,.80,.80],np.float32)))
    sl=g(cv2.dilate(slit,ker(9)),3)[...,None];base=base*(1-sl*(1-np.array([.90,.87,.86],np.float32)))
    hc=creases(N);cr=np.exp(-(hc/np.where(hc>0,15*k,4*k))**2)*(lid>0);cr=g(cr,2.5)*g(cv2.erode(lid,ker(31)),12);base=base*(1-cr[...,None]*np.array([.20,.22,.21],np.float32))
    no=g(rng.normal(size=(N,N)),1.3);no/=no.std();n2=g(rng.normal(size=(N,N)),9);n2/=n2.std();base=base*(1+(no*.010+n2*.012)[...,None])
    brow=_ss(.55,.95,h)*_ss(.03,.12,base.mean(2)-g(lum,2))*(lid>0)
    a=g(cv2.dilate(core,ker(19)),9)*(1-g(brow,3));a=a[...,None]
    return S*(1-a)+base*a
def fix_tone(o):
    """o: 7 x M x M x 3 log ratios; around the eyes keep only what the neighbourhood agrees on"""
    M=o.shape[1];lid,slit,_=masks(512);m=cv2.dilate(np.maximum(lid,cv2.dilate(slit,np.ones((9,9)))),np.ones((9,9)));m=cv2.resize(m,(M,M),interpolation=cv2.INTER_AREA);hole=cv2.dilate((m>.05).astype(np.float32),np.ones((3,3)));al=cv2.GaussianBlur(hole,(0,0),1.1)[...,None];r=[]
    for t in o:
        f=cv2.GaussianBlur(fill(cv2.GaussianBlur(t.astype(np.float32),(0,0),1.5),1-hole),(0,0),3.5);l=f.mean(2,keepdims=True);f=np.clip(l,-.5,.25)+np.clip((f-l)*.5,-.08,.08);r.append(t*(1-al)+f*al)
    return np.stack(r)

def creases(n):
    """signed height, in texels, over a smooth fold line that follows the upper lashes"""
    o=np.full((n,n),1e3,np.float32);y=np.arange(n)[:,None]
    for s in 'RL':
        up=np.array([uv_of(i) for i in LID[s][0] if i in _ct])*n;x0,x1=sorted((up[0,0],up[-1,0]));w=x1-x0;p=np.polyfit((up[:,0]-x0)/w,up[:,1],2);xs_=np.arange(int(x0-.3*w),int(x1+.12*w));u=(xs_-x0)/w
        o[:,xs_]=np.polyval(p,np.clip(u,-.1,1.05))[None]-.145*w*(.75+.25*np.sin(np.pi*np.clip(u,0,1)))[None]-y
    return o
# ---- brows and lid detail from one sharp frame: averaging many frames blurs the hairs
BROW_VIEW='v184'
def _region(n):
    """her left side: smooth mask over brow and lid, and over the brow alone"""
    k=n/2048;m=np.zeros((n,n),np.uint8);P=lambda q:(np.array(q,float)*k*16).round().astype(np.int32)
    cv2.fillPoly(m,[P([(1048,420),(1110,372),(1240,352),(1360,340),(1480,362),(1560,420),(1580,480),(1500,545),(1430,588),(1225,592),(1200,570),(1110,500)])],1,cv2.LINE_8,4)
    b=np.zeros((n,n),np.uint8);cv2.fillPoly(b,[P([(1050,400),(1150,372),(1330,352),(1440,370),(1560,425),(1556,446),(1440,444),(1330,462),(1120,476),(1060,474)])],1,cv2.LINE_8,4)
    return m.astype(np.float32),b.astype(np.float32)
def _mirror(n,ys,xs,t,b):
    key={tuple(sorted(r)):j for j,r in enumerate(NF[:,:3].tolist())};q=np.zeros((len(t),2),np.float32);tl,inv=np.unique(t,axis=0,return_inverse=True);u=np.zeros((len(tl),3,2),np.float32);good=np.zeros(len(tl),bool)
    for i,tr in enumerate(tl):
        m=[int(mir[x]) for x in tr];j=key.get(tuple(sorted(m)))
        if j is None:continue
        L=list(NF[j,:3]);good[i]=True
        for c,x in enumerate(m):u[i,c]=vt[NF[j,3+L.index(x)]]
    inv=inv.ravel();p=(u[inv]*b[...,None]).sum(1);return np.stack([p[:,0]*n-.5,(1-p[:,1])*n-.5],1),good[inv]
def brow_detail(n):
    """log ratio of the frame to its own soft shading, on both sides, and the masks for it"""
    k=n/2048;ys,xs,t,b=uvmap(n);reg,bro=_region(n);g=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s*k)
    s=(xs>980*k)&(xs<1680*k)&(ys>260*k)&(ys<700*k);v=View(BROW_VIEW);xy,_,c,ok=v.look(t[s],b[s]);I=np.zeros((n,n,3),np.float32);vis=np.zeros((n,n),np.float32);I[ys[s],xs[s]]=np.log(np.maximum(v.grab(xy),1e-3));vis[ys[s],xs[s]]=ok
    vis=cv2.erode(vis,np.ones((5,5)));lum=I.mean(2);w=vis*(1-cv2.dilate(bro,np.ones((9,9))))
    def soft(w,s):
        d=g(w,s);return g(I*w[...,None],s)/np.maximum(d,1e-4)[...,None],d
    S1,d=soft(w,22)
    for _ in range(3):S1,d=soft(w*np.exp(-np.maximum(0,S1.mean(2)-lum)/.12),22)
    S1=fill(S1,np.clip(d*4,0,1));D=I-S1;D=D.mean(2,keepdims=True)*.85+D*.15
    e=g(vis,3);e=np.clip(e*2-1,0,1);D=np.clip(D,-5,.3);bw=g(bro,5)[...,None];e=e[...,None]
    Dl=g(D*e,9)/np.maximum(g(e[...,0],9),.05)[...,None];Dh=D-Dl                      # tone of the brow, and the hairs
    D=bw*(-2.25*np.tanh(-np.minimum(Dl,0)/2.25)+np.clip(Dh,-1.2,.9)*1.15)+(1-bw)*(np.clip(Dl,-.6,.03)*.22+np.clip(g(Dh,1.2),-.9,.10)*.80);D=np.minimum(D,.10)*e
    al=g(cv2.erode(reg,np.ones((15,15))),9);bm=g(bro,6);D*=g(reg,7)[...,None]
    q,good=_mirror(n,ys,xs,t,b);of=np.zeros((n,n,2),np.float32);ow=np.zeros((n,n),np.float32);of[ys[good],xs[good]]=q[good]-np.stack([n-1-xs[good],ys[good]],1);ow[ys[good],xs[good]]=1
    far=np.abs(of).max(2)>60*k;ow[far]=0;of[far]=0;of=fill(of,ow)                     # quads split the other way have no twin: interpolate
    of=cv2.blur(of,(5,5));q=of[ys,xs]+np.stack([n-1-xs,ys],1);r=xs<1000*k;pack=np.dstack([D,al,bm]);o=pack.copy();o[ys[r],xs[r]]=samp(pack,q[r]);return o[...,:3],o[...,3],o[...,4]
_fix0=fix_skin
def fix_skin(S,rng=np.random.default_rng(6)):
    S=_fix0(S);n=S.shape[0];k=n/2048;g=lambda a,s:cv2.GaussianBlur(a.astype(np.float32),(0,0),s*k);D,al,bm=brow_detail(n);lid,slit,h=masks(n)
    # clean skin under the brows, grown from the forehead and the lid
    bad=cv2.dilate((bm>.08).astype(np.float32),np.ones((31,31)));box=cv2.dilate(bad,np.ones((151,151)));w=(1-bad)*box*_ss(.46,.54,g(S.mean(2),3))+1e-5
    skin=g(fill(S,w),12);no=g(rng.normal(size=(n,n)),1.3);no/=no.std();skin*=(1+no*.010)[...,None]
    a=g(bad,7)[...,None];lin_=lin(np.clip(S*(1-a)+skin*a,0,1));lin_=lin_*np.exp(D)
    # root of the upper lashes
    ln=np.zeros((n,n),np.float32)
    for s in 'RL':
        up=np.array([uv_of(i) for i in LID[s][0] if i in _ct])*n;x0,x1=up[0,0],up[-1,0];p=np.polyfit(up[:,0],up[:,1],2);x=np.linspace(x0-(x1-x0)*.06,x1-(x1-x0)*.06,40);cv2.polylines(ln,[(np.stack([x,np.polyval(p,x)-1.5*k],1)*16).round().astype(np.int32)],False,1.,int(9*k),cv2.LINE_AA,4)
    lin_=lin_*(1-np.clip(g(ln,3.5)*.95,0,1)[...,None]*np.array([.72,.78,.78],np.float32))
    return enc(lin_).astype(np.float32)
_tone0=fix_tone
def fix_tone(o):
    """the brows as well: what is left there is mismatch, not light"""
    o=_tone0(o);M=o.shape[1];_,_,bm=brow_detail(1024);m=cv2.resize(cv2.dilate((bm>.05).astype(np.float32),np.ones((25,25))),(M,M),interpolation=cv2.INTER_AREA);hole=(m>.05).astype(np.float32);al=cv2.GaussianBlur(hole,(0,0),1.2)[...,None];r=[]
    for t in o:
        f=cv2.GaussianBlur(fill(t.astype(np.float32),1-hole),(0,0),3);r.append(t*(1-al)+f*al)
    return np.stack(r)
