import sys,json,numpy as np,cv2
S=11248
def R3(y,p,r):
    cy,sy,cp,sp,cr,sr=np.cos(y),np.sin(y),np.cos(p),np.sin(p),np.cos(r),np.sin(r)
    return np.array([[cr,-sr,0],[sr,cr,0],[0,0,1]])@np.array([[1,0,0],[0,cp,-sp],[0,sp,cp]])@np.array([[cy,0,sy],[0,1,0],[-sy,0,cy]])
def cam(X,q,f,W=720,H=1280):
    c=X@R3(*q[:3]).T+np.array([q[3],q[4],-np.exp(q[5])]);z=-c[:,2]
    return np.stack([W/2+f*c[:,0]/z,H/2-f*c[:,1]/z,z],1)
raw=np.fromfile('fit/ict.bin',np.float32);names=json.load(open('fit/names.json'));NV=26719
B=raw.reshape(-1,NV,3)
sh=lambda n:B[names.index(n)+1]
T=np.fromfile('fit/tri.i32',np.int32).reshape(-1,7);T=T[(T[:,:3]<S).all(1)]
vt=np.fromfile('fit/vt.f32',np.float32).reshape(-1,2)
fit=json.load(open('fit/fit_old.json'));views={v['k']:v for v in fit['views']};EX=fit['EX']
mir=np.fromfile('fit/mirror_old.bin',np.int32)
def normals(V,F):
    n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]);N=np.zeros_like(V)
    for k in range(3):np.add.at(N,F[:,k],n)
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)
def zbuf(P,F,W,H):
    """triangle id and depth per pixel, by painting far to near"""
    z=P[F,2].mean(1);a=P[F[:,0],:2];b=P[F[:,1],:2];c=P[F[:,2],:2]
    ar=(b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0])
    I=np.full((H,W),-1,np.int32)
    for t in np.argsort(-z):
        if P[F[t],2].min()<1:continue
        cv2.fillConvexPoly(I,np.round(P[F[t],:2]*16).astype(np.int32),int(t),cv2.LINE_8,4)
    return I,ar
def _fixmir():
    from scipy.spatial import cKDTree
    b=B[0][:S].astype(float);used=np.zeros(S,bool);used[T[:,:3].ravel()]=True
    ids=np.arange(S);m=ids.copy()
    for grp in (used,~used):
        i=ids[grp];_,j=cKDTree(b[i]).query(b[i]*[-1,1,1]);m[i]=i[j]
    return m
mir=_fixmir()
