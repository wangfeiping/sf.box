from uv import *
import scipy.sparse as sp
ys,xs,t,b=uvmap(512);rng=np.random.default_rng(0)
ks=[k for k in VW if k[0]=='v'];G=28;obs=[]
for k in ks:
    v=View(k);xy,n,c,ok=v.look(t,b);im=cv2.GaussianBlur(v.im,(0,0),1.5);I=v.grab(xy,im);ok&=(c>.2)&(I.mean(1)>.0025);i=np.where(ok)[0];obs.append((i,n[i],I[i],c[i]))
ti=np.concatenate([o[0] for o in obs]);n=np.concatenate([o[1] for o in obs]);I=np.log(np.maximum(np.concatenate([o[2] for o in obs]),1e-4));w0=np.concatenate([o[3] for o in obs])
# drop the eyeballs' surroundings and dark hair: unreliable for the light
X=(V[t]*b[...,None]).sum(1);med=np.full(len(t),-9.);cnt=np.bincount(ti,minlength=len(t))
m=np.zeros(len(t));np.add.at(m,ti,I.mean(1));m=m/np.maximum(cnt,1)
good=(cnt>=4)&(m>-4.2)&(X[:,1]<9.5);print('texels',good.sum(),'obs',good[ti].sum())
s=good[ti];ti,n,I,w0=ti[s],n[s],I[s],w0[s]
def rowsL(n):
    g=(n[:,:2]*.5+.5)*(G-1);g=np.clip(g,0,G-1.001);i=g.astype(int);f=g-i;r=np.arange(len(n));c=[];v=[]
    for dx in (0,1):
        for dy in (0,1):c.append((i[:,1]+dy)*G+i[:,0]+dx);v.append((f[:,0] if dx else 1-f[:,0])*(f[:,1] if dy else 1-f[:,1]))
    return sp.csr_matrix((np.concatenate(v),(np.tile(r,4),np.concatenate(c))),shape=(len(n),G*G))
A_=rowsL(n);D1=sp.diags([1,-2,1],[-1,0,1],shape=(G,G)).tolil();D1[0]=0;D1[-1]=0;D1=D1.tocsr();D2=sp.vstack([sp.kron(sp.eye(G),D1),sp.kron(D1,sp.eye(G))])
N=len(t);L=np.zeros((G*G,3));A=np.zeros((N,3));w=w0.copy()
for it in range(40):
    r=I-A_@L;den=np.bincount(ti,w,N)+.02
    for c in range(3):A[:,c]=(np.bincount(ti,w*r[:,c],N)+.02*np.average(r[:,c],weights=w))/den
    q=I-A[ti];M=A_.T@sp.diags(w)@A_;H=(M+25.*D2.T@D2*(len(ti)/6e5)+1e-3*sp.eye(G*G)).tocsc()
    import scipy.sparse.linalg as sl
    L=sl.spsolve(H,A_.T@(q*w[:,None]));e=np.abs(I-A_@L-A[ti]).mean(1);w=w0/(1+(e/.18)**2)
    if it%10==9:print(it,'residual',np.median(e).round(3),np.percentile(e,90).round(3))
# scale: mean skin albedo fixed
mu=np.array([np.average(A[good,c]) for c in range(3)]);tgt=np.log(lin(np.array([.80,.635,.565])));A+=tgt-mu;L-=tgt-mu
Lm=np.exp(L).reshape(G,G,3);np.save('pt/L.npy',Lm)
print('L range',Lm.reshape(-1,3).min(0),Lm.reshape(-1,3).max(0))
yy,xx=np.mgrid[0:G,0:G]/(G-1)*2-1;disk=(xx**2+yy**2<1)[...,None]
im=cv2.resize((enc(np.clip(Lm*disk/Lm[disk[...,0]].max(),0,1))[::-1]*255).astype(np.uint8)[...,::-1],(512,512),interpolation=cv2.INTER_CUBIC)
a=np.zeros((512,512,3),np.uint8);a[ys,xs]=np.where(good[:,None],enc(np.clip(np.exp(A),0,1))*255,0)[:,::-1];cv2.imwrite('m.png',np.hstack([im,a]))
np.savez('pt/A.npz',A=A,good=good,n=N)
