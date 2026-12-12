import {open} from './chrome.mjs';import {writeFileSync,readdirSync} from 'fs';
const {page,url,close}=await open('.');await page.goto(url+'detect2.html');await page.waitForFunction('window.ready',{timeout:120000});
const out={};for(const f of readdirSync('br')){const r=await page.evaluate(u=>detImg(u),'br/'+f);if(!r){console.log(f,'none');continue}out[+f.slice(0,3)]=r;console.log(f,r.n,r.spread.toFixed(2),r.bs.eyeBlinkLeft,r.bs.eyeBlinkRight,r.pts[1].slice(0,2).map(x=>x|0)+'')}
writeFileSync('fit/vb.json',JSON.stringify(out));await close();
