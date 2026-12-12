import {open} from './chrome.mjs';import {writeFileSync,readdirSync} from 'fs';
const {page,url,close}=await open('..');await page.goto(url+'tools/detect.html');await page.waitForFunction('window.ready',{timeout:120000});
const out={};
for(const f of readdirSync('frames').filter(x=>x.endsWith('.png'))){const r=await page.evaluate(u=>detImg(u),'/work/frames/'+f);out[f.slice(0,-4)]=r;const b=r?.bs;console.log(f,r?`n${r.n} spread ${r.spread.toFixed(2)} nose ${r.pts[1].map(x=>x.toFixed(0))} blink ${b.eyeBlinkLeft} ${b.eyeBlinkRight} smile ${b.mouthSmileLeft}`:'none')}
writeFileSync('fit/views.json',JSON.stringify(out));
const g={};for(const y of [0,.35,-.35]){const r=await page.evaluate(y=>renderICT(y,0),y);if(!r){console.log('ict none',y);continue}writeFileSync(`fit/ict_${y}.png`,Buffer.from(r.png.split(',')[1],'base64'));delete r.png;g[y]=r;console.log('ict',y,r.n,r.spread.toFixed(2),JSON.stringify(r.bs).slice(0,300))}
writeFileSync('fit/ictdet.json',JSON.stringify(g));await close();
