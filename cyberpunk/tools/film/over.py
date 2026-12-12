from common import *
J=json.load(open('fit/fit.json'));V=np.fromfile('fit/id.bin',np.float32).reshape(-1,3)[:S].astype(float);o=[]
for k in sys.argv[2].split(','):
    v=[x for x in J['views'] if x['k']==k][0];im=cv2.imread(v['file']).astype(np.float32)/255;im=(np.clip((im*1.6)**.85,0,1)*255).astype(np.uint8);X=V+np.tensordot(np.array(v['e']),np.stack([sh(e)[:S] for e in J['EX']]),1)
    P=cam(X,v['q'],v['f'],v['W'],v['H']);F=T[:,:3];a,b,c=P[F[:,0]],P[F[:,1]],P[F[:,2]];ar=(b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0]);s=1280/v['H']
    im=cv2.resize(im,None,fx=s,fy=s);g=im.copy();cv2.polylines(g,[np.round(P[t,:2]*s*16).astype(np.int32) for t in F[ar<0]],True,(160,255,0),1,cv2.LINE_AA,4);o.append(cv2.addWeighted(im,.6,g,.4,0))
cv2.imwrite(sys.argv[1],np.hstack(o))
