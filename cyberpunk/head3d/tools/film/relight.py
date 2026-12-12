from uv import *
import scipy.sparse as sp, scipy.sparse.linalg as sl
sk=lin(cv2.imread('app/assets/skin.jpg')[...,::-1].astype(np.float32)/255);ys,xs,t,b=uvmap(512);q=np.stack([(xs+.5)*sk.shape[1]/512-.5,(ys+.5)*sk.shape[0]/512-.5],1);AL=samp(cv2.GaussianBlur(sk,(0,0),2),q)
H=json.load(open('fit/head.json'));a=H['arrays']['ao'];ao=np.frombuffer(open('fit/head.bin','rb').read(),np.uint8,a['n'],a['o']).astype(float)/255
ss=lambda a,b_,x:(lambda u:u*u*(3-2*u))(np.clip((x-a)/(b_-a),0,1))
occ=ss(0,.55,(ao[t]*b).sum(1));X=(V[t]*b[...,None]).sum(1);fm=np.load('pt/fm.npy');fq=samp(fm.astype(np.float32),q*256/sk.shape[0])[:,0]
G=48;ob=[]
for k in VW:
    if k[0]!='v':continue
    v=View(k);xy,n,c,ok=v.look(t,b);I=v.grab(xy,cv2.GaussianBlur(v.im,(0,0),1.5));w=ok*ss(.05,.4,c)*(fq<.3)*(X[:,1]<9)*(X[:,1]>-11)*(AL.mean(1)>.1)*(occ>.8)*(np.abs(X[:,0])<7.3);i=w>.01;ob.append((n[i],I[i],(AL*occ[:,None])[i],w[i]))
n,I,A,w=[np.concatenate([o[j] for o in ob]) for j in range(4)];print(len(n))
g=np.clip((n[:,:2]*.5+.5)*(G-1),0,G-1.001);i=g.astype(int);f=g-i;r=np.arange(len(n));c=[];vv=[]
for dx in (0,1):
    for dy in (0,1):c.append((i[:,1]+dy)*G+i[:,0]+dx);vv.append((f[:,0] if dx else 1-f[:,0])*(f[:,1] if dy else 1-f[:,1]))
M=sp.csr_matrix((np.concatenate(vv),(np.tile(r,4),np.concatenate(c))),shape=(len(n),G*G))
D1=sp.diags([1.,-2.,1.],[-1,0,1],shape=(G,G)).tolil();D1[0]=0;D1[-1]=0;D1=D1.tocsr();D2=sp.vstack([sp.kron(sp.eye(G),D1),sp.kron(D1,sp.eye(G))]);R=D2.T@D2
L=np.zeros((G*G,3))
for ch in range(3):
    ww=w.copy()
    for it in range(8):
        B_=sp.diags(A[:,ch]*np.sqrt(ww))@M;h=(B_.T@B_);x=sl.spsolve((h+float(h.diagonal().mean())*40*R+1e-5*h.diagonal().mean()*sp.eye(G*G)).tocsc(),B_.T@(I[:,ch]*np.sqrt(ww)));e=np.abs(A[:,ch]*(M@x)-I[:,ch]);ww=w/(1+(e/.05)**2)
    L[:,ch]=np.maximum(x,.002);print(ch,'err',np.median(e).round(4),'mean I',I[:,ch].mean().round(3))
Lm=L.reshape(G,G,3).astype(np.float32)
yy,xx=np.mgrid[0:G,0:G].astype(np.float32)/(G-1)*2-1;rr=np.sqrt(xx**2+yy**2);k_=np.minimum(1,.86/np.maximum(rr,1e-6));Lm=cv2.remap(Lm,((xx*k_*.5+.5)*(G-1)),((yy*k_*.5+.5)*(G-1)),cv2.INTER_LINEAR);Lm=cv2.GaussianBlur(Lm,(0,0),1.2)
rim=ss(.80,1.,xx)*ss(-.75,-.2,yy)*ss(.75,.2,yy);Lm+=rim[...,None]*np.array([.02,.16,.30],np.float32)
json.dump([round(float(x),4) for x in Lm.ravel()],open('fit/light.json','w'));H['light']=json.load(open('fit/light.json'));json.dump(H,open('fit/head.json','w'))
cv2.imwrite('mL.png',cv2.resize((enc(np.clip(Lm[::-1]/Lm.max(),0,1))[...,::-1]*255).astype(np.uint8),(500,500),interpolation=cv2.INTER_CUBIC));print(Lm.max())
