from common import *
import scipy.sparse as sp, scipy.sparse.linalg as sl
from scipy.spatial import cKDTree
from mask import skinmask
d=np.load('pt/ba.npz');K=d['K'];fr=d['frames'];f=float(d['f']);VB={int(k):v for k,v in json.load(open('fit/vb.json')).items()}
F=T[:,:3];face=T[:,6]==0
Vall=np.fromfile('fit/id_old.bin',np.float32).reshape(-1,3).astype(float)
base=B[0].astype(float);IDs=[n for n in names if n.startswith('identity')]
corrT=np.array([c['t'] for c in fit['corr']]);corrB=np.array([c['b'] for c in fit['corr']]);ids=fit['ids']
Rc=[R3(*k[:3]) for k in K];tc=[np.array([k[3],k[4],-np.exp(k[5])]) for k in K]
CC=[-R.T@t for R,t in zip(Rc,tc)] # camera centres in head space
def ray(j,x,y):
    v=np.stack([(x-360)/f,-(y-640)/f,-np.ones_like(x)],-1);v=v@Rc[j];return v/np.linalg.norm(v,axis=-1,keepdims=True)
# ---- points: the bundle result, plus the area round the eyes from the frames with open eyes
good=(d['err']<2.2)&(d['cnt']>=10);PX=d['X'][good];print('points',len(PX))
tk=np.load('pt/tracks.npz');fi=fr-int(tk['F0']);O=tk['obs'][:,fi].astype(float);use=((fr>=176)&(fr<=210))|(fr>=222);O[:,~use]=np.nan
ec=np.array([Vall[21451:22221].mean(0),Vall[23021:23791].mean(0)]);X0=tk['X'];eye=np.min(np.linalg.norm((X0[:,None]-ec)*[1,1.2,.6],axis=2),1)<2.1
vis=~np.isnan(O[...,0]);e=np.where(eye&(vis.sum(1)>=8))[0]
Q=[]
for i in e:
    js=np.where(vis[i])[0];D=np.stack([ray(j,O[i,j,0],O[i,j,1]) for j in js]);C=np.stack([CC[j] for j in js]);w=np.ones(len(js))
    for _ in range(4):
        M=(np.eye(3)-D[:,:,None]*D[:,None,:])*w[:,None,None];A=M.sum(0);x=np.linalg.solve(A+1e-9*np.eye(3),np.einsum('nij,nj->i',M,C));r=x-C;r=np.linalg.norm(r-(r*D).sum(1,keepdims=True)*D,axis=1);w=1/(1+(r/.03)**2)
    if np.median(r)<.045 and np.linalg.eigvalsh(A)[0]>.05:Q.append(x)
Q=np.array(Q);print('eye area',len(e),len(Q))
def denoise(P,V0,k,lim):
    # offset of each point from the prior surface, replaced by a local robust mean
    N=normals(V0,T[:,:3]);tr=cKDTree(V0);_,i=tr.query(P,k=3);nn=N[i].mean(1);nn/=np.linalg.norm(nn,axis=1,keepdims=True);h=np.median(((P[:,None]-V0[i])*N[i]).sum(-1),1)
    g=np.abs(h)<lim;P,h,nn=P[g],h[g],nn[g];_,j=cKDTree(P).query(P,k=k);m=np.median(h[j],1);a=np.median(np.abs(h[j]-m[:,None]),1);keep=(a<.16)&(np.abs(h-m)<.3);w=np.abs(h[j]-m[:,None])<.12;hs=(h[j]*w).sum(1)/np.maximum(w.sum(1),1);P=P+nn*(hs-h)[:,None];return P[keep]
_V0=np.fromfile('pt/pca.f32',np.float32).reshape(-1,3).astype(float)
n0=len(PX),len(Q);PX=denoise(PX,_V0,24,1.0);Q=Q[np.abs(np.abs(Q[:,0])-np.abs(ec[:,0]).mean())>0];Q=denoise(Q,_V0,30,.6)
# nothing inside the lid opening
for P_ in (0,1):
    pass
_j=list(fr).index(200);_c=cam(Q,K[_j],f);_in=np.zeros(len(Q),bool)
for lst in ([33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7],[362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382]):
    po=np.array(VB[200]['pts'])[lst,:2].astype(np.float32)
    _in|=np.array([cv2.pointPolygonTest(po.reshape(-1,1,2),(float(a),float(b_)),True)>-7 for a,b_ in _c[:,:2]])
Q=Q[~_in];print('denoised',n0,len(PX),len(Q))
_j68=json.load(open('ict/vertex_indices.json'));_L=[v for k,v in _j68.items() if hasattr(v,'__len__') and len(v)==68][0]
MP68={27:168,28:197,29:5,30:4,31:98,32:97,33:2,34:326,35:327,36:33,37:160,38:158,39:133,40:153,41:144,42:362,43:385,44:387,45:263,46:373,47:380,48:61,49:39,50:37,51:0,52:267,53:269,54:291,55:405,56:314,57:17,58:84,59:181,60:78,61:82,62:13,63:312,64:308,65:317,66:14,67:87}
ids=list(ids);_new={m:_L[k] for k,m in MP68.items()}
for q,i in enumerate(ids):
    if i in _new:print(i,np.linalg.norm(corrB[q]@base[corrT[q]]-base[_new[i]]).round(2),end=' ');corrT[q]=_new[i];corrB[q]=[1,0,0]
for m,v in _new.items():
    if m not in ids:ids.append(m);corrT=np.vstack([corrT,[v]*3]);corrB=np.vstack([corrB,[1,0,0]])
print()
# ---- 2D landmarks
OVAL={10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109}
EYE={33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7,362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382}
LIP={61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185,78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95}
NOSE={1,2,98,97,326,327,294,64,4,5,195,197,6,168,48,278,115,344,219,439,60,290,240,460,75,305,59,289,235,455,94,19}
lmk=[]
for j,fn in enumerate(fr):
    if fn<176 or 211<fn<222 or fn not in VB:continue
    P=np.array(VB[int(fn)]['pts'])[:,:2];yaw=K[j][0]
    for q,i in enumerate(ids):
        if i in OVAL or i>=468 or ((i in EYE or i in LIP or i in NOSE) and i not in _new):continue
        x=corrB[q]@base[corrT[q]];
        if x[0]<-0.3 and yaw<-.35+.02*x[0]:continue      # far side is guessed
        lmk.append((j,q,P[i,0],P[i,1],3. if i in EYE else 3. if i in LIP|NOSE else .5))
lj=np.array([l[0] for l in lmk]);lq=np.array([l[1] for l in lmk]);lw=np.array([l[4] for l in lmk]);lray=np.stack([ray(j,np.float64(x),np.float64(y)) for j,_,x,y,_ in lmk]);lc=np.stack([CC[j] for j in lj]);lz=np.array([np.exp(K[j][5]) for j in lj]);print('landmark obs',len(lmk))
# ---- contours
con=[]
for j,fn in enumerate(fr):
    if fn%4:continue
    m=skinmask(cv2.imread(f'fr/{fn:03d}.png'));c=max(cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=len)[:,0].astype(float);n=len(c);ix=np.arange(n)
    cs=np.stack([sum(c[(ix+k)%n] for k in range(-5,6))/11][0:1])[0];t=cs[(ix+6)%n]-cs[(ix-6)%n];t/=np.linalg.norm(t,axis=1,keepdims=True)+1e-9;nn=np.stack([t[:,1],-t[:,0]],1);A=.5*np.sum(c[:,0]*np.roll(c[:,1],-1)-np.roll(c[:,0],-1)*c[:,1]);nn*=np.sign(A)
    top=c[:,1].min();ok=(cs[:,0]>6)&(cs[:,1]<1270)&(cs[:,1]>top+60)&((nn[:,0]<-.25)|((nn[:,1]>.35)&(cs[:,0]<330 if fn<172 else cs[:,0]<0)))
    # the underside of the jaw is seen against the wall only in the profile half of the turn
    s=np.where(ok)[0][::7];con.append((j,cs[s],nn[s]))
print('contour views',len(con),sum(len(c[1]) for c in con))
# ---- topology
E=np.unique(np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1),axis=0);W=sp.coo_matrix((np.ones(len(E)*2),(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(S,S)).tocsr()
dg=np.asarray(W.sum(1)).ravel();Lp=sp.eye(S)-sp.diags(1/np.maximum(dg,1))@W
m3=lambda M:sp.kron(M,sp.eye(3)).tocsr()
Mi=sp.coo_matrix((np.ones(S),(np.arange(S),mir[:S])),shape=(S,S));SY=(sp.eye(S*3)-sp.kron(Mi,sp.diags([-1.,1,1]))).tocsr()
edge={}
for t,(a,b,c) in enumerate(F):
    for u,v in ((a,b),(b,c),(c,a)):edge.setdefault((min(u,v),max(u,v)),[]).append(t)
ed=np.array([(k[0],k[1],v[0],v[1]) for k,v in edge.items() if len(v)==2])
earset=(np.abs(base[:S,0])>8)&(base[:S,1]>-2.8)&(base[:S,1]<4)&(base[:S,2]<2)
inner=np.zeros(S,bool) # mouth bag etc: not seen
def data(V,it):
    """rows: (3 vertex ids, 3 bary, normal, rhs, weight)"""
    R=[];N=normals(V,F);fc=F[face];cent=V[fc].mean(1);fn=np.cross(V[fc[:,1]]-V[fc[:,0]],V[fc[:,2]]-V[fc[:,0]]);fn/=np.linalg.norm(fn,axis=1,keepdims=True)+1e-12
    out=(fn*np.array([0,0,1])).sum(1)>-2
    tr=cKDTree(cent)
    for P,w0 in ((PX,1.),(Q,1.2)):
        for flip in (0,1):
            p=P*[-1,1,1] if flip else P
            dd,ii=tr.query(p,k=8)
            # barycentric projection on the best of the nearby triangles
            a=V[fc[ii,0]];b=V[fc[ii,1]];c=V[fc[ii,2]];q=p[:,None];e1=b-a;e2=c-a;v=q-a;d00=(e1*e1).sum(-1);d01=(e1*e2).sum(-1);d11=(e2*e2).sum(-1);d20=(v*e1).sum(-1);d21=(v*e2).sum(-1);den=d00*d11-d01**2+1e-12
            B1=np.clip((d11*d20-d01*d21)/den,0,1);B2=np.clip((d00*d21-d01*d20)/den,0,1);s=np.maximum(B1+B2,1);B1/=s;B2/=s;H=a+e1*B1[...,None]+e2*B2[...,None];dist=np.linalg.norm(q-H,axis=-1);k=dist.argmin(1);n=np.arange(len(p))
            t=fc[ii[n,k]];bb=np.stack([1-B1[n,k]-B2[n,k],B1[n,k],B2[n,k]],1);nr=(N[t]*bb[...,None]).sum(1);nr/=np.linalg.norm(nr,axis=1,keepdims=True)+1e-9
            r=((p-H[n,k])*nr).sum(1);s=max(.08,.5*.7**it);w=w0/(1+(r/s)**2);w[(dist[n,k]>1.0)|(np.linalg.norm(p-H[n,k]-r[:,None]*nr,axis=1)>.12)]=0
            R.append((t,bb,nr,(p*nr).sum(1),w))
    pt=len(R)
    q=lq
    for flip in (0,1):
        D=lray;C=lc
        Pm=(V[corrT[q]]*corrB[q][...,None]).sum(1);u=np.cross(D,[0,1,0]);u/=np.linalg.norm(u,axis=1,keepdims=True);v=np.cross(D,u)
        for ax in (u,v):
            r=((C-Pm)*ax).sum(1);s=.35 if it<4 else .15;w=lw*.6/(1+(r/s)**2)
            tt=corrT[q];aa=ax;rh=(C*ax).sum(1)
            if flip:tt=mir[tt];aa=ax*[-1,1,1]
            R.append((tt,corrB[q],aa,rh,w))
    lmres=[]
    for j,cs,nn in con:
        Pp=cam(V,K[j],f);c0=CC[j];s=((cent_all(V)-c0)*fnorm(V)).sum(1);k=(s[ed[:,2]]>0)!=(s[ed[:,3]]>0);e_=ed[k];mid=(Pp[e_[:,0],:2]+Pp[e_[:,1],:2])/2
        # silhouettes must be the outermost part of the mesh
        I=painted(Pp);x=np.clip(mid.round().astype(int),0,[719,1279]);ring=cv2.dilate(1-cv2.dilate(I,np.ones((3,3),np.uint8)),np.ones((7,7),np.uint8));o=(ring[x[:,1],x[:,0]]>0)&(mid>0).all(1)&(mid<[720,1280]).all(1);e_=e_[o];mid=mid[o]
        if len(mid)<5:continue
        tn=cKDTree(mid);dd,ii=tn.query(cs,k=4)
        for kk in range(2):
            i=ii[:,kk];r=((cs-mid[i])*nn).sum(1);lim=60 if it<3 else 25;w=(dd[:,kk]<lim)*(.8 if kk==0 else .4)/(1+(r/12)**2)
            # plane through the camera and the contour tangent
            a=ray(j,cs[:,0],cs[:,1]);b=ray(j,cs[:,0]-nn[:,1]*10,cs[:,1]+nn[:,0]*10);n3=np.cross(a,b);n3/=np.linalg.norm(n3,axis=1,keepdims=True)
            tt=np.stack([e_[i,0],e_[i,1],e_[i,0]],1);bb=np.tile([.5,.5,0],(len(i),1))
            R.append((tt,bb,n3,n3@c0,w));R.append((mir[tt],bb,n3*[-1,1,1],n3@c0,w));lmres.append(np.abs(r[w>0]))
    return R,np.concatenate(lmres) if lmres else np.zeros(1)
def cent_all(V):return V[F].mean(1)
def fnorm(V):return np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]])
def painted(P):
    I=np.zeros((1280,720),np.uint8)
    for t in F:
        cv2.fillConvexPoly(I,np.round(P[t,:2]).astype(np.int32),1)
    return I
def rows(R):
    r=[];c=[];v=[];b=[];n=0
    for t,bb,nr,rh,w in R:
        k=w>1e-4;t,bb,nr,rh,w=t[k],bb[k],nr[k],rh[k],np.sqrt(w[k]);m=len(t);i=np.arange(n,n+m)
        for a in range(3):
            for x in range(3):r.append(i);c.append(t[:,a]*3+x);v.append(bb[:,a]*nr[:,x]*w)
        b.append(rh*w);n+=m
    return sp.csr_matrix((np.concatenate(v),(np.concatenate(r),np.concatenate(c))),shape=(n,S*3)),np.concatenate(b)
def solve_rows(R,V):return rows(R)
# ---- stage 1: identity coefficients of the morphable head
XS=['eyeBlink', 'eyeSquint', 'mouthClose', 'mouthPress', 'mouthRollLower', 'mouthRollUpper', 'mouthSmile', 'browDown', 'browInnerUp', 'jawOpen']
def gx(x):
    return sh(x).astype(float) if x in names else (sh(x+'_L')+sh(x+'_R')).astype(float)
G=np.stack([sh(n)[:S].astype(float) for n in IDs]+[gx(x)[:S] for x in XS]);IDs=IDs+XS;G=(G+G[:,mir[:S]]*[-1,1,1])/2;b0=base[:S];b0=(b0+b0[mir[:S]]*[-1,1,1])/2
V=Vall[:S].copy();LI=float(__import__('os').environ.get('LI','25'));al=np.zeros(len(IDs))
SK=__import__('os').environ.get('SKIP')
if SK:V=np.fromfile('pt/pca.f32',np.float32).reshape(-1,3).astype(float)
for it in range(0 if SK else 8):
    R,cr=data(V,it);A,b=rows(R);M=A@G.reshape(len(IDs),-1).T;r=b-A@b0.ravel();al=np.linalg.solve(M.T@M+np.diag([LI]*(len(IDs)-len(XS))+[LI*2]*len(XS)),M.T@r);V=b0+np.tensordot(al,G,1);print('pca',it,'rms',np.sqrt(np.mean((M@al-r)**2)).round(3),'contour px',np.median(cr).round(1),np.abs(al).max().round(2),flush=True)
V.astype(np.float32).tofile('pt/pca.f32') if not SK else 0;print({n:round(a,2) for n,a in zip(IDs[-len(XS):],al[-len(XS):])});SK or json.dump(dict(zip(IDs,al.tolist())),open('pt/al.json','w'))
# ---- stage 2: free vertices, smooth displacement
Vp=V.copy();wreg=np.ones(S);wreg[earset]=3
ss=lambda a,b,x:np.clip((x-a)/(b-a),0,1)**2*(3-2*np.clip((x-a)/(b-a),0,1))
_v=_V0[:S];_s=1+9*ss(4.0,5.2,np.abs(_v[:,0]))*ss(1.6,3,_v[:,1])+3*ss(4.6,6.5,_v[:,1]);Lp=sp.diags(_s)@Lp
LL=m3(Lp)
hf=np.where(np.arange(S)<=mir[:S])[0];_c=np.full(S,-1);_c[hf]=np.arange(len(hf));own=_c>=0;rep=np.where(own,np.arange(S),mir);sg=np.where(own,1.,-1.);sg[(mir==np.arange(S))]=0.
bad=_c[rep]<0;print('unpaired',bad.sum());rep[bad]=hf[0]
HP=sp.csr_matrix((np.stack([sg,np.ones(S),np.ones(S)],1).ravel(),(np.arange(S*3),(_c[rep][:,None]*3+np.arange(3)).ravel())),shape=(S*3,len(hf)*3))
LL2=m3(Lp@(sp.eye(S)-sp.diags(1/np.maximum(dg,1))@W))
for it in range(10):
    lam=[200,120,80,60,50,40,35,30,28,25][it]*float(__import__('os').environ.get('LB','1'))
    _t=__import__('time').time();R,cr=data(V,it+3);_u=__import__('time').time();A,b=rows(R);H=A.T@A+lam*12*(LL2.T@LL2)+lam*.6*(LL.T@LL)+.02*sp.eye(S*3)
    g=A.T@(b-A@Vp.ravel());dv=HP@sl.splu((HP.T@H@HP+1e-3*sp.eye(HP.shape[1])).tocsc(),permc_spec='MMD_AT_PLUS_A',diag_pivot_thresh=0.,options=dict(SymmetricMode=True)).solve(HP.T@g);dv=dv.reshape(-1,3);V=Vp+dv;V=(V+V[mir[:S]]*[-1,1,1])/2
    print('t',it,round(_u-_t,1),round(__import__('time').time()-_u,1),flush=True)
    if it%3==1:
        r=R[0];x=np.abs((( V[r[0]]*r[1][...,None]).sum(1)*r[2]).sum(1)-r[3]);print('free',it,'pt med',np.median(x).round(3),'contour px',np.median(cr).round(2),np.percentile(cr,90).round(1),'disp',np.abs(dv).max().round(2),flush=True)
V.astype(np.float32).tofile('pt/mesh.f32')
