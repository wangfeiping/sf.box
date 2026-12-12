import {readFileSync,writeFileSync,readdirSync} from 'fs';
const D='ict/';
function verts(f){const s=readFileSync(D+f,'latin1');const out=new Float32Array(26719*3);let k=0,i=0;
 while(i<s.length&&k<out.length){let e=s.indexOf('\n',i);if(e<0)e=s.length;if(s[i]=='v'&&s[i+1]==' '){const p=s.slice(i+2,e).trim().split(/\s+/);out[k++]=+p[0];out[k++]=+p[1];out[k++]=+p[2];}i=e+1}
 if(k!=out.length)throw f+' '+k;return out}
const N=verts('generic_neutral_mesh.obj');
const s=readFileSync(D+'generic_neutral_mesh.obj','latin1').split('\n');
const vt=[],faces=[];let m='';
for(const l of s){if(l.startsWith('vt ')){const p=l.trim().split(/\s+/);vt.push([+p[1],+p[2]])}else if(l.startsWith('usemtl'))m=l.trim().split(' ')[1];else if(l.startsWith('f ')){const p=l.trim().split(/\s+/).slice(1).map(x=>x.split('/').map(n=>+n-1));faces.push({m,v:p.map(a=>a[0]),t:p.map(a=>a[1])})}}
const names=readdirSync(D).filter(f=>f.endsWith('.obj')&&f!='generic_neutral_mesh.obj').map(f=>f.slice(0,-4)).sort();
const buf=new Float32Array(N.length*(names.length+1));buf.set(N);
names.forEach((n,i)=>{const v=verts(n+'.obj');const o=N.length*(i+1);for(let k=0;k<v.length;k++)buf[o+k]=v[k]-N[k]});
writeFileSync('fit/ict.bin',Buffer.from(buf.buffer));
writeFileSync('fit/ict.json',JSON.stringify({names,vt,faces,n:26719}));
const bb=(a,b)=>{const lo=[9e9,9e9,9e9],hi=[-9e9,-9e9,-9e9];for(let i=a;i<=b;i++)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],N[i*3+k]);hi[k]=Math.max(hi[k],N[i*3+k])}return [lo,hi].map(q=>q.map(x=>+x.toFixed(2)))};
for(const [n,a,b] of [['face',0,9408],['headneck',9409,11247],['eyeL',21451,23020],['irisL',22221,23020],['eyeR',23021,24590],['lash',25351,26034]])console.log(n,JSON.stringify(bb(a,b)));
const mm={};for(const f of faces){const g=mm[f.m]??={n:0,lo:[9,9],hi:[-9,-9]};g.n++;for(const t of f.t)for(let k=0;k<2;k++){g.lo[k]=Math.min(g.lo[k],vt[t][k]);g.hi[k]=Math.max(g.hi[k],vt[t][k])}}
console.log(JSON.stringify(mm));
