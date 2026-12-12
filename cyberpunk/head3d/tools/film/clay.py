from common import *
def shade(V,q,f,sub=2):
    F=T[:,:3];W,H=720,1280;P=cam(V,q,f);N=normals(V,F)@R3(*q[:3]).T
    I,ar=zbuf(P,F,W,H);L=np.array([-.55,.5,.67]);L/=np.linalg.norm(L);n=N[F].mean(1)
    # per-pixel normals through barycentric
    ys,xs=np.where(I>=0);t=I[ys,xs];a,b,c=P[F[t,0],:2],P[F[t,1],:2],P[F[t,2],:2];d=(b[:,1]-c[:,1])*(a[:,0]-c[:,0])+(c[:,0]-b[:,0])*(a[:,1]-c[:,1]);d=np.where(abs(d)<1e-6,1e-6,d)
    l=np.clip(((b[:,1]-c[:,1])*(xs-c[:,0])+(c[:,0]-b[:,0])*(ys-c[:,1]))/d,0,1);m=np.clip(((c[:,1]-a[:,1])*(xs-c[:,0])+(a[:,0]-c[:,0])*(ys-c[:,1]))/d,0,1)
    nn=N[F[t,0]]*l[:,None]+N[F[t,1]]*m[:,None]+N[F[t,2]]*(1-l-m)[:,None];nn/=np.linalg.norm(nn,axis=1,keepdims=True)+1e-9
    o=np.zeros((H,W,3),np.uint8);s=.18+.75*np.clip(nn@L,0,1)+.15*np.clip(nn@[.8,0,.3],0,1);o[ys,xs]=np.clip(s[:,None]*[175,195,225],0,255);return o
if __name__=='__main__':
    d=np.load('pt/ba.npz');f=float(d['f']);fr=list(d['frames']);sets=[np.fromfile(p,np.float32).reshape(-1,3)[:S].astype(float) for p in sys.argv[2].split(',')];o=[]
    for i in map(int,sys.argv[3].split(',')):
        q=d['K'][fr.index(i)];im=np.clip(cv2.imread(f'br/{i:03d}.png'),0,255);col=[im]+[shade(V,q,f) for V in sets];o.append(np.hstack([cv2.resize(c,None,fx=.55,fy=.55,interpolation=cv2.INTER_AREA) for c in col]))
    cv2.imwrite(sys.argv[1],np.hstack(o))
