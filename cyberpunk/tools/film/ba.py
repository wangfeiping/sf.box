from common import *
d=np.load('pt/tracks.npz');X=d['X'].astype(float);O=d['obs'].astype(float);tri=d['tri'];K=d['key'].copy();F0=int(d['F0'])
V=np.fromfile('fit/id_old.bin',np.float32).reshape(-1,3)
# leave out eyes (they open, blink and look around)
ec=np.array([V[21451:22221].mean(0),V[23021:23791].mean(0)]);eye=np.min(np.linalg.norm((X[:,None]-ec)*[1,1.2,.6],axis=2),1)<1.9
sub=np.arange(0,O.shape[1],2);O=O[:,sub];K=K[sub];L=(~np.isnan(O[...,0])).sum(1)
rng=np.random.default_rng(1);sel=np.where((~eye)&(L>=9))[0];sel=rng.permutation(sel)[:16000];X=X[sel];O=O[sel];tri=tri[sel];X0=X.copy();nC=len(K);nP=len(X)
pi,ci=np.where(~np.isnan(O[...,0]));z=O[pi,ci];print(nP,nC,len(pi))
logf=np.log(1.8*1280);W,H=720,1280;K0=K.copy()
def res(X,K,lf):
    f=np.exp(lf);R=np.stack([R3(*k[:3]) for k in K]);c=np.einsum('nij,nj->ni',R[ci],X[pi])+np.stack([K[ci,3],K[ci,4],-np.exp(K[ci,5])],1);zz=-c[:,2];u=f*c[:,0]/zz;v=-f*c[:,1]/zz
    return np.stack([W/2+u,H/2+v],1),R,c
lam=1e-3
for it in range(40):
    p,R,c=res(X,K,logf);r=z-p;e=np.linalg.norm(r,axis=1);s=max(1.,8*.75**it);w=1/(1+(e/s)**2)
    f=np.exp(logf);zz=-c[:,2];n=len(pi)
    Jc=np.zeros((n,2,3));Jc[:,0,0]=f/zz;Jc[:,0,2]=f*c[:,0]/zz**2;Jc[:,1,1]=-f/zz;Jc[:,1,2]=-f*c[:,1]/zz**2
    JX=Jc@R[ci]
    Jk=np.zeros((n,2,7))
    for a in range(3):
        h=1e-5;dR=np.stack([(R3(*(k[:3]+h*(np.arange(3)==a)))-R3(*k[:3]))/h for k in K]);Jk[:,:,a]=np.einsum('nij,nj->ni',Jc,np.einsum('nij,nj->ni',dR[ci],X[pi]))
    Jk[:,:,3]=Jc[:,:,0];Jk[:,:,4]=Jc[:,:,1];Jk[:,:,5]=Jc[:,:,2]*(-np.exp(K[ci,5]))[:,None];Jk[:,:,6]=p-[W/2,H/2]
    A=np.zeros((nP,3,3));np.add.at(A,pi,np.einsum('n,nki,nkj->nij',w,JX,JX));b=np.zeros((nP,3));np.add.at(b,pi,np.einsum('n,nki,nk->ni',w,JX,r))
    wp=.15/(1+(np.linalg.norm(X0-X,axis=1)/.5)**2) # weak pull to the old mesh: fixes the gauge, robust
    A+=np.eye(3)*(wp[:,None,None]+lam);b+=wp[:,None]*(X0-X);Ai=np.linalg.inv(A)
    m=nC*6+1;M=np.zeros((m,m));g=np.zeros(m)
    ix=np.concatenate([ci[:,None]*6+np.arange(6),np.full((n,1),m-1)],1)
    JJ=np.einsum('n,nki,nkj->nij',w,Jk,Jk);np.add.at(M,(ix[:,:,None],ix[:,None,:]),JJ);np.add.at(g,ix,np.einsum('n,nki,nk->ni',w,Jk,r))
    M[-1,-1]+=2e5;g[-1]+=2e5*(np.log(1.8*1280)-logf)
    C=np.einsum('n,nki,nkj->nij',w,Jk,JX) # n x7x3
    E=np.zeros((nP,m,3)) if False else None
    import scipy.sparse as sp
    rows=np.repeat(ix[:,:,None],3,2).ravel();cols=(pi[:,None,None]*3+np.arange(3)).repeat(7,1).ravel();Cs=sp.csr_matrix((C.ravel(),(rows,cols)),shape=(m,nP*3))
    Ab=sp.bsr_matrix((Ai,np.arange(nP),np.arange(nP+1)));CA=Cs@Ab;M-=(CA@Cs.T).toarray();g-=CA@b.ravel()
    dk=np.linalg.solve(M+np.eye(m)*1e-6*np.trace(M)/m,g);dX=np.einsum('nij,nj->ni',Ai,b-(Cs.T@dk).reshape(-1,3))
    X+=np.clip(dX,-.5,.5);K+=np.clip(dk[:-1].reshape(nC,6),-.1,.1);logf+=np.clip(dk[-1],-.05,.05)
    if it%5==4 or it==39:print(it,'med err',np.median(e).round(2),'p90',np.percentile(e,90).round(2),'f/H',(np.exp(logf)/1280).round(3),'moved',np.median(np.linalg.norm(X-X0,axis=1)).round(2),flush=True)
p,_,_=res(X,K,logf);e=np.linalg.norm(z-p,axis=1);me=np.zeros(nP);cnt=np.bincount(pi,minlength=nP);me=np.bincount(pi,e,nP)/cnt
np.savez('pt/ba.npz',X=X,X0=X0,tri=tri,err=me,cnt=cnt,K=K,frames=F0+sub,f=np.exp(logf),Ainv=np.sqrt(np.trace(Ai,axis1=1,axis2=2)))
for i in range(0,nC,6):print(F0+sub[i],K[i].round(2),K0[i].round(2))
D=X-X0;print('mean',D.mean(0),'z med',np.median(D[:,2]))
