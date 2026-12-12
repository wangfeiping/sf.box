import {readFileSync,writeFileSync} from 'fs';import {execFileSync} from 'child_process';
import {g15,B20,C20,B00} from './circuit.mjs';import {J,bin,proj,shapeOf,tris,sh,base} from './lib.mjs';
const V=bin('fit/id.bin'),mir=bin('fit/mirror.bin',Int32Array),fit=JSON.parse(readFileSync('fit/fit.json'));
const sm=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)};let seed=7;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
const S=11248,LB=25351,LN=26719-25351;{const J0=sh('jawOpen');for(let i=0;i<V.length;i++)V[i]-=0*J0[i]} // relaxed but closed lips
const p3=i=>[V[i*3],V[i*3+1],V[i*3+2]];
const FT=tris(['M_Face']).filter(t=>Math.max(t[0],t[1],t[2])<S),BT=tris(['M_BackHead']).filter(t=>Math.max(t[0],t[1],t[2])<S);
// --- eyes: sphere fit on the sclera back/side vertices
const eyes=[[21451,22220],[23021,23790]].map(([a,b])=>{let A=Array.from({length:4},()=>[0,0,0,0]),B=[0,0,0,0];for(let i=a;i<=b;i++){const p=p3(i),r=[2*p[0],2*p[1],2*p[2],1],q=p[0]**2+p[1]**2+p[2]**2;for(let x=0;x<4;x++){B[x]+=r[x]*q;for(let y=0;y<4;y++)A[x][y]+=r[x]*r[y]}}
 for(let i=0;i<4;i++){let p=i;for(let r=i+1;r<4;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;[A[i],A[p]]=[A[p],A[i]];[B[i],B[p]]=[B[p],B[i]];for(let r=0;r<4;r++)if(r!=i){const f=A[r][i]/A[i][i];for(let c=0;c<4;c++)A[r][c]-=f*A[i][c];B[r]-=f*B[i]}}
 const c=[0,1,2].map(i=>B[i]/A[i][i]);const R=Math.sqrt(B[3]/A[3][3]+c[0]**2+c[1]**2+c[2]**2);let e=0;for(let i=a;i<=b;i++)e=Math.max(e,Math.abs(Math.hypot(...p3(i).map((x,k)=>x-c[k]))-R));console.log('eye',c.map(x=>x.toFixed(2)),'R',R.toFixed(3),'max dev',e.toFixed(3));return {c,R}});
const EAR=[];for(let i=0;i<9409;i++){const x=Math.abs(base[i*3]),y=base[i*3+1],z=base[i*3+2];if(x>8&&y>-2.8&&y<4&&z<2)EAR.push(i)}const EL=EAR.filter(i=>V[i*3]>0);const eb=[0,1,2].map(k=>[Math.min(...EL.map(i=>V[i*3+k])),Math.max(...EL.map(i=>V[i*3+k]))]);console.log('ear bbox',JSON.stringify(eb.map(a=>a.map(x=>+x.toFixed(1)))));
// --- normals
const Nn=new Float32Array(S*3);for(const t of [...FT,...BT]){const a=p3(t[0]),b=p3(t[1]),c=p3(t[2]);const u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]);const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];for(let i=0;i<3;i++)for(let k=0;k<3;k++)Nn[t[i]*3+k]+=n[k]}
for(let i=0;i<S;i++){const l=Math.hypot(Nn[i*3],Nn[i*3+1],Nn[i*3+2])||1;for(let k=0;k<3;k++)Nn[i*3+k]/=l}
// --- ambient occlusion (depth buffers from many directions)
const ao=new Float32Array(S),aw=new Float32Array(S);{const D=160,R=360;for(let d=0;d<D;d++){const z=1-2*(d+.5)/D,ph=d*2.399963,r=Math.sqrt(1-z*z);const w=[r*Math.cos(ph),z,r*Math.sin(ph)];const up=Math.abs(w[1])<.9?[0,1,0]:[1,0,0];const cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],nm=a=>{const l=Math.hypot(...a);return a.map(x=>x/l)};const u=nm(cr(up,w)),v=cr(w,u);const dt=(a,i)=>a[0]*V[i*3]+a[1]*V[i*3+1]+a[2]*V[i*3+2];const s=R/44;
  const Z=new Float32Array(R*R).fill(-1e9),X=new Float32Array(S),Y=new Float32Array(S),Q=new Float32Array(S);for(let i=0;i<S;i++){X[i]=(dt(u,i)+22)*s;Y[i]=(dt(v,i)+22+3*v[1])*s;Q[i]=dt(w,i)}
  for(const t of [...FT,...BT]){const [a,b,c]=t;const x0=Math.max(0,Math.ceil(Math.min(X[a],X[b],X[c])-.5)),x1=Math.min(R-1,Math.floor(Math.max(X[a],X[b],X[c])+.5)),y0=Math.max(0,Math.ceil(Math.min(Y[a],Y[b],Y[c])-.5)),y1=Math.min(R-1,Math.floor(Math.max(Y[a],Y[b],Y[c])+.5));const de=(Y[b]-Y[c])*(X[a]-X[c])+(X[c]-X[b])*(Y[a]-Y[c]);if(Math.abs(de)<1e-7)continue;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const l=((Y[b]-Y[c])*(x-X[c])+(X[c]-X[b])*(y-Y[c]))/de,m=((Y[c]-Y[a])*(x-X[c])+(X[a]-X[c])*(y-Y[c]))/de,n=1-l-m;if(l<-.01||m<-.01||n<-.01)continue;const q=l*Q[a]+m*Q[b]+n*Q[c];if(q>Z[y*R+x])Z[y*R+x]=q}}
  for(let i=0;i<S;i++){const c=Nn[i*3]*w[0]+Nn[i*3+1]*w[1]+Nn[i*3+2]*w[2];if(c<=.02)continue;const x=Math.round(X[i]),y=Math.round(Y[i]);aw[i]+=c;if(x<0||y<0||x>=R||y>=R||Z[y*R+x]<Q[i]+.22)ao[i]+=c}}
 for(let i=0;i<S;i++)ao[i]=aw[i]?ao[i]/aw[i]:0}
// --- hair region seen in profile (frame 22)
const v22=fit.views.find(v=>v.k=='v134');const inP=(p,x,y)=>{let c=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const [a,b]=p[i],[d,e]=p[j];if((b>y)!=(e>y)&&x<(d-a)*(y-b)/(e-b)+a)c=!c}return c};
const dP=(p,x,y,cl=true)=>{let m=1e9;for(let i=cl?0:1;i<p.length;i++){const [ax,ay]=p[(i+p.length-1)%p.length],[bx,by]=p[i];const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));m=Math.min(m,Math.hypot(x-ax-t*dx,y-ay-t*dy))}return m};
const ear=new Set(EAR);const scalp=new Float32Array(S);JSON.parse(readFileSync('fit/scalp.json')).forEach((x,i)=>scalp[i]=x);
// --- morph targets
const M={blinkL:{eyeBlink_L:1},blinkR:{eyeBlink_R:1},upL:{eyeLookUp_L:1},upR:{eyeLookUp_R:1},downL:{eyeLookDown_L:1},downR:{eyeLookDown_R:1},outL:{eyeLookOut_L:1},inL:{eyeLookIn_L:1},outR:{eyeLookOut_R:1},inR:{eyeLookIn_R:1},
 smile:{mouthSmile_L:.62,mouthSmile_R:.62,mouthPress_L:.5,mouthPress_R:.5,mouthDimple_L:.35,mouthDimple_R:.35,cheekSquint_L:.4,cheekSquint_R:.4},squint:{eyeSquint_L:1,eyeSquint_R:1},brow:{browInnerUp_L:.5,browInnerUp_R:.5,browOuterUp_L:.5,browOuterUp_R:.5}};
const use=[];for(let i=0;i<S;i++)use.push(i);for(let i=0;i<LN;i++)use.push(LB+i);const VN=use.length;
const morphs=[];for(const k in M){const D=new Float32Array(VN*3);for(const e in M[k]){const s=sh(e);use.forEach((v,i)=>{for(let c=0;c<3;c++)D[i*3+c]+=M[k][e]*s[v*3+c]})}
 // the fitted mesh is strictly symmetric; drop noise and store sparsely
 const idx=[],val=[];for(let i=0;i<VN;i++)if(Math.hypot(D[i*3],D[i*3+1],D[i*3+2])>.002){idx.push(i);val.push(D[i*3],D[i*3+1],D[i*3+2])}morphs.push({name:k,idx,val})}
// --- render vertices: split at UV seams
const rv=[],ruv=[],map=new Map(),fi=[],bi=[];const add=(v,t)=>{const k=v+'/'+t;let i=map.get(k);if(i===undefined){i=rv.length;map.set(k,i);rv.push(v);ruv.push(t<0?-1:J.vt[t][0],t<0?-1:J.vt[t][1])}return i};
for(const t of FT)fi.push(add(t[0],t[3]),add(t[1],t[4]),add(t[2],t[5]));for(const t of BT)bi.push(add(t[0],-1),add(t[1],-1),add(t[2],-1));
// --- lashes: strips with (along, base->tip)
const lf=J.faces.filter(f=>f.m=='M_EyeLashes');const luv=new Float32Array(LN*2),li=[];{const par=new Int32Array(LN).map((_,i)=>i);const find=i=>par[i]==i?i:(par[i]=find(par[i]));const vt=new Map();for(const f of lf){for(let k=0;k<f.v.length;k++){par[find(f.v[k]-LB)]=find(f.v[0]-LB);vt.set(f.v[k]-LB,J.vt[f.t[k]])}for(let k=2;k<f.v.length;k++)li.push(f.v[0]-LB,f.v[k-1]-LB,f.v[k]-LB)}
 const g={};for(let i=0;i<LN;i++)(g[find(i)]??=[]).push(i);let n=0;for(const k in g){const a=g[k];const us=a.map(i=>vt.get(i)[0]),vs=a.map(i=>vt.get(i)[1]);const u0=Math.min(...us),u1=Math.max(...us),v0=Math.min(...vs),v1=Math.max(...vs);const e=V[(LB+a[0])*3]>0?eyes[0]:eyes[1];const dist=q=>{const s=a.filter(i=>Math.abs(vt.get(i)[1]-q)<1e-3);return s.reduce((x,i)=>x+Math.hypot(...p3(LB+i).map((y,c)=>y-e.c[c])),0)/s.length};const flip=dist(v1)<dist(v0);const my=a.reduce((x,i)=>x+V[(LB+i)*3+1],0)/a.length;n++;
  for(const i of a){luv[i*2]=(vt.get(i)[0]-u0)/(u1-u0)+n*2+(my<e.c[1]?100:0);let t=(vt.get(i)[1]-v0)/(v1-v0);luv[i*2+1]=flip?1-t:t}}console.log('lash strips',n)}
// --- circuit relief, modelled in the image planes the hardware was photographed in
const rel={t:[],b:[],h:[],uv:[],i:[]};
function relief(k,polys,cables,step,cr,ch){const v=fit.views.find(x=>x.k==k);delete v.R;const Sh=shapeOf(V,fit.EX,v.e);const X=[],D=[];fit.ids.forEach((id,i)=>{const c=fit.corr[i];const q=[0,1,2].map(a=>c.b[0]*Sh[c.t[0]*3+a]+c.b[1]*Sh[c.t[1]*3+a]+c.b[2]*Sh[c.t[2]*3+a]);const p=proj(v,q);const t=v.man?v.man[id]:v.pts?.[id];if(!t)return;const d=[t[0]-p[0],t[1]-p[1]];if(Math.hypot(...d)>36)return;X.push(p);D.push(d)});
 // same warp as the bake, evaluated by the bake itself and stored there
 const W=JSON.parse(readFileSync(`fit/warp_${k}.json`));const warp=(x,y)=>{const a=Math.max(0,Math.min(W.gw-1.01,x/16)),b=Math.max(0,Math.min(W.gh-1.01,y/16)),i=a|0,j=b|0,f=a-i,h=b-j,o=(j*W.gw+i)*2;return [0,1].map(c=>(W.wf[o+c]*(1-f)+W.wf[o+2+c]*f)*(1-h)+(W.wf[o+W.gw*2+c]*(1-f)+W.wf[o+W.gw*2+2+c]*f)*h)};
 const P=[];for(let i=0;i<S;i++){const p=proj(v,[Sh[i*3],Sh[i*3+1],Sh[i*3+2]]);const w=warp(p[0],p[1]);P.push([p[0]+w[0],p[1]+w[1],p[2]])}
 const all=[...polys.flatMap(q=>q.p),...cables.flat()];const x0=Math.min(...all.map(p=>p[0]))-8,x1=Math.max(...all.map(p=>p[0]))+8,y0=Math.min(...all.map(p=>p[1]))-8,y1=Math.max(...all.map(p=>p[1]))+8;const gw=Math.ceil((x1-x0)/step),gh=Math.ceil((y1-y0)/step);
 const H=new Float32Array(gw*gh);for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){const X=x0+x*step,Y=y0+y*step;let h=0;for(const q of polys)if(inP(q.p,X,Y))h=Math.max(h,q.h*sm(0,1.6,dP(q.p,X,Y)+.4));for(const c of cables){const d=dP(c,X,Y,false)/cr;if(d<1)h=Math.max(h,.02+ch*Math.sqrt(1-d*d))}H[y*gw+x]=h}
 const Z=new Float32Array(gw*gh).fill(1e9),hit=Array(gw*gh);for(const t of FT){const a=P[t[0]],b=P[t[1]],c=P[t[2]];const ar=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);if(ar>=0)continue;const X0=Math.max(0,Math.ceil((Math.min(a[0],b[0],c[0])-x0)/step)),X1=Math.min(gw-1,Math.floor((Math.max(a[0],b[0],c[0])-x0)/step)),Y0=Math.max(0,Math.ceil((Math.min(a[1],b[1],c[1])-y0)/step)),Y1=Math.min(gh-1,Math.floor((Math.max(a[1],b[1],c[1])-y0)/step));const d=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
  for(let y=Y0;y<=Y1;y++)for(let x=X0;x<=X1;x++){const X=x0+x*step,Y=y0+y*step;const l=((b[1]-c[1])*(X-c[0])+(c[0]-b[0])*(Y-c[1]))/d,m=((c[1]-a[1])*(X-c[0])+(a[0]-c[0])*(Y-c[1]))/d,n=1-l-m;if(l<-1e-4||m<-1e-4||n<-1e-4)continue;const z=l*a[2]+m*b[2]+n*c[2],o=y*gw+x;if(z<Z[o]){Z[o]=z;hit[o]={t,l,m,n}}}}
 const near=(x,y)=>{for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){const X=x+i,Y=y+j;if(X>=0&&Y>=0&&X<gw&&Y<gh&&H[Y*gw+X]>0)return true}return false};
 const id=new Int32Array(gw*gh).fill(-1);for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){const o=y*gw+x,q=hit[o];if(!q||!near(x,y))continue;id[o]=rel.h.length;rel.t.push(q.t[0],q.t[1],q.t[2]);rel.b.push(q.l,q.m);rel.h.push(H[o]>0?H[o]:-.03);rel.uv.push(...[0,1].map(c=>q.l*J.vt[q.t[3]][c]+q.m*J.vt[q.t[4]][c]+q.n*J.vt[q.t[5]][c]))}
 const n0=rel.i.length;for(let y=0;y<gh-1;y++)for(let x=0;x<gw-1;x++){const a=id[y*gw+x],b=id[y*gw+x+1],c=id[(y+1)*gw+x],d=id[(y+1)*gw+x+1];if(a<0||b<0||c<0||d<0)continue;if(Math.max(rel.h[a],rel.h[b],rel.h[c],rel.h[d])<=0)continue;const zz=[Z[y*gw+x],Z[y*gw+x+1],Z[(y+1)*gw+x],Z[(y+1)*gw+x+1]];if(Math.max(...zz)-Math.min(...zz)>.8)continue;rel.i.push(a,c,b,b,c,d)}console.log('relief',k,rel.h.length,(rel.i.length-n0)/3)}
relief('f20',B20.map(q=>({h:q.h,p:g15(q.p)})),C20.map(g15),1.8,3.6,.085);relief('f00',B00,[],1.5,1,0);
// --- signed distance grid of the head for the hair
const G=.6,lo=[-13.2,-24,-14],dim=[44,70,48];const sdf=new Float32Array(dim[0]*dim[1]*dim[2]),grd=new Int32Array(sdf.length);{const vs=[];for(let i=0;i<S;i++)vs.push(i);let o=0;for(let z=0;z<dim[2];z++)for(let y=0;y<dim[1];y++)for(let x=0;x<dim[0];x++,o++){const X=lo[0]+x*G,Y=lo[1]+y*G,Zz=lo[2]+z*G;let m=1e9,b=0;for(let i=0;i<S;i++){const a=V[i*3]-X,c=V[i*3+1]-Y,d=V[i*3+2]-Zz,q=a*a+c*c+d*d;if(q<m){m=q;b=i}}const s=(X-V[b*3])*Nn[b*3]+(Y-V[b*3+1])*Nn[b*3+1]+(Zz-V[b*3+2])*Nn[b*3+2];sdf[o]=Math.sqrt(m)*(s<0?-1:1)}}
const sd=p=>{const a=[0,1,2].map(k=>Math.max(0,Math.min(dim[k]-1.001,(p[k]-lo[k])/G)));const [i,j,k]=a.map(x=>x|0),[f,g,h]=[a[0]-i,a[1]-j,a[2]-k];const at=(x,y,z)=>sdf[((k+z)*dim[1]+j+y)*dim[0]+i+x];const l=(a,b,t)=>a+(b-a)*t;return l(l(l(at(0,0,0),at(1,0,0),f),l(at(0,1,0),at(1,1,0),f),g),l(l(at(0,0,1),at(1,0,1),f),l(at(0,1,1),at(1,1,1),f),g),h)};
const gr=p=>{const e=.35,g=[0,1,2].map(k=>{const a=p.slice(),b=p.slice();a[k]+=e;b[k]-=e;return sd(a)-sd(b)});const l=Math.hypot(...g)||1;return g.map(x=>x/l)};
// --- hair strands
const SEG=20;const strands=[],meta=[];const PART=.25;const earY=(eb[1][0]+eb[1][1])/2,earT=eb[1][1],earZ0=eb[2][0],earZ1=eb[2][1];
const tri=[...FT,...BT];const ca=[];let tot=0;for(const t of tri){const w=(scalp[t[0]]+scalp[t[1]]+scalp[t[2]])/3;const [a,b,c]=[p3(t[0]),p3(t[1]),p3(t[2])];const u=b.map((x,i)=>x-a[i]),v=c.map((x,i)=>x-a[i]);const A=Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;const top=sm(2,10,(a[1]+b[1]+c[1])/3);const cz=(a[2]+b[2]+c[2])/3,cy=(a[1]+b[1]+c[1])/3,fr=sm(3.5,6,cz)*sm(5,7.5,cy);tot+=w>.35?A*(.45+.8*top+2.2*fr)*w:0;ca.push(tot)}
const nz=a=>{const l=Math.hypot(...a)||1;return a.map(x=>x/l)};
const mixv=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
function grow(p0,n0,{lift,len}){const side=p0[0]+(rnd()-.5)*.5*sm(6,10,p0[1])>PART?1:-1;const pts=[p0.slice()];let p=p0.slice(),d=p0[2]<-1.5?nz([(rnd()-.5)*.3,-.5,-.45]):nz([side*.75,.12,-.35]);const ds=len/(SEG-1),jx=rnd(),jz=rnd()-.5;const front=p0[2]>4.5&&p0[1]>7;const rnd0=rnd();let fb=0;let tuck=false;const behind0=p0[2]<-1.5;
 for(let s=1;s<SEG;s++){const t=s/(SEG-1),sub=4;for(let q=0;q<sub;q++){let w;const top=front&&side<0?sm(4.5,9.5,p[1]):sm(8,12.5,p[1]);
   if(side>0&&!behind0){ // from the part down over the temple, then back and behind the ear
     if(p[1]<earT+.9&&p[2]<earZ0+.9)tuck=true;
     if(tuck||behind0||p[2]<earZ0-.5)w=[p[1]<-4?.04:0,-1,-.12-.1*jx];
     else{const tgt=[7.9,earT+.5+.5*jz,earZ0-.6-1.2*jx];const v=nz([tgt[0]-p[0],tgt[1]-p[1],tgt[2]-p[2]]);const sw=nz([.9,-.18,-.42]);w=mixv(v,sw,top*.8)}}
   else{ // from the part down in front of the ear and along the cheek
     const sw=front?nz([-.80,-.50+.16*jx,.10-.10*jx]):nz([-.95,-.22,-.12*(1-jx)]),dn=[-.03,-1,behind0?-.12:.02];w=mixv(dn,sw,top)}
   if(behind0){const sw=nz([side*(.22+.5*rnd0),-.55,-.5*sm(-7,-2,p[2])]);w=mixv([0,-1,p[1]>-4?-.1:0],sw,top)}
   if(behind0&&Math.abs(p0[0])<3)w[0]*=.35;
   if(p[2]<-1&&p[1]<0)w[0]-=Math.sign(p[0])*.30*sm(.6+1.2*rnd0,4.5,Math.abs(p[0]))*sm(0,-4,p[1]);
   if(p[1]<-4){const k=sm(-4,-7,p[1]),s_=Math.sign(p[0]);w[0]-=s_*.5*k*sm(3.6,5.6,Math.abs(p[0]));if(fb===0)fb=behind0||side>0?-1:1;w[2]+=fb*(Math.abs(p[2]+.2)<3.2?1.1:.25)*k}
   // weight keeps the hair close to the head
   {const D=sd(p),far=Math.max(0,D-(.25+lift*1.15));if(far>0&&p[1]>-7){const g=gr(p),k=Math.min(.9,far*.9);w=w.map((x,i)=>x-g[i]*k);w[1]-=k*.8}}
   d=nz(d.map((x,i)=>x*.66+w[i]*.34));p=p.map((x,i)=>x+d[i]*ds/sub);
   const h=.05+lift*sm(0,.10,t);
   if(p[1]<-8&&sd(p)<h+.1){const dir=p[2]<.5?-.25:.25;for(let r=0;r<8&&sd(p)<h+.1;r++)p=[p[0],p[1],p[2]+dir]}
   for(let r=0;r<2;r++){const D=sd(p);if(D<h){const g=gr(p);p=p.map((x,i)=>x+g[i]*(h-D))}}
   // hair that has reached the side of the head stays off the face
   if(p[1]<7.5){const k=sm(7.5,4.5,p[1]);const lim=side>0?(tuck?earZ0+.2:9):6.1-1.3*sm(3,-4,p[1])+.5*jx;if(p[2]>lim)p[2]+=(lim-p[2])*.3*k}}
  const prev=pts[pts.length-1];d=nz(p.map((x,i)=>x-prev[i]));if(p[1]<-20-2.5*jx){while(pts.length<SEG)pts.push(prev.map((x,i)=>x+(p[i]-prev[i])*.02*pts.length));break}pts.push(p.slice())}
 return pts}
const NS=+(process.env.NS||15000);let clump=[];
for(let n=0;n<NS;n++){const r=rnd()*tot;let a=0,b=ca.length-1;while(a<b){const m=(a+b)>>1;ca[m]<r?a=m+1:b=m}const t=tri[a];let u=rnd(),v=rnd();if(u+v>1){u=1-u;v=1-v}const w=1-u-v;const mix=(F)=>[0,1,2].map(k=>w*F[t[0]*3+k]+u*F[t[1]*3+k]+v*F[t[2]*3+k]);const p=mix(V),nn=nz(mix(Nn));if(p[1]<-6)continue;
 const layer=rnd();strands.push(grow(p.map((x,i)=>x+nn[i]*(.08*sm(8,10.5,p[1])-.05)),nn,{lift:(.08+.62*layer**1.2)*(.35+.65*sm(0,2.2,Math.abs(p[0]-PART)+Math.max(0,8-p[1]))),len:24+rnd()*12+(p[1]>4?8:0)}));meta.push([.020+.020*rnd(),rnd(),layer,0])}
// clumping: pull strands toward a random neighbour so that locks form
{const K=1500;const c=[];for(let i=0;i<K;i++)c.push((rnd()*strands.length)|0);strands.forEach((s,i)=>{let m=1e9,b=0;for(const j of c){const q=strands[j];const d=(s[0][0]-q[0][0])**2+(s[0][1]-q[0][1])**2+(s[0][2]-q[0][2])**2+.15*((s[9][0]-q[9][0])**2+(s[9][2]-q[9][2])**2);if(d<m&&Math.sign(s[6][0])==Math.sign(q[6][0])){m=d;b=j}}if(m>9)return;const q=strands[b],a=.25+.3*meta[i][1];for(let k=1;k<SEG;k++){const t=k/(SEG-1)*a;for(let c=0;c<3;c++)s[k][c]+=(q[k][c]-s[k][c])*t}})}
for(const s of strands)for(let q=0;q<3;q++)for(let i=1;i<SEG-1;i++)s[i]=s[i].map((x,c)=>x*.5+.25*(s[i-1][c]+s[i+1][c]));
for(const s of strands)for(let i=1;i<SEG;i++){if(s[i][1]<-9)continue;const h=.07+.05*Math.min(i,4)+.06*sm(8,10.5,s[i][1]);for(let r=0;r<3;r++){const D=sd(s[i]);if(D<h){const g=gr(s[i]);s[i]=s[i].map((x,c)=>x+g[c]*(h-D))}}}
// a few loose strands in front of the face, as in the video
const loose=(x0,y0,z0,pts,n,w)=>{for(let i=0;i<n;i++){const j=[(rnd()-.5)*w,(rnd()-.5)*w*.6,(rnd()-.5)*w*.5],sp=(rnd()-.5)*w*2.2;const c=[[x0,y0,z0],...pts];const out=[];for(let s=0;s<SEG;s++){const t=s/(SEG-1)*(c.length-1),k=Math.min(c.length-2,t|0),f=t-k;const P=[c[Math.max(0,k-1)],c[k],c[k+1],c[Math.min(c.length-1,k+2)]];let p=[0,1,2].map(a=>.5*((2*P[1][a])+(-P[0][a]+P[2][a])*f+(2*P[0][a]-5*P[1][a]+4*P[2][a]-P[3][a])*f*f+(-P[0][a]+3*P[1][a]-3*P[2][a]+P[3][a])*f**3));const T=s/(SEG-1);p=[p[0]+j[0]*(.2+T)+sp*T*T,p[1]+j[1],p[2]+j[2]*T];for(let r=0;r<3;r++){const D=sd(p);if(D<.18){const g=gr(p);p=p.map((x,i)=>x+g[i]*(.18-D))}}out.push(p)}for(let q=0;q<6;q++)for(let i=1;i<SEG-1;i++)out[i]=out[i].map((x,c)=>x*.5+.25*(out[i-1][c]+out[i+1][c]));strands.push(out);meta.push([.007+.006*rnd(),rnd(),1,1])}};
const ch=[0,1,2].map(k=>0);const hl=[];for(let i=0;i<S;i++)if(scalp[i]>.4&&scalp[i]<.7&&V[i*3+2]>4)hl.push(p3(i));const pick=x=>hl.reduce((a,b)=>Math.abs(b[0]-x)<Math.abs(a[0]-x)?b:a);
let h=pick(-2.4);loose(...h,[[-5.4,7.2,8.2],[-6.7,2.6,7.2],[-6.9,-2,7],[-6.5,-6,7.2],[-6.1,-9.5,7.3]],22,1.1);h=pick(-1);loose(...h,[[-4.2,8.2,9.3],[-6.2,3.8,8.6],[-6.6,-2,8.2],[-6.4,-8,8]],7,.8);h=pick(3.4);loose(...h,[[6.2,6.5,6.2],[7.5,3.4,3.2],[7.9,-1,2.2],[7.6,-6,2]],10,.9);
console.log('strands',strands.length,'hairline mid',pick(0).map(x=>x.toFixed(1)));
// --- pack
const chunks=[];let off=0;const head={};const put=(name,T,arr,extra={})=>{const a=T.from(arr);const pad=(4-off%4)%4;if(pad){chunks.push(Buffer.alloc(pad));off+=pad}head[name]={t:T.name,o:off,n:a.length,...extra};const b=Buffer.from(a.buffer,a.byteOffset,a.byteLength);chunks.push(b);off+=b.length};
const q16=(arr,s)=>Array.from(arr,x=>Math.max(-32767,Math.min(32767,Math.round(x/s))));
put('pos',Float32Array,use.flatMap(i=>p3(i)));put('rv',Uint16Array,rv);put('ruv',Float32Array,ruv);put('fi',Uint16Array,fi);put('bi',Uint16Array,bi);put('ao',Uint8Array,ao.map(x=>x*255));put('scalp',Uint8Array,scalp.map(x=>x*255));put('li',Uint16Array,li);put('luv',Float32Array,luv);
morphs.forEach(m=>{put('mi_'+m.name,Uint16Array,m.idx);put('mv_'+m.name,Int16Array,q16(m.val,1/8000),{s:1/8000})});
put('rt',Uint16Array,rel.t);put('rb',Float32Array,rel.b);put('rh',Float32Array,rel.h);put('ruv2',Float32Array,rel.uv);put('ri',Uint32Array,rel.i);
put('hair',Int16Array,q16(strands.flat(2),1/1000),{s:1/1000});put('hmeta',Float32Array,meta.flat());
const info={angles:JSON.parse(readFileSync('fit/angles.json')),light:JSON.parse(readFileSync('fit/light.json')),S,LN,SEG,eyes,morphs:morphs.map(m=>m.name),arrays:head};
writeFileSync('fit/head.bin',Buffer.concat(chunks));writeFileSync('fit/head.json',JSON.stringify(info));console.log('bin MB',(off/1e6).toFixed(2));
const b3=a=>[0,1,2].map(k=>{let l=1e9,h=-1e9;for(let i=k;i<a.length;i+=3){l=Math.min(l,a[i]);h=Math.max(h,a[i])}return [l,h].map(x=>+x.toFixed(1))});console.log('bbox',JSON.stringify(b3(V.subarray(0,S*3))));
