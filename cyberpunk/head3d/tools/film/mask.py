from common import *
def skinmask(im):
    """soft-lit skin against teal wall / black hair"""
    b=cv2.GaussianBlur(im,(0,0),2.0).astype(np.float32);B_,G,R=b[...,0],b[...,1],b[...,2]
    m=((R>34)&(R>G*.98)&(R>B_*.92)).astype(np.uint8)
    m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((5,5),np.uint8));m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((31,31),np.uint8))
    n,l,st,_=cv2.connectedComponentsWithStats(m);k=1+np.argmax(st[1:,4]);m=(l==k).astype(np.uint8)
    inv=1-m;n,l,st,_=cv2.connectedComponentsWithStats(inv)
    for i in range(1,n):
        if st[i,4]<60000 and st[i,0]>0 and st[i,1]>0 and st[i,0]+st[i,2]<720 and st[i,1]+st[i,3]<1280:m[l==i]=1
    return m
if __name__=='__main__':
    o=[]
    for i in (134,146,158,172,188,204,220,236):
        im=cv2.imread(f'fr/{i:03d}.png');m=skinmask(im);c,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE);v=np.clip(im.astype(float)*1.8,0,255).astype(np.uint8);cv2.drawContours(v,c,-1,(0,255,0),2);o.append(cv2.resize(v,None,fx=.45,fy=.45))
    cv2.imwrite('m.png',np.hstack(o))
