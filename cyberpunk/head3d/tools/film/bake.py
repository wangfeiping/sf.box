from uv import *
import os
N=int(os.environ.get('N','2048'));LN=256;lm=np.load('pt/L.npy')
# light table extended over the rim so that lookups stay inside
G=lm.shape[0];Ll=np.log(lm).astype(np.float32);yy,xx=np.mgrid[0:G,0:G]/(G-1)*2-1;rr=np.sqrt(xx**2+yy**2);k=np.minimum(1,.93/np.maximum(rr,1e-6));Ll=cv2.remap(Ll,((xx*k*.5+.5)*(G-1)).astype(np.float32),((yy*k*.5+.5)*(G-1)).astype(np.float32),cv2.INTER_LINEAR)
Ll=cv2.GaussianBlur(Ll,(0,0),.7);np.save('pt/Lext.npy',Ll)
def light(n):
    q=np.clip((n[:,:2]*.5+.5)*(G-1),0,G-1);return samp(Ll,q)
ys,xs,t,b=uvmap(N);M=len(t);X=(V[t]*b[...,None]).sum(1);print('texels',M,flush=True);lo=(ys*LN//N)*LN+(xs*LN//N)
ss=lambda a,b_,x:(lambda u:u*u*(3-2*u))(np.clip((x-a)/(b_-a),0,1))
EL=[362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382];ER=[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7]
def low(val,w,s):
    """normalised blur in the atlas"""
    d=np.bincount(lo,w,LN*LN).reshape(LN,LN);o=np.stack([np.bincount(lo,w*val[:,c],LN*LN).reshape(LN,LN) for c in range(3)],-1)
    g=lambda a:cv2.GaussianBlur(a.astype(np.float32),(0,0),s);D=g(d);O=g(o)/np.maximum(D,1e-6)[...,None];q=np.stack([(xs+.5)*LN/N-.5,(ys+.5)*LN/N-.5],1);return samp(O,q),samp(D/(N/LN)**2,q)[:,0]
def eyemask(v,xy,pts,grow):
    m=np.ones((v.H,v.W),np.float32)
    for E in (EL,ER):
        p=np.array([pts[i][:2] for i in E],np.float32);c=p.mean(0);cv2.fillPoly(m,[np.round(c+(p-c)*1.0).astype(np.int32)],0)
    m=cv2.erode(m,np.ones((grow,grow),np.uint8));return samp(cv2.GaussianBlur(m,(0,0),2),xy)[:,0]
eyeC=np.array([V[21451:22221].mean(0),V[23021:23791].mean(0)]);de=np.linalg.norm((X-eyeC[(X[:,0]<0).astype(int)])*[1,1.25,.3],axis=1)
if not os.environ.get('SK'):
    CLOSED=('v134','v140','v146')
    VB=json.load(open('fit/vb.json'))
    names_=[k for k in VW if k[0]=='v' and k not in('v152',)]+['dark']
    logs=[];ws=[]
    for k in names_:
        v=View(k,blink=.96 if k in CLOSED else 0.);xy,n,c,ok=v.look(t,b);I=v.grab(xy);w=ok*ss(.12,.8,c)
        if k not in CLOSED:
            pts=v.v['pts'] or VB[k[1:]]['pts'];w=w*eyemask(v,xy,pts,9 if k!='dark' else 13)
        else:w=w*np.where(de<2.0,1.,1.)
        lum=I.mean(1);a=np.log(np.maximum(I,2e-4))-light(n)
        # very dark pixels carry noise, not colour
        w=w*ss(.0015,.008,lum)+1e-4*ok*ss(.2,.5,c)
        logs.append(a.astype(np.float32));ws.append(w.astype(np.float32));print(k,(w>.1).mean().round(3),flush=True)
    A=np.stack(logs);W=np.stack(ws);del logs,ws
    lumA=A.mean(2)
    # robust consensus over the views: loose hairs, highlights and cast shadows are outvoted
    med=np.zeros((M,3),np.float32);W2=W.copy()
    for it in range(4):
        for c in range(3):med[:,c]=(W2*A[...,c]).sum(0)/np.maximum(W2.sum(0),1e-6)
        e=np.abs(lumA-med.mean(1));W2=W/(1+(e/.22)**2)
    cov=W.sum(0)
    bl,_=low(med,np.minimum(cov,1)*(X[:,1]<30),3.2)
    hi=np.zeros((M,3),np.float32);hw=np.zeros(M,np.float32)
    for i,k in enumerate(names_):
        li,d=low(A[i],W2[i],3.2);x=A[i]-li+bl;w=W2[i]**5*ss(.02,.2,d)*(60. if k=='dark' else 1.)+1e-9*W2[i];hi+=w[:,None]*x;hw+=w
    hi/=np.maximum(hw,1e-12)[:,None];own=np.clip(cov/.6,0,1)
    own=own*(1-ss(3.7,4.7,-X[:,0])*ss(.8,1.8,X[:,1]))*(1-ss(1.2,2.6,-X[:,0])*ss(-5.6,-6.8,X[:,1]))
img=np.zeros((N,N,3),np.float32);wt=np.zeros((N,N),np.float32);img[ys,xs]=hi;wt[ys,xs]=own
    np.savez('pt/hi.npz',hi=hi,own=own)
else:
    _d=np.load('pt/hi.npz');hi=_d['hi'];own=_d['own']
own=own*(1-ss(4.9,6.1,-X[:,0])*(X[:,1]>-9.5))*(1-ss(2.5,4.5,-X[:,0])*ss(4.6,6.4,X[:,1]))*(1-ss(.8,2.4,-X[:,0])*ss(5.6,7.0,X[:,1]))
img=np.zeros((N,N,3),np.float32);wt=np.zeros((N,N),np.float32);img[ys,xs]=hi;wt[ys,xs]=own
# mirrored copy through the mesh (the atlas is not exactly symmetric)
tm=mir[t];key={}
for j,(a_,b_,c_) in enumerate(NF[:,:3]):key[tuple(sorted((a_,b_,c_)))]=j
tl,inv=np.unique(t,axis=0,return_inverse=True);mt=np.full(len(tl),-1);uvm=np.zeros((len(tl),3,2),np.float32)
for i,tr in enumerate(tl):
    m=[mir[x] for x in tr];j=key.get(tuple(sorted(m)))
    if j is None:continue
    mt[i]=j;row=NF[j];L_=list(row[:3])
    for q,x in enumerate(m):uvm[i,q]=vt[row[3+L_.index(x)]]
inv=inv.ravel();u=(uvm[inv]*b[...,None]).sum(1);mq=np.stack([u[:,0]*N-.5,(1-u[:,1])*N-.5],1);mok=mt[inv]>=0;print('mirror tris',(mt>=0).mean())
mi=samp(img*wt[...,None],mq);mw=samp(wt,mq)[:,0]*mok;mi/=np.maximum(mw,1e-4)[:,None]
# make the slow part of the colour symmetric: what is left of cast shadows goes away
lo1,d1=low(hi,own,6.);ml,d2=low(mi,mw,6.);sym=(lo1*d1[:,None]+ml*d2[:,None])/np.maximum(d1+d2,1e-5)[:,None]
hi2=hi-lo1+sym;mi2=mi-ml+sym;a=ss(.25,.9,own);tot=np.maximum(a+(1-a)*np.clip(mw,0,1),1e-5);fin=(hi2*a[:,None]+mi2*((1-a)*np.clip(mw,0,1))[:,None])/tot[:,None];conf=np.clip(a+(1-a)*mw,0,1)
# what is still uneven in the slow part of the skin colour is left-over shading: flatten it, features excepted
CT=np.array([c['t'] for c in J['corr']]);CB=np.array([c['b'] for c in J['corr']]);P3=dict(zip(J['ids'],(V[CT]*CB[...,None]).sum(1)))
uvc={}
def uvof(i):
    q=J['ids'].index(i);j=np.where(np.isin(NF[:,:3],[CT[q][CB[q].argmax()]]).any(1))[0][0];k_=list(NF[j,:3]).index(CT[q][CB[q].argmax()]);w=vt[NF[j,3+k_]];return [w[0]*LN,(1-w[1])*LN]
fm=np.zeros((LN,LN),np.uint8)
for lst,g in (([70,63,105,66,107,55,65,52,53,46],3),([300,293,334,296,336,285,295,282,283,276],3),(ER,2),(EL,2),([61,39,37,0,267,269,291,405,314,17,84,181],2)):
    q=np.array([uvof(i) for i in lst if i in J['ids']],np.float32);h=cv2.convexHull(q);m_=np.zeros_like(fm);cv2.fillConvexPoly(m_,np.round(h).astype(np.int32),1);fm|=cv2.dilate(m_,np.ones((2*g+1,2*g+1),np.uint8))
fmask=samp(cv2.GaussianBlur(fm.astype(np.float32),(0,0),1.8),np.stack([(xs+.5)*LN/N-.5,(ys+.5)*LN/N-.5],1))[:,0];np.save('pt/fm.npy',fm)
lf,_=low(fin,conf*(1-fmask)*(fin.mean(1)>-2.1)+1e-5,5.);skin=(1-fmask)*(conf>.1)*ss(-2.6,-1.9,lf.mean(1))*(X[:,1]<9.4);mean=np.array([np.average(fin[:,c],weights=skin+1e-9) for c in range(3)]);print('mean skin',enc(np.exp(mean)))
dv=lf-mean;dl=dv.mean(1,keepdims=True);dc=dv-dl;near=1-np.clip(samp(cv2.GaussianBlur(fm.astype(np.float32),(0,0),5),np.stack([(xs+.5)*LN/N-.5,(ys+.5)*LN/N-.5],1)),0,1)
tgt=mean+np.clip(dl*.45,-.22,.10)+np.clip(dc*.75,-.10,.10);fin=fin+(tgt-lf)*np.clip(skin,0,1)[:,None]
# features: limit only
nb=(fmask>0)[:,None];ex=np.clip(dl,-.35,.12)-dl;fin=fin+ex*.8*fmask[:,None]
hl=fin.mean(1)-mean.mean();fin-=(np.maximum(0,hl-.16)*.85)[:,None]
face_=(X[:,1]<8)&(np.abs(X[:,0])<7.6);teal=face_&(fin[:,2]-fin[:,0]>-.12)&(fmask<.3)&(X[:,1]<-5);conf=np.where(teal,0,conf)
rb=fin[:,0]-fin[:,2];ex=np.maximum(0,rb-.62)*.8;fin[:,0]-=ex*.6;fin[:,2]+=ex*.4
un=(V[t]*0+normals(V[:S],F)[t]).mean(1)[:,1];chin_=(un<-.62)&(X[:,1]<-6.5)&(np.abs(X[:,0])<6)
nk=ss(-9.2,-11.,X[:,1])*1.0;nk=np.where(X[:,1]<-9.2,np.clip((-9.2-X[:,1])/1.8,0,1),0);nk=np.maximum(nk,ss(-7.6,-8.6,X[:,1])*ss(3.4,2.4,X[:,2]));nk=np.maximum(nk,ss(-.5,-.75,un)*ss(-6.,-7.,X[:,1])*(np.abs(X[:,0])<6.5))[:,None];fin=fin*(1-nk)+nk*(mean+np.array([-.02,0.,.01])+np.clip((fin-lf),-.03,.03))
out=np.zeros((N,N,3),np.float32);cf=np.zeros((N,N),np.float32);out[ys,xs]=fin;cf[ys,xs]=conf
def pushpull(c,w):
    n=c.shape[0]
    if n<=2:return c
    c2=cv2.resize(c*w[...,None],(n//2,n//2),interpolation=cv2.INTER_AREA);w2=cv2.resize(w,(n//2,n//2),interpolation=cv2.INTER_AREA);c2=c2/np.maximum(w2,1e-8)[...,None];f=pushpull(c2,np.minimum(1,w2*4));f=cv2.resize(f,(n,n),interpolation=cv2.INTER_LINEAR);return c*w[...,None]+f*(1-w[...,None])
out=pushpull(out,ss(.05,.5,cf));np.savez('pt/alb.npz',out=out.astype(np.float32),cf=cf)
cv2.imwrite('m.png',cv2.resize((enc(np.clip(np.exp(out),0,1))*255)[...,::-1],(1024,1024),interpolation=cv2.INTER_AREA));cv2.imwrite('m2.png',(enc(np.clip(np.exp(out),0,1))*255)[int(.15*N):int(.75*N),int(.2*N):int(.8*N),::-1])
