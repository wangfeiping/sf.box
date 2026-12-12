// Multi-view fit of ICT-FaceKit identity + per-view expression + perspective pose
import {readFileSync,writeFileSync} from 'fs';
const J=JSON.parse(readFileSync('fit/ict.json'));const raw=readFileSync('fit/ict.bin');const B=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
const n=J.n;const base=B.subarray(0,n*3);const sh=name=>{const i=J.names.indexOf(name);return B.subarray(n*3*(i+1),n*3*(i+2))};
const ID=J.names.filter(x=>x.startsWith('identity')).map(sh);
const EX=['eyeBlink_L','eyeBlink_R','eyeSquint_L','eyeSquint_R','mouthSmile_L','mouthSmile_R','mouthPress_L','mouthPress_R','mouthDimple_L','mouthDimple_R','mouthRollLower','mouthRollUpper','jawOpen','mouthClose','browInnerUp_L','browInnerUp_R','browOuterUp_L','browOuterUp_R','browDown_L','browDown_R','eyeWide_L','eyeWide_R','cheekSquint_L','cheekSquint_R'];
const EXS=EX.map(sh);
const det=JSON.parse(readFileSync('fit/ictdet.json'));const views=JSON.parse(readFileSync('fit/views.json'));
// --- correspondences by raycasting detected landmarks on the rendered generic head
const tris=[];for(const f of J.faces)if(f.m=='M_Face')for(let k=2;k<f.v.length;k++)tris.push([f.v[0],f.v[k-1],f.v[k]]);
const p3=(V,i)=>[V[i*3],V[i*3+1],V[i*3+2]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const corr=[];const tanh=Math.tan(15*Math.PI/180);
for(let i=0;i<468;i++){let best=null,zero=null;const cand=[];for(const y of ['0','0.35','-0.35']){const yaw=+y,[px,py]=det[y].pts[i];
 const d0=[(px/1000*2-1)*tanh*1000/1300,(1-py/1300*2)*tanh,-1],o0=[0,-1,62];
 const c=Math.cos(-yaw),s=Math.sin(-yaw),ry=v=>[c*v[0]+s*v[2],v[1],-s*v[0]+c*v[2]];const o=ry(o0),d=ry(d0);
 let hit=null;for(const t of tris){const a=p3(base,t[0]),e1=sub(p3(base,t[1]),a),e2=sub(p3(base,t[2]),a),h=cross(d,e2),A=dot(e1,h);if(Math.abs(A)<1e-12)continue;const q=sub(o,a),u=dot(q,h)/A;if(u<-1e-4||u>1.0001)continue;const r=cross(q,e1),v=dot(d,r)/A;if(v<-1e-4||u+v>1.0001)continue;const T=dot(e2,r)/A;if(T>0&&(!hit||T<hit.T)){const N=cross(e1,e2);hit={T,t,b:[1-u-v,u,v],f:Math.abs(dot(N,d))/Math.hypot(...N)/Math.hypot(...d)}}}
 const P=hit&&[0,1,2].map(k=>hit.b[0]*base[hit.t[0]*3+k]+hit.b[1]*base[hit.t[1]*3+k]+hit.b[2]*base[hit.t[2]*3+k]);
 if(hit&&P[2]<-1)hit=null;
 if(+y==0&&!hit){let bd=9e9,bv=0;const L=Math.hypot(...d);for(let q=0;q<9409;q++){const w=sub(p3(base,q),o);if(p3(base,q)[2]<5)continue;const c=cross(w,d);const D=Math.hypot(...c)/L;if(D<bd){bd=D;bv=q}}hit={t:[bv,bv,bv],b:[1,0,0],f:.5};best=hit;best.P=p3(base,bv);break}
 if(hit){hit.P=P;hit.y=+y;if(+y==0)zero=hit;cand.push(hit)}}
 if(zero){best=zero;if(zero.f<.45)for(const h of cand)if(h.f>best.f&&Math.hypot(...sub(h.P,zero.P))<1.6)best=h}
 corr.push(best)}
console.log('corr',corr.filter(Boolean).length);
const OVAL=new Set([10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]);
const EYE=new Set([33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7,362,398,384,385,386,387,388,466,263,249,390,373,374,380,381,382]);
const LIP=new Set([61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185,78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95]);
const BAD=new Set([79,239,237,309,459,457,136,150,365,379,241,461,238,458,20,250]);{// ear pseudo-landmarks 468..473: top, lobe bottom, lobe front (L then R)
 for(const sg of [1,-1]){let top=-1,bot=-1,back=-1;for(let i=0;i<9409;i++){const p=p3(base,i);const x=p[0]*sg;if(x<8.1||p[1]<-2.8||p[1]>4||p[2]>2)continue;if(top<0||p[1]>base[top*3+1])top=i;if(bot<0||p[1]<base[bot*3+1])bot=i;if(back<0||p[2]<base[back*3+2])back=i}
 0&&console.log('ear',p3(base,top),p3(base,bot),p3(base,back));for(const v of [top,bot,back])corr.push({t:[v,v,v],b:[1,0,0],f:1})}}
const ids=[];for(let i=0;i<468;i++)if(corr[i]&&corr[i].f>.2&&!BAD.has(i))ids.push(i);
const at=(F,i)=>{const c=corr[i];return [0,1,2].map(k=>c.b[0]*F[c.t[0]*3+k]+c.b[1]*F[c.t[1]*3+k]+c.b[2]*F[c.t[2]*3+k])};
const MIDL=new Set([4,2,0,17,200,199,152,168,6,197,195,5,9,151,10]);
const b0=ids.map(i=>at(base,i)),bi=ID.map(F=>ids.map(i=>at(F,i))),be=EXS.map(F=>ids.map(i=>at(F,i)));
// lower weight where the detector is noisy: brows/forehead texture offsets
const W0=ids.map(i=>OVAL.has(i)?.25:EYE.has(i)?3:LIP.has(i)?2:1);
const MAN={
 f22:{ 4:[92,1075,3],2:[203,1168,2],0:[187,1275,2],17:[245,1445,2],200:[311,1515,2],199:[308,1565,2],152:[430,1700,.4],168:[215,680,1],6:[232,762,1.5],197:[200,850,1.5],195:[166,925,1.5],5:[122,995,2],9:[168,525,2],151:[178,420,2],10:[208,290,1.5],291:[292,1350,2],263:[345,712,2],358:[262,1120,2],468:[1040,473,1.5],469:[990,1042,1.5],454:[925,800,1]},
 f20:{ 4:[131,1075,3],2:[240,1168,2],0:[224,1270,2],17:[285,1452,2],200:[347,1515,2],199:[344,1570,2],152:[470,1706,.4],291:[318,1368,2],358:[287,1120,2],9:[200,505,1],151:[214,420,1],468:[1042,470,1.5],469:[1002,1042,1.5]}};
for(const k in MAN)for(const i in MAN[k]){MAN[k][i][0]/=1.5;MAN[k][i][1]/=1.5}
const use=(process.argv[2]||'smile,dark,f39,f37,f34,f32,f30,f28,f27,f26,f25').split(',');
const R3=(y,p,r)=>{const cy=Math.cos(y),sy=Math.sin(y),cp=Math.cos(p),sp=Math.sin(p),cr=Math.cos(r),sr=Math.sin(r);
 const Ry=[[cy,0,sy],[0,1,0],[-sy,0,cy]],Rx=[[1,0,0],[0,cp,-sp],[0,sp,cp]],Rz=[[cr,-sr,0],[sr,cr,0],[0,0,1]];const m=(A,B)=>A.map(r=>[0,1,2].map(j=>r[0]*B[0][j]+r[1]*B[1][j]+r[2]*B[2][j]));return m(Rz,m(Rx,Ry))};
// pose = yaw,pitch,roll,tx,ty,log(tz) ; camera looks down -z ; f in px
const proj=(P,v)=>{const R=P.R,x=R[0][0]*v[0]+R[0][1]*v[1]+R[0][2]*v[2]+P.q[3],y=R[1][0]*v[0]+R[1][1]*v[1]+R[1][2]*v[2]+P.q[4],z=R[2][0]*v[0]+R[2][1]*v[1]+R[2][2]*v[2]-Math.exp(P.q[5]);return [P.cx+P.f*x/-z,P.cy-P.f*y/-z,x,y,z]};
function solve(A,b){const m=b.length;for(let i=0;i<m;i++){let p=i;for(let r=i+1;r<m;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;[A[i],A[p]]=[A[p],A[i]];[b[i],b[p]]=[b[p],b[i]];for(let r=i+1;r<m;r++){const f=A[r][i]/A[i][i];if(f){for(let c=i;c<m;c++)A[r][c]-=f*A[i][c];b[r]-=f*b[i]}}}const x=Array(m);for(let i=m-1;i>=0;i--){let s=b[i];for(let c=i+1;c<m;c++)s-=A[i][c]*x[c];x[i]=s/A[i][i]}return x}
const VW=use.concat('f22','f20').map(k=>{const v=MAN[k]?{W:720,H:1280}:views[k];const f=+(process.env.F||1.8)*v.H; // portrait lens, ~30deg vertical
 const still=k=='smile'||k=='dark';return {k,W:v.W,H:v.H,f,cx:v.W/2,cy:v.H/2,pts:ids.map(i=>MAN[k]?(MAN[k][i]||[0,0]):(v.pts[i]||[0,0])),mw:MAN[k]&&ids.map(i=>(MAN[k][i]?.[2]||0)*4),q:[0,0,0,0,0,Math.log(60)],e:EX.map(()=>0),w:still?1.5:1}});
let RB=1e6;const alpha=ID.map(()=>0);
const shape=(v)=>ids.map((_,j)=>[0,1,2].map(k=>{let s=b0[j][k];for(let a=0;a<alpha.length;a++)s+=alpha[a]*bi[a][j][k];for(let a=0;a<EX.length;a++)if(v.e[a])s+=v.e[a]*be[a][j][k];return s}));
const upd=v=>{v.R=R3(v.q[0],v.q[1],v.q[2])};
const vis=(v,S)=>{ // side of the face turned away is guessed by the detector: down-weight
 if(v.mw)return v.mw;const y=v.q[0],big=Math.max(0,Math.min(1,(Math.abs(y)-.55)/.35));return S.map((p,j)=>{const turned=Math.sin(Math.abs(y));const away=(Math.sign(y)*p[0])>0?1:0; const x=Math.abs(p[0])/7;return W0[j]*(away?Math.max(.01,1-turned*3*x):1)*v.w*(1-.93*big*(Math.abs(p[0])<2.2?1:.4))*(ids[j]>=468?0:1)})};
function poseStep(v,S,w){for(let it=0;it<15;it++){upd(v);const A=Array.from({length:6},()=>Array(6).fill(0)),b=Array(6).fill(0);
 const eps=[1e-4,1e-4,1e-4,1e-3,1e-3,1e-5];const Ps=eps.map((e,a)=>{const q=v.q.slice();q[a]+=e;return {...v,q,R:R3(q[0],q[1],q[2])}});
 for(let j=0;j<S.length;j++){const p=proj(v,S[j]);const J2=Ps.map((P,a)=>{const t=proj(P,S[j]);return [(t[0]-p[0])/eps[a],(t[1]-p[1])/eps[a]]});const sc=1000/v.W;for(let k=0;k<2;k++){const r=(v.pts[j][k]-p[k])*sc;const ww=w[j]/(1+(r/RB)**2);for(let a=0;a<6;a++){b[a]+=ww*J2[a][k]*sc*r;for(let c=0;c<6;c++)A[a][c]+=ww*J2[a][k]*J2[c][k]*sc*sc}}}
 for(let a=0;a<6;a++)A[a][a]*=1.001;
 // keep the camera distance plausible: prior on log tz
 const lam=2e5;A[5][5]+=lam;b[5]+=lam*(Math.log(v.tz||60)-v.q[5]);
 const d=solve(A,b);for(let a=0;a<6;a++)v.q[a]+=Math.max(-.3,Math.min(.3,d[a]));}upd(v)}
const rms=(v)=>{const S=shape(v),w=vis(v,S);let e=0,s=0;S.forEach((p,j)=>{const t=proj(v,p);e+=w[j]*((t[0]-v.pts[j][0])**2+(t[1]-v.pts[j][1])**2);s+=w[j]});return Math.sqrt(e/s)*1000/v.W};
for(const v of VW){if(v.mw){v.tz=48;v.q=[-1.5,0,.1,2,0,Math.log(48)];poseStep(v,shape(v),vis(v,shape(v)));poseStep(v,shape(v),vis(v,shape(v)));console.log(v.k,'init',v.q.map(x=>x.toFixed(2)).join(' '),'rms',rms(v).toFixed(1));continue}const fw=Math.abs(v.pts[ids.indexOf(454)>=0?ids.indexOf(454):0][0]-v.pts[ids.indexOf(234)>=0?ids.indexOf(234):0][0]);v.tz=60;v.q[5]=Math.log(60);const cx=v.pts.reduce((a,p)=>a+p[0],0)/ids.length,cy=v.pts.reduce((a,p)=>a+p[1],0)/ids.length;
 const ey=(a,b)=>Math.hypot(v.pts[ids.indexOf(a)][0]-v.pts[ids.indexOf(b)][0],v.pts[ids.indexOf(a)][1]-v.pts[ids.indexOf(b)][1]);const hgt=ey(168,17);const i0=b0[ids.indexOf(168)],i1=b0[ids.indexOf(17)];const tz=v.f*Math.abs(i0[1]-i1[1])/hgt+9;v.tz=tz;v.q[5]=Math.log(tz);v.q[3]=(cx-v.cx)/v.f*tz;v.q[4]=-(cy-v.cy)/v.f*tz;
 const P=v.pts,iN=ids.indexOf(1),iA=ids.indexOf(33),iB=ids.indexOf(263);const mid=(P[iA][0]+P[iB][0])/2,eyeW=P[iB][0]-P[iA][0];v.q[0]=Math.max(-1,Math.min(1,(P[iN][0]-mid)/Math.max(60,eyeW)*.9));
 poseStep(v,shape(v),vis(v,shape(v)));console.log(v.k,'init',v.q.map(x=>x.toFixed(2)).join(' '),'tz',v.tz.toFixed(0),'rms',rms(v).toFixed(1))}
const LI=+(process.env.LI||6),LE=+(process.env.LE||60);
for(let it=0;it<14;it++){RB=it<3?80:it<6?30:15;
 const na=alpha.length,ne=EX.length,M=na+ne*VW.length;const A=Array.from({length:M},()=>new Float64Array(M)),b=new Float64Array(M);
 VW.forEach((v,vi)=>{const S=shape(v),w=vis(v,S);const sc=1000/v.W;
  S.forEach((p,j)=>{const t=proj(v,p),z=-t[4];
   for(let k=0;k<2;k++){const g=[0,1,2].map(c=>{const dx=v.R[k][c],dz=-v.R[2][c];const u=k?t[3]:t[2];const val=v.f*(dx/z-u*dz/(z*z));return (k?-val:val)*sc});
    const r=(v.pts[j][k]-t[k])*sc,ww=w[j]/(1+(r/RB)**2);
    const row=new Float64Array(na+ne);for(let a=0;a<na;a++)row[a]=g[0]*bi[a][j][0]+g[1]*bi[a][j][1]+g[2]*bi[a][j][2];for(let a=0;a<ne;a++)row[na+a]=g[0]*be[a][j][0]+g[1]*be[a][j][1]+g[2]*be[a][j][2];
    const ix=a=>a<na?a:na+vi*ne+a-na;
    for(let a=0;a<na+ne;a++){const x=row[a]*ww;b[ix(a)]+=x*r;const Ar=A[ix(a)];for(let c=0;c<na+ne;c++)Ar[ix(c)]+=x*row[c]}}})});
 for(let a=0;a<na;a++){A[a][a]+=LI*400;b[a]-=LI*400*alpha[a]}
 VW.forEach((v,vi)=>{for(let a=0;a<ne;a++){const i=na+vi*ne+a;A[i][i]+=LE*400;b[i]-=LE*400*v.e[a]}});
 const d=solve(A.map(r=>Array.from(r)),Array.from(b));
 for(let a=0;a<na;a++)alpha[a]=Math.max(-3,Math.min(3,alpha[a]+d[a]));
 VW.forEach((v,vi)=>{for(let a=0;a<ne;a++)v.e[a]=Math.max(0,Math.min(1,v.e[a]+d[na+vi*ne+a]))});
 for(const v of VW){const S=shape(v);poseStep(v,S,vis(v,S))}
 if(it%4==3||it==13)console.log(it,VW.map(v=>v.k+':'+rms(v).toFixed(1)).join(' '));}
console.log('alpha',alpha.map(x=>x.toFixed(1)).join(' '));
for(const v of VW)console.log(v.k,'yaw/pitch/roll',v.q.slice(0,3).map(x=>(x*57.3).toFixed(1)).join(' '),'tz',Math.exp(v.q[5]).toFixed(0),'|',EX.map((e,a)=>v.e[a]>.08?e+'='+v.e[a].toFixed(2):'').filter(Boolean).join(' '));

// ---- vertex mirror map
const mir=new Int32Array(n);let worst=0;{const grid=new Map(),key=(x,y,z)=>`${Math.round(x*2)},${Math.round(y*2)},${Math.round(z*2)}`;for(let i=0;i<n;i++){const p=p3(base,i),k=key(...p);(grid.get(k)||grid.set(k,[]).get(k)).push(i)}
 for(let i=0;i<n;i++){const p=p3(base,i);let bd=9,b=i;const c=[-p[0]*2,p[1]*2,p[2]*2].map(Math.round);for(let a=-1;a<2;a++)for(let q=-1;q<2;q++)for(let r=-1;r<2;r++)for(const j of grid.get(`${c[0]+a},${c[1]+q},${c[2]+r}`)||[]){const t=p3(base,j),d=Math.hypot(t[0]+p[0],t[1]-p[1],t[2]-p[2]);if(d<bd){bd=d;b=j}}mir[i]=b;if(i<11248)worst=Math.max(worst,bd)}}
console.log('mirror worst (skin)',worst);
let V=new Float32Array(n*3);for(let i=0;i<n*3;i++){let s=base[i];for(let a=0;a<alpha.length;a++)s+=alpha[a]*ID[a][i];V[i]=s}
const sym=F=>{const G=new Float32Array(F.length);for(let i=0;i<n;i++){const m=mir[i];G[i*3]=(F[i*3]-F[m*3])/2;G[i*3+1]=(F[i*3+1]+F[m*3+1])/2;G[i*3+2]=(F[i*3+2]+F[m*3+2])/2}return G};
V=sym(V);const V0=V.slice();
// mirrored landmark index
const lp=ids.map(i=>at(base,i));const lm=lp.map(p=>{let bd=9,b=0;lp.forEach((q,j)=>{const d=Math.hypot(q[0]+p[0],q[1]-p[1],q[2]-p[2]);if(d<bd){bd=d;b=j}});return b});
const vshape=v=>ids.map((id,j)=>{const p=at(V,id);for(let a=0;a<EX.length;a++)if(v.e[a])for(let k=0;k<3;k++)p[k]+=v.e[a]*be[a][j][k];return p});
const stat=t=>console.log(t,VW.map(v=>{const S=vshape(v),w=vis(v,S);let e=0,s=0;S.forEach((p,j)=>{const q=proj(v,p);e+=w[j]*((q[0]-v.pts[j][0])**2+(q[1]-v.pts[j][1])**2);s+=w[j]});return v.k+':'+(Math.sqrt(e/s)*1000/v.W).toFixed(1)}).join(' '));
for(const v of VW)poseStep(v,vshape(v),vis(v,vshape(v)));stat('sym  ');
const SIGF=+(process.env.SIG||1.1),NZF=+(process.env.NZ||.25);
const EAR=[];for(let i=0;i<9409;i++){const p=p3(base,i);if(p[0]>8&&p[1]>-2.8&&p[1]<4&&p[2]<2)EAR.push(i)}
const et=corr[468].t[0],eb=corr[469].t[0];
function earStep(){const rows=[];let A=[[1e-6,0],[0,1e-6]],b=[0,0],r=0;for(const v of VW)if(v.mw){const T=MAN[v.k][468],L=MAN[v.k][469];const a=proj(v,p3(V,et)),c=proj(v,p3(V,eb));r+=(L[1]-T[1])/(c[1]-a[1])/2;
  for(const [p,q] of [[a,T],[c,L]]){const z=-p[4];for(let k=0;k<2;k++){const s=k?-1:1;const g=[1,2].map(w=>s*v.f*v.R[k][w]/z),e=q[k]-p[k];for(let i=0;i<2;i++){b[i]+=g[i]*e;for(let j=0;j<2;j++)A[i][j]+=g[i]*g[j]}}}}
 const d=solve(A,b);r=Math.max(.8,Math.min(1.3,r));const c=[0,1,2].map(k=>EAR.reduce((a,i)=>a+V[i*3+k],0)/EAR.length);console.log('ear move',d.map(x=>x.toFixed(2)),'scale',r.toFixed(2));
 const E=EAR.filter((_,i)=>i%6==0).map(i=>p3(V,i));const N=V.slice();
 for(let i=0;i<n;i++){const p=p3(V,i);if(p[0]<1)continue;let m=1e9;for(const e of E){const q=(p[0]-e[0])**2+(p[1]-e[1])**2+(p[2]-e[2])**2;if(q<m)m=q}const w=Math.exp(-((Math.max(0,Math.sqrt(m)-.5))**2)/(2*2.6*2.6)),w2=Math.exp(-((Math.max(0,Math.sqrt(m)-.3))**2)/(2*1.2*1.2));
  const q=[0,d[0],d[1]].map((x,k)=>p[k]+w*x+w2*(k?r-1:0)*(p[k]-c[k]));for(let k=0;k<3;k++)N[i*3+k]=q[k];const j=mir[i];N[j*3]=-q[0];N[j*3+1]=q[1];N[j*3+2]=q[2]}
 V=N}
for(let it=0;it<16;it++){if([6,8,10,12,14].includes(it))earStep();const SIG=it<8?4.5:SIGF,NZ=it<8?.6:NZF;
 const D=ids.map(()=>[0,0,0]);
 const Ss=VW.map(vshape),ws=VW.map((v,i)=>vis(v,Ss[i]));
 const N3=ids.map((id,j)=>{const A=[[0,0,0],[0,0,0],[0,0,0]],b=[0,0,0];VW.forEach((v,vi)=>{const t=proj(v,Ss[vi][j]),z=-t[4],sc=1000/v.W;if(!ws[vi][j])return;for(let k=0;k<2;k++){const g=[0,1,2].map(c=>{const u=k?t[3]:t[2];const val=v.f*(v.R[k][c]/z+u*v.R[2][c]/(z*z));return (k?-val:val)*sc});const r=(v.pts[j][k]-t[k])*sc,w=ws[vi][j]/(1+(v.mw?0:(r/25)**2));for(let a=0;a<3;a++){b[a]+=w*g[a]*r;for(let c=0;c<3;c++)A[a][c]+=w*g[a]*g[c]}}});return {A,b}});
 const sg=[-1,1,1];const Ds=ids.map((id,j)=>{const p=N3[j],q=N3[lm[j]];const A=p.A.map((r,a)=>r.map((x,c)=>x+q.A[a][c]*sg[a]*sg[c]+(a==c?(it<8?800:4000):0))),b=p.b.map((x,a)=>x+q.b[a]*sg[a]);return solve(A,b)});
 const X=ids.map(i=>at(V,i));const m=X.length;const ker=(a,b)=>Math.exp(-((a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2)/(2*SIG*SIG));
 const K=X.map((a,i)=>X.map((b,j)=>ker(a,b)+(i==j?NZ:0)));const W=[0,1,2].map(k=>solve(K.map(r=>r.slice()),Ds.map(d=>d[k])));
 for(let i=0;i<n;i++){const p=p3(V,i);for(let j=0;j<m;j++){const g=ker(p,X[j]);if(g<1e-5)continue;for(let k=0;k<3;k++)V[i*3+k]+=.8*g*W[k][j]}}
 for(const v of VW)poseStep(v,vshape(v),vis(v,vshape(v)));}
stat('rbf  ');
for(const [nm,from] of [['f06','f28'],['f00','f30']])if(!VW.find(v=>v.k==nm)){const v=views[nm],w={k:nm,W:720,H:1280,f:VW[2].f,cx:360,cy:640,pts:ids.map(i=>v.pts[i]),tz:45,e:EX.map(()=>0),w:1};w.q=VW.find(v=>v.k==from).q.slice();for(let k=0;k<3;k++)poseStep(w,vshape(w),vis(w,vshape(w)));VW.push(w)}
stat('final');writeFileSync('fit/id.bin',Buffer.from(V.buffer));writeFileSync('fit/mirror.bin',Buffer.from(mir.buffer));
writeFileSync('fit/fit.json',JSON.stringify({alpha,EX,ids,corr:ids.map(i=>({t:corr[i].t,b:corr[i].b})),views:VW.map(({k,W,H,f,cx,cy,q,e})=>({k,W,H,f,cx,cy,q,e,pts:views[k]?.pts,man:MAN[k]}))}));
{// smooth the non-rigid displacement field over the skin
 const nb=Array.from({length:n},()=>new Set());for(const f of J.faces){if(f.v[0]>=11248)continue;f.v.forEach((a,i)=>{const b=f.v[(i+1)%f.v.length];nb[a].add(b);nb[b].add(a)})}
 let D=V.map((x,i)=>x-V0[i]);const ear=new Set(EAR);for(let it=0;it<25;it++){const E=D.slice();for(let i=0;i<11248;i++){const m=nb[i];if(!m.size)continue;for(let k=0;k<3;k++){let s=0;for(const j of m)s+=D[j*3+k];E[i*3+k]=D[i*3+k]*.4+.6*s/m.size}}D=E}
 for(let i=0;i<11248*3;i++)V[i]=V0[i]+D[i]}
for(const v of VW)poseStep(v,vshape(v),vis(v,vshape(v)));
if(!VW.find(v=>v.k=='f06')){const v=views.f06,w={k:'f06',W:720,H:1280,f:VW[2].f,cx:360,cy:640,pts:ids.map(i=>v.pts[i]),q:[-.75,0,.1,1.2,0,Math.log(45)],tz:45,e:EX.map(()=>0),w:1};w.q=VW.find(v=>v.k=='f28').q.slice();for(let k=0;k<3;k++)poseStep(w,vshape(w),vis(w,vshape(w)));VW.push(w)}
stat('final');writeFileSync('fit/id.bin',Buffer.from(V.buffer));
writeFileSync('fit/fit.json',JSON.stringify({alpha,EX,ids,corr:ids.map(i=>({t:corr[i].t,b:corr[i].b})),views:VW.map(({k,W,H,f,cx,cy,q,e})=>({k,W,H,f,cx,cy,q,e,pts:views[k]?.pts,man:MAN[k]}))}));
