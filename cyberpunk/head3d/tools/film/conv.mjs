// ICT + fit -> plain binaries for the python tools
import {J,B} from './lib.mjs';import {writeFileSync} from 'fs';
const m=['M_Face','M_BackHead'];const t=[];for(const f of J.faces)if(m.includes(f.m))for(let k=2;k<f.v.length;k++)t.push(f.v[0],f.v[k-1],f.v[k],f.t[0],f.t[k-1],f.t[k],m.indexOf(f.m));
writeFileSync('fit/tri.i32',Buffer.from(new Int32Array(t).buffer));writeFileSync('fit/vt.f32',Buffer.from(new Float32Array(J.vt.flat()).buffer));writeFileSync('fit/names.json',JSON.stringify(J.names));console.log(t.length/7,J.vt.length);const c={};for(const f of J.faces){c[f.m]??=[1e9,-1];for(const v of f.v){c[f.m][0]=Math.min(c[f.m][0],v);c[f.m][1]=Math.max(c[f.m][1],v)}}console.log(c)
