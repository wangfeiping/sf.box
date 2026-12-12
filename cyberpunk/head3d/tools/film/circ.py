from uv import *
import os
N=int(os.environ.get('N','2048'));d=np.load('pt/alb.npz');A=d['out'];Ll=np.load('pt/Lext.npy');G=Ll.shape[0]
light=lambda n:samp(Ll,np.clip((n[:,:2]*.5+.5)*(G-1),0,G-1))
ys,xs,t,b=uvmap(N);X=(V[t]*b[...,None]).sum(1);ss=lambda a,b_,x:(lambda u:u*u*(3-2*u))(np.clip((x-a)/(b_-a),0,1))
CT=np.array([c['t'] for c in J['corr']]);CB=np.array([c['b'] for c in J['corr']]);ids=J['ids'];LN=256;lo=(ys*LN//N)*LN+(xs*LN//N);lq=np.stack([(xs+.5)*LN/N-.5,(ys+.5)*LN/N-.5],1)
def low(val,w,s):
    d=np.bincount(lo,w,LN*LN).reshape(LN,LN);o=np.stack([np.bincount(lo,w*val[:,c],LN*LN).reshape(LN,LN) for c in range(3)],-1);g=lambda a:cv2.GaussianBlur(a.astype(np.float32),(0,0),s);D=g(d);return samp(g(o)/np.maximum(D,1e-6)[...,None],lq),samp(D/(N/LN)**2,lq)[:,0]
fin=A[ys,xs].copy();mk=np.zeros((N,N,3),np.float32);mk[...,2]=.5
base,_=low(fin,np.ones(len(ys)),3.)
for k in ('f06','f00','f20'):
    v=View(k);P=cam((v.X[CT]*CB[...,None]).sum(1),v.v['q'],v.v['f'],v.W,v.H)[:,:2]
    if v.v['man']:t2=np.array([v.v['man'].get(str(m),[np.nan]*3)[:2] for m in ids],float)
    else:t2=np.array([v.v['pts'][m][:2] if m<468 else [np.nan]*2 for m in ids],float);t2[(V[CT[:,0],0]<-1.5)]=np.nan
    D=t2-P;g=~np.isnan(D[:,0])&(np.linalg.norm(D,axis=1)<45);P,D=P[g],D[g];sg=70. if v.v['man'] else 45.;K=np.exp(-((P[:,None]-P[None])**2).sum(-1)/(2*sg*sg));wr=np.linalg.solve(K+np.eye(len(P))*.6,D)
    gw,gh=720//16+2,1280//16+2;gx,gy=np.meshgrid(np.arange(gw)*16.,np.arange(gh)*16.);Q=np.stack([gx.ravel(),gy.ravel()],1);wf=(np.exp(-((Q[:,None]-P[None])**2).sum(-1)/(2*sg*sg))@wr);json.dump(dict(gw=gw,gh=gh,wf=[round(float(x),2) for x in wf.ravel()]),open(f'fit/warp_{k}.json','w'))
    WF=wf.reshape(gh,gw,2).astype(np.float32);xy,n,c,ok=v.look(t,b);xy=xy+samp(WF,xy/16);ok&=(xy>2).all(1)&(xy[:,0]<717)&(xy[:,1]<1277);I=v.grab(xy)
    m=np.fromfile(f'fit/m_{k}.f32',np.float32).reshape(3,1280,720);w,sk,hw=[samp(m[i],xy)[:,0]*ok for i in range(3)]
    a=np.log(np.maximum(I,5e-4))-light(n);s=sk*ss(.02,.06,I.mean(1))*(I[:,0]>I[:,2]*1.15);l1,d1=low(a,s*ss(.1,.5,c)+1e-6,9.);skin=a-l1+base;_h=np.maximum(0,(skin-base).mean(1)-.12)*.8;skin=skin-_h[:,None]
    # hardware was lit by the same lamp, but its facets do not follow the skin: use one broad light level
    hard=np.log(np.maximum(I,5e-4))-np.log(.20);mx=I.max(1);mn=I.min(1)
    col=skin*(1-hw[:,None])+hard*hw[:,None];fin=fin*(1-w[:,None])+col*w[:,None]
    e=enc(I);M,m_=e.max(1),e.min(1);led=ss(.55,.85,M)*ss(.28,.5,(M-m_)/np.maximum(M,1e-3))*(((e[:,2]==M)&(e[:,2]>e[:,0]*1.35))|((e[:,0]==M)&(e[:,0]>e[:,1]*1.6)&(e[:,0]>.75)))
    mk[ys,xs,0]=np.maximum(mk[ys,xs,0],led*w);mk[ys,xs,1]=mk[ys,xs,1]*(1-w)+w*hw;print(k,g.sum(),'texels',(w>.5).sum())
A[ys,xs]=fin;S_=enc(np.clip(np.exp(A),0,1));import lids;S_=lids.fix_skin(S_);l=S_@np.array([.3,.6,.1],np.float32);hp=l-cv2.GaussianBlur(l,(0,0),N/300);mk[...,2]=np.clip(.5+hp*2.4,0,1)
# fine pores that the 720p film cannot show
rng=np.random.default_rng(3);no=cv2.GaussianBlur(rng.normal(size=(N,N)).astype(np.float32),(0,0),N/1300)-cv2.GaussianBlur(rng.normal(size=(N,N)).astype(np.float32),(0,0),N/520)*.0;no/=no.std();mk[...,2]=np.clip(mk[...,2]+no*.035*(1-mk[...,1]),0,1)
out=sys.argv[1];q=[cv2.IMWRITE_JPEG_QUALITY,90,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]
cv2.imwrite(out+'/skin.jpg',np.round(S_[...,::-1]*255).astype(np.uint8),q);q[1]=86;cv2.imwrite(out+'/mask.jpg',np.round(mk[...,::-1]*255).astype(np.uint8),q)
cv2.imwrite('m.png',cv2.resize((S_[...,::-1]*255).astype(np.uint8),(1100,1100),interpolation=cv2.INTER_AREA))

# light table for the page: 48x48 linear rgb, as half-size floats in json
q=cv2.resize(np.exp(Ll),(48,48),interpolation=cv2.INTER_CUBIC);q=cv2.GaussianBlur(q,(0,0),1.2);json.dump([round(float(x),4) for x in q.ravel()],open('fit/light.json','w'))

# where the photographed scalp is covered with hair, per vertex (the side with the clean film is used for both)
al=cv2.GaussianBlur(np.load('pt/alb.npz')['out'],(0,0),N/400).mean(2);cf=np.load('pt/alb.npz')['cf'];uvv=np.full((S,2),-1.);uvv[NF[:,:3].ravel()]=vt[NF[:,3:6].ravel()]
h=np.zeros(S);q=np.stack([uvv[:,0]*N-.5,(1-uvv[:,1])*N-.5],1);l=samp(al.astype(np.float32),np.clip(q,0,N-1))[:,0];c_=samp(cf,np.clip(q,0,N-1))[:,0];Y=V[:S,1];x=np.abs(V[:S,0]);z=V[:S,2]
h=ss(-1.9,-2.7,l)*((Y>7.2)|((x>5.6)&(Y>1.5)));un=uvv[:,0]<0;h[un]=1.;top=(Y>10.6)&(c_<.4);h[top]=1
ear=(x>6.9)&(Y>-2.4)&(Y<3.9)&(z<3.2)&(z>-.6);h[ear]=0;h[(Y<-1)&~un]=0;back=un&(Y<-6.5);h[back]=0
h=np.maximum(h,h[mir]);nb=normals(V[:S],F);hy=h.copy()
import scipy.sparse as sp
E_=np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]);W_=sp.coo_matrix((np.ones(len(E_)*2),(np.r_[E_[:,0],E_[:,1]],np.r_[E_[:,1],E_[:,0]])),shape=(S,S)).tocsr();D_=np.asarray(W_.sum(1)).ravel()
for _ in range(2):h=.5*h+.5*(W_@h)/np.maximum(D_,1)
h[ear]=0;json.dump([round(float(v),3) for v in h],open('fit/scalp.json','w'));print('hair verts',(h>.5).sum())
