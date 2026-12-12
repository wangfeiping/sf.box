from common import *
for i in range(134,241,2):
    im=cv2.imread(f'fr/{i:03d}.png').astype(np.float32)/255;cv2.imwrite(f'br/{i:03d}.png',np.clip((im*1.9)**.85*255,0,255).astype(np.uint8))
