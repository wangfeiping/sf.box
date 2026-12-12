from common import *
from scipy.spatial import cKDTree
from scipy.optimize import least_squares
d=np.load('pt/ba.npz');f=float(d['f']);fr=list(d['frames']);KK=d['K']
V=np.fromfile('pt/mesh.f32',np.float32).reshape(-1,3).astype(float);b=B[0].astype(float)
al=json.load(open('pt/al.json'));P=b.copy()
for n,a in al.items():P+=a*(sh(n) if n in names else sh(n+'_L')+sh(n+'_R'))
# ear: rigid move with falloff, measured in the profile frame
ear=np.where((b[:S,0]>8)&(b[:S,1]>-2.8)&(b[:S,1]<4)&(b[:S,2]<2))[0];top=ear[b[ear,1].argmax()];bot=ear[b[ear,1].argmin()]
q=KK[0];Rm=R3(*q[:3]);tz=np.exp(q[5])
def goal(v,px): # move v within the sagittal plane so that it lands on px
    x=v.copy()
    for _ in range(6):
        p=cam(x[None],q,f)[0];J=np.stack([(cam((x+e)[None],q,f)[0]-p)[:2]/1e-3 for e in (np.array([0,1e-3,0]),np.array([0,0,1e-3]))],1);x[1:]+=np.linalg.solve(J,np.array(px)-p[:2])
    return x
gt,gb=goal(V[top],(693,315)),goal(V[bot],(660,694));s=np.linalg.norm(gt-gb)/np.linalg.norm(V[top]-V[bot]);sh_=(gt+gb)/2-(V[top]+V[bot])/2;c=(V[top]+V[bot])/2;print('ear shift',sh_.round(2),'scale',s.round(2));s=np.clip(s,.85,1.15)
dist=cKDTree(V[ear]).query(V)[0];L=V[:,0]>1
w=np.exp(-np.maximum(0,dist-.4)**2/(2*2.6**2))*L;w2=np.exp(-np.maximum(0,dist-.2)**2/(2*1.1**2))*L
N=V+w[:,None]*[0,sh_[1],sh_[2]]+(w2*(s-1))[:,None]*(V-c)*[0,1,1];R_=V[:,0]<-1;N[R_]=N[mir[:S]][R_]*[-1,1,1];V=N
# everything that is not skin follows the nearest skin
D=V-P[:S];lid=np.where((np.abs(np.abs(b[:S,0])-3.2)<2.2)&(np.abs(b[:S,1]-b[21451:22221,1].mean())<1.6)&(b[:S,2]>4))[0]
O=P.copy();O[:S]=V
for a,z in ((21451,23021),(23021,24591)): # eyeballs: translation from the lid rims
    c0=P[a:z].mean(0);l=lid[np.sign(b[lid,0])==np.sign(b[a:z,0].mean())];r=np.linalg.norm(P[l]-P[a:a+770].mean(0),axis=1);near=l[r<np.percentile(r,12)];O[a:z]=P[a:z]+np.median(D[near],0);print('eye shift',np.median(D[near],0).round(3),len(near))
rest=np.r_[S:21451,24591:NV];dd,ii=cKDTree(P[:S]).query(P[rest],k=6);ww=1/(dd+.02)**2;O[rest]=P[rest]+(D[ii]*ww[...,None]).sum(1)/ww.sum(1,keepdims=True)
# exact symmetry for the rest
O.astype(np.float32).tofile('fit/id.bin')
j=json.load(open('ict/vertex_indices.json'));_L=j['idx_to_landmark_verts']
MP68={27:168,28:197,29:5,30:4,31:98,32:97,33:2,34:326,35:327,36:33,37:160,38:158,39:133,40:153,41:144,42:362,43:385,44:387,45:263,46:373,47:380,48:61,49:39,50:37,51:0,52:267,53:269,54:291,55:405,56:314,57:17,58:84,59:181,60:78,61:82,62:13,63:312,64:308,65:317,66:14,67:87}
ids=list(fit['ids']);corr=fit['corr']
for k,m in MP68.items():
    c={'t':[_L[k]]*3,'b':[1,0,0]}
    if m in ids:corr[ids.index(m)]=c
    else:ids.append(m);corr.append(c)
# the remaining landmarks are re-registered on the new shape from the well posed clean frames
VB={int(k):v for k,v in json.load(open('fit/vb.json')).items()};F=T[T[:,6]==0][:,:3];NN=normals(V,T[:,:3])
tabl=set(MP68.values());cen=V[F].mean(1);tr=cKDTree(cen)
CT=np.array([c['t'] for c in corr]);CB=np.array([c['b'] for c in corr]);ok=0
for q_,m in enumerate(ids):
    if m in tabl or m>=468:continue
    x=(V[CT[q_]]*CB[q_][:,None]).sum(0);A=np.zeros((3,3));g=np.zeros(3)
    for i in range(176,240,4):
        if 211<i<222:continue
        k=KK[fr.index(i)]
        if x[0]<.3 and k[0]<-.25:continue
        R=R3(*k[:3]);C=-R.T@np.array([k[3],k[4],-np.exp(k[5])]);p=VB[i]['pts'][m];r=np.array([(p[0]-360)/f,-(p[1]-640)/f,-1])@R;r/=np.linalg.norm(r);M=np.eye(3)-np.outer(r,r);A+=M;g+=M@C
    A+=.02*np.eye(3);g+=.02*x;y=np.linalg.solve(A,g)
    if np.linalg.norm(y-x)>1.5:continue
    _,ii=tr.query(y,k=12);best=None
    for t in ii:
        a,b1,c1=V[F[t]];n=np.cross(b1-a,c1-a);B2=np.linalg.lstsq(np.stack([b1-a,c1-a],1),y-a,rcond=None)[0];u=np.array([1-B2.sum(),*B2]);u=np.clip(u,0,1);u/=u.sum();e=np.linalg.norm(u@V[F[t]]-y)
        if best is None or e<best[0]:best=(e,t,u)
    CT[q_]=F[best[1]];CB[q_]=best[2];ok+=1
print('re-registered',ok);corr=[{'t':a.tolist(),'b':bb.tolist()} for a,bb in zip(CT,CB)]
# ---- poses of the other pictures
OVAL={10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109}
det=json.load(open('fit/views.json'));ne=len(EX);Es=np.stack([sh(e)[:S] for e in EX]).astype(float);X0=(V[CT]*CB[...,None]).sum(1);XE=np.stack([(e[CT]*CB[...,None]).sum(1) for e in Es])
out=[]
def rec(k,W,H,q,e,pts=None,man=None,file=None):out.append(dict(k=k,W=W,H=H,f=f*H/1280,cx=W/2,cy=H/2,q=[float(x) for x in q],e=[float(x) for x in e],pts=pts,man=man,file=file or f'frames/{k}.png'))
for k in ('smile','dark','f39','f00','f03','f06','f20'):
    ov=views.get(k) or views['f00' if k<'f05' else 'f06' if k<'f12' else 'f20'];man=views['f20']['man'] if k=='f20' else None;W,H=ov['W'],ov['H'];ff=f*H/1280;sc=1000/W
    if man:t=np.array([man.get(str(m),[0,0,0]) for m in ids],float);w=t[:,2]*1.;w[[m>=468 for m in ids]]=0
    else:
        t=np.array([det[k]['pts'][m] if m<468 else [0,0,0] for m in ids],float);w=np.array([0 if m>=468 else .15 if m in OVAL else 1. for m in ids]);yaw=ov['q'][0]
        if yaw<-.3:w=w*np.clip(1+ (X0[:,0])/ (2.2) +.2,0.02,1)
        if k>'f07' and k!='f39' and k[0]=='f':w=w*(X0[:,0]>-.5)
    useE=[EX.index(x) for x in EX] if k=='smile' else []
    q0=np.array(ov['q']);q0[5]+=np.log(f/(1.8*1280))
    def fun(z):
        X=X0+(np.tensordot(z[6:],XE[useE],1) if useE else 0);p=cam(X,z[:6],ff,W,H)[:,:2];return np.r_[((p-t[:,:2])*sc*np.sqrt(w)[:,None]).ravel(),z[6:]*18,(z[5]-KK[-1][5])*6]
    lo=np.r_[[-np.inf]*6,[0]*len(useE)];r=least_squares(fun,np.r_[q0,np.full(len(useE),.05)],bounds=(lo,np.inf),loss='soft_l1',f_scale=8,x_scale='jac');z=r.x;e=np.zeros(ne);e[useE]=z[6:]
    X=X0+np.tensordot(e,XE,1);p=cam(X,z[:6],ff,W,H)[:,:2];er=np.linalg.norm((p-t[:,:2])*sc,axis=1);print(k,z[:6].round(2),'med err',np.median(er[w>.5]).round(1),{EX[i]:round(v,2) for i,v in enumerate(e) if v>.05});rec(k,W,H,z[:6],e,det.get(k,{}).get('pts') if not man else None,man)
for i in (134,140,146,152,158,164,170,176,184,192,200,208,224,232,238):rec(f'v{i}',720,1280,KK[fr.index(i)],np.zeros(ne),VB.get(i,{}).get('pts') if i>=170 else None,None,f'fr/{i:03d}.png')
json.dump(dict(EX=EX,ids=ids,corr=corr,views=out),open('fit/fit.json','w'));mir_=np.arange(NV,dtype=np.int32);mir_[:S]=mir;mir_.tofile('fit/mirror.bin')
