from uv import *
ks=['v134','v152','v164','v176','v192','v208','v238'];M=128
ss=lambda a,b_,x:(lambda u:u*u*(3-2*u))(np.clip((x-a)/(b_-a),0,1))
def ang(k):
    c=View.__new__(View);q=VW[k]['q'];R=R3(*q[:3]);cen=-R.T@np.array([q[3],q[4],-np.exp(q[5])])-np.array([0,-5,0]);return -np.arctan2(cen[0],cen[2])
if sys.argv[1]=='init':
    json.dump([round(float(ang(k)),4) for k in ks],open('fit/angles.json','w'));cv2.imwrite('app/assets/tone.jpg',np.full((M,M*len(ks),3),128,np.uint8));print(open('fit/angles.json').read());sys.exit()
def pushpull(c,w):
    n=c.shape[0]
    if n<=2:return (c*w[...,None]).sum((0,1),keepdims=True)/np.maximum(w.sum(),1e-6)*np.ones_like(c)
    c2=cv2.resize(c*w[...,None],(n//2,n//2),interpolation=cv2.INTER_AREA);w2=cv2.resize(w,(n//2,n//2),interpolation=cv2.INTER_AREA);f=pushpull(c2/np.maximum(w2,1e-8)[...,None],np.minimum(1,w2*4));f=cv2.resize(f,(n,n),interpolation=cv2.INTER_LINEAR);return c*w[...,None]+f*(1-w[...,None])
NN=512;ys,xs,t,b=uvmap(NN);X=(V[t]*b[...,None]).sum(1);lq=np.stack([(xs+.5)*256/NN-.5,(ys+.5)*256/NN-.5],1)
mk=cv2.resize(cv2.imread('app/assets/mask.jpg')[...,1].astype(np.float32)/255,(NN,NN),interpolation=cv2.INTER_AREA)
fmE=np.zeros((256,256),np.uint8)
for E in ([362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382],[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7]):
    CT_=[J['corr'][J['ids'].index(i)] for i in E if i in J['ids']];p=[]
    for c_ in CT_:
        vv=c_['t'][int(np.argmax(c_['b']))];j_=np.where((NF[:,:3]==vv).any(1))[0][0];u_=vt[NF[j_,3+list(NF[j_,:3]).index(vv)]];p.append([u_[0]*256,(1-u_[1])*256])
    cv2.fillConvexPoly(fmE,cv2.convexHull(np.array(p,np.float32)).round().astype(np.int32),1)
fmE=cv2.dilate(fmE,np.ones((7,7),np.uint8));lidz=fmE[np.clip(lq[:,1].round().astype(int),0,255),np.clip(lq[:,0].round().astype(int),0,255)]>0
circ=cv2.dilate((mk>.15).astype(np.uint8),np.ones((15,15)))[ys,xs]>0
VB=json.load(open('fit/vb.json'));o=[];prev=np.load('pt/tone.npy') if sys.argv[1]=='again' else None
for k in ks:
    v=View(k);xy,n,c,ok=v.look(t,b);R=lin(cv2.imread(f'bare_{k}.png')[...,::-1].astype(np.float32)/255).astype(np.float32);s=R.shape[0]/v.H
    I=v.grab(xy,cv2.GaussianBlur(v.im,(0,0),1.5));r=samp(cv2.GaussianBlur(R,(0,0),1.5*s),xy*s);w=ok*ss(.06,.3,c)*(~circ)*(X[:,1]>-10.5)
    pts=VB.get(k[1:],{}).get('pts')
    em=np.ones((v.H,v.W),np.float32)
    if pts and k not in('v134',):
        for E in ([362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382],[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7]):cv2.fillPoly(em,[np.array([pts[i][:2] for i in E]).round().astype(np.int32)],0)
    else:
        pass
    w=w*samp(cv2.erode(em,np.ones((13,13))),xy)[:,0];eyed=np.min(np.linalg.norm((X[:,None]-np.array([V[21451:22221].mean(0),V[23021:23791].mean(0)]))*[1,1.1,.3],axis=2),1)
    if k in('v134','v152'):w=w*(eyed>1.9)
    d=np.log(np.maximum(I,.0012))-np.log(np.maximum(r/1.38,.0012));strand=((X[:,0]<-3.8)&(X[:,1]>.5))|((X[:,0]<-4.6)&(I.mean(1)<.02))|((X[:,0]<-1.8)&(X[:,1]>5.6)&(X[:,0]+ (X[:,1]-5.6)*.35<-2.2));w=w*~strand*~lidz
    im=np.zeros((NN,NN,3),np.float32);ww=np.zeros((NN,NN),np.float32);im[ys,xs]=np.clip(d,-1.45,1.45);ww[ys,xs]=w
    a=cv2.GaussianBlur(im*ww[...,None],(0,0),3.5);q=cv2.GaussianBlur(ww,(0,0),3.5);im=a/np.maximum(q,1e-5)[...,None];im=cv2.resize(im,(M,M),interpolation=cv2.INTER_AREA);q=cv2.resize(q,(M,M),interpolation=cv2.INTER_AREA)
    im=pushpull(im.astype(np.float32),ss(.03,.3,q).astype(np.float32));im=np.clip(im+(prev[ks.index(k)] if prev is not None else 0),-1.49,1.49);o.append(im);print(k,np.abs(d[w>.3]).mean().round(3))
import lids;o=list(lids.fix_tone(np.stack(o)));np.save('pt/tone.npy',np.stack(o));S_=np.clip(np.hstack(o)/3+.5,0,1);cv2.imwrite('app/assets/tone.jpg',(S_[...,::-1]*255).round().astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,95,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
