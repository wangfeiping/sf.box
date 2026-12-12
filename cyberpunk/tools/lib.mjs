import {readFileSync} from 'fs';
export const J=JSON.parse(readFileSync('fit/ict.json'));const raw=readFileSync('fit/ict.bin');export const B=new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length));
export const n=J.n;export const base=B.subarray(0,n*3);export const sh=name=>{const i=J.names.indexOf(name);if(i<0)throw name;return B.subarray(n*3*(i+1),n*3*(i+2))};
export const bin=(f,T=Float32Array)=>{const r=readFileSync(f);return new T(r.buffer.slice(r.byteOffset,r.byteOffset+r.length))};
export const R3=(y,p,r)=>{const cy=Math.cos(y),sy=Math.sin(y),cp=Math.cos(p),sp=Math.sin(p),cr=Math.cos(r),sr=Math.sin(r);const Ry=[[cy,0,sy],[0,1,0],[-sy,0,cy]],Rx=[[1,0,0],[0,cp,-sp],[0,sp,cp]],Rz=[[cr,-sr,0],[sr,cr,0],[0,0,1]];const m=(A,B)=>A.map(r=>[0,1,2].map(j=>r[0]*B[0][j]+r[1]*B[1][j]+r[2]*B[2][j]));return m(Rz,m(Rx,Ry))};
export const proj=(P,v)=>{const R=P.R??=R3(P.q[0],P.q[1],P.q[2]),x=R[0][0]*v[0]+R[0][1]*v[1]+R[0][2]*v[2]+P.q[3],y=R[1][0]*v[0]+R[1][1]*v[1]+R[1][2]*v[2]+P.q[4],z=R[2][0]*v[0]+R[2][1]*v[1]+R[2][2]*v[2]-Math.exp(P.q[5]);return [P.cx+P.f*x/-z,P.cy-P.f*y/-z,-z]};
export const shapeOf=(V,EX,e)=>{const O=V.slice();EX.forEach((nm,a)=>{if(e?.[a]>.001){const D=sh(nm);for(let i=0;i<O.length;i++)O[i]+=e[a]*D[i]}});return O};
export const tris=ms=>{const t=[];for(const f of J.faces)if(ms.includes(f.m))for(let k=2;k<f.v.length;k++)t.push([f.v[0],f.v[k-1],f.v[k],f.t[0],f.t[k-1],f.t[k]]);return t};
