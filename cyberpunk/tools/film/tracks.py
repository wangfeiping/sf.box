from common import *
V=np.fromfile('fit/id_old.bin',np.float32).reshape(-1,3)[:S]
F0,F1=134,240
def key(i): # initial pose for 1-based frame i, interpolated between the fitted 4fps frames
    ks=[('f22',133),('f25',151),('f26',157),('f27',163),('f28',169),('f30',181),('f32',193),('f34',205),('f37',223),('f39',235)]
    return np.array([np.interp(i,[k[1] for k in ks],[views[k[0]]['q'][c] for k in ks]) for c in range(6)])
def load(i):
    g=cv2.cvtColor(cv2.imread(f'fr/{i:03d}.png'),cv2.COLOR_BGR2GRAY).astype(np.float32)/255
    l=np.log(g+.03);m=cv2.GaussianBlur(l,(0,0),18);d=l-m;s=np.sqrt(cv2.GaussianBlur(d*d,(0,0),25)+.0012);return np.clip(d/s*38+128,0,255).astype(np.uint8)
ims={i:load(i) for i in range(F0,F1+1)}
dis=cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM);dis.setFinestScale(0);dis.setVariationalRefinementIterations(8)
fw={};bw={}
for i in range(F0,F1):
    fw[i]=dis.calc(ims[i],ims[i+1],None);bw[i+1]=dis.calc(ims[i+1],ims[i],None)
print('flow ok',flush=True)
N=normals(V,T[:,:3]);f=1.8*1280
samp=lambda F,p:np.stack([cv2.remap(F[...,c],p[:,0].astype(np.float32).reshape(-1,1),p[:,1].astype(np.float32).reshape(-1,1),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).ravel() for c in range(2)],1)
tr=[]
for k in range(F0,F1+1,8):
    P=cam(V,key(k),f);I,_=zbuf(P,T[:,:3],720,1280)
    ys,xs=np.mgrid[8:1272:9,8:712:9];xs=xs.ravel();ys=ys.ravel();t=I[ys,xs];ok=(t>=0)&(T[np.maximum(t,0),6]==0);xs,ys,t=xs[ok],ys[ok],t[ok]
    rgb=cv2.GaussianBlur(cv2.imread(f'fr/{k:03d}.png'),(0,0),3)[ys,xs].astype(float);lum=rgb.mean(1);ok=lum>14;xs,ys,t=xs[ok],ys[ok],t[ok]
    X0=V[T[t,:3]].mean(1);p0=np.stack([xs,ys],1).astype(float);n=len(p0)
    obs=np.full((n,F1-F0+1,2),np.nan);obs[:,k-F0]=p0
    for D,fl,bk in ((1,fw,bw),(-1,bw,fw)):
        p=p0.copy();al=np.ones(n,bool);i=k
        while F0<=i+D<=F1 and al.any():
            q=p+samp(fl[i],p);b=q+samp(bk[i+D],q);al&=(np.linalg.norm(b-p,axis=1)<.8)&(q>6).all(1)&(q[:,0]<713)&(q[:,1]<1273);p=q;i+=D;obs[al,i-F0]=p[al]
    L=(~np.isnan(obs[...,0])).sum(1);g=L>=14;tr.append((X0[g],obs[g],t[g]));print(k,n,g.sum(),np.median(L),flush=True)
np.savez('pt/tracks.npz',X=np.concatenate([a[0] for a in tr]),obs=np.concatenate([a[1] for a in tr]).astype(np.float32),tri=np.concatenate([a[2] for a in tr]),F0=F0,key=np.array([key(i) for i in range(F0,F1+1)]))
