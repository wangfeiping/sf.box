from common import *
J=json.load(open('fit/fit.json'));VW={v['k']:v for v in J['views']};V=np.fromfile('fit/id.bin',np.float32).reshape(-1,3).astype(float)
F=T[:,:3];NF=T[T[:,6]==0]
lin=lambda x:np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4)
enc=lambda x:np.where(x<=.0031308,x*12.92,1.055*np.maximum(x,0)**(1/2.4)-.055)
def uvmap(N):
    """triangle index and barycentrics for each texel of the face atlas"""
    uv=np.stack([vt[NF[:,3:6],0]*N-.5,(1-vt[NF[:,3:6],1])*N-.5],-1);I=np.full((N,N),-1,np.int32)
    for w in (3,0):
        for t in range(len(NF)):
            p=np.round(uv[t]*16).astype(np.int32)
            if w:cv2.polylines(I,[p],True,int(t),w,cv2.LINE_8,4)
            else:cv2.fillConvexPoly(I,p,int(t),cv2.LINE_8,4)
    ys,xs=np.where(I>=0);t=I[ys,xs];a,b,c=uv[t,0],uv[t,1],uv[t,2];d=(b[:,1]-c[:,1])*(a[:,0]-c[:,0])+(c[:,0]-b[:,0])*(a[:,1]-c[:,1]);d=np.where(abs(d)<1e-9,1e-9,d)
    l=((b[:,1]-c[:,1])*(xs-c[:,0])+(c[:,0]-b[:,0])*(ys-c[:,1]))/d;m=((c[:,1]-a[:,1])*(xs-c[:,0])+(a[:,0]-c[:,0])*(ys-c[:,1]))/d
    B_=np.stack([l,m,1-l-m],1);B_=np.clip(B_,-.3,1.3);B_/=B_.sum(1,keepdims=True);return ys,xs,NF[t,:3],B_.astype(np.float32)
class View:
    def __init__(s,k,mirror=False,blink=0.):
        v=VW[k];s.v=v;X=V[:S].copy()
        for e,a in zip(J['EX'],v['e']):X+=a*sh(e)[:S]
        if blink:X+=blink*(sh('eyeBlink_L')+sh('eyeBlink_R'))[:S]
        s.X=X;s.N=normals(X,F);s.R=R3(*v['q'][:3]);s.W,s.H=v['W'],v['H'];P=cam(X,v['q'],v['f'],s.W,s.H);s.P=P
        im=cv2.imread(v['file']).astype(np.float32)/255;s.im=lin(im[...,::-1]).astype(np.float32)
        # depth buffer
        I,ar=zbuf(P,F,s.W,s.H);Z=np.full((s.H,s.W),1e9,np.float32);ys,xs=np.where(I>=0);t=I[ys,xs];a,b,c=P[F[t,0]],P[F[t,1]],P[F[t,2]];d=(b[:,1]-c[:,1])*(a[:,0]-c[:,0])+(c[:,0]-b[:,0])*(a[:,1]-c[:,1]);d=np.where(abs(d)<1e-6,1e-6,d)
        l=((b[:,1]-c[:,1])*(xs-c[:,0])+(c[:,0]-b[:,0])*(ys-c[:,1]))/d;m=((c[:,1]-a[:,1])*(xs-c[:,0])+(a[:,0]-c[:,0])*(ys-c[:,1]))/d;l=np.clip(l,0,1);m=np.clip(m,0,1);Z[ys,xs]=l*a[:,2]+m*b[:,2]+(1-l-m)*c[:,2];s.Z=Z;s.warp=None;s.cen=-s.R.T@np.array([v['q'][3],v['q'][4],-np.exp(v['q'][5])])
    def look(s,t,b):
        """per sample: pixel, camera-space normal, facing cosine, visibility"""
        p3=(s.X[t]*b[...,None]).sum(1);n=(s.N[t]*b[...,None]).sum(1);n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
        p=cam(p3,s.v['q'],s.v['f'],s.W,s.H);d=s.cen-p3;d/=np.linalg.norm(d,axis=1,keepdims=True);c=(n*d).sum(1);x,y=p[:,0],p[:,1]
        ok=(x>2)&(y>2)&(x<s.W-3)&(y<s.H-3)&(c>.05);xi=np.clip(x.round().astype(int),0,s.W-1);yi=np.clip(y.round().astype(int),0,s.H-1);ok&=s.Z[yi,xi]>p[:,2]-.3
        return np.stack([x,y],1),n@s.R.T,c,ok
    def grab(s,xy,im=None):
        im=s.im if im is None else im;q=xy.astype(np.float32)
        if s.warp is not None:q=q+samp(s.warp,q)
        return samp(im,q)
def samp(im,q,chunk=32000):
    o=[cv2.remap(im,q[i:i+chunk,0].astype(np.float32).reshape(-1,1),q[i:i+chunk,1].astype(np.float32).reshape(-1,1),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).reshape(-1,im.shape[2] if im.ndim>2 else 1) for i in range(0,len(q),chunk)]
    return np.concatenate(o)
