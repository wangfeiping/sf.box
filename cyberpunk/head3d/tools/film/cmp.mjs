// node tool/cmp.mjs views out.png  : reference | render from the fitted camera | wireframe-free blink overlay
import {open} from './chrome.mjs';import {readFileSync,writeFileSync} from 'fs';import {execFileSync} from 'child_process';import {R3} from './lib.mjs';
const want=process.argv[2].split(','),out=process.argv[3];const fit=JSON.parse(readFileSync('fit/fit.json'));const H=+(process.env.H||900);
const {page,url,close}=await open('.',Math.round(H*9/16),H);await page.evaluateOnNewDocument(()=>{window.__MANUAL=1;window.__KEEP=1;window.__DPR=1});
await page.goto(url+'app/index.html');await page.waitForFunction('window.__ready||document.getElementById("err").textContent',{timeout:110000});
const er=await page.evaluate(()=>document.getElementById('err').textContent);if(er)console.log('err',er);await page.addStyleTag({content:'body>*:not(canvas){visibility:hidden!important}canvas{visibility:visible!important}'});
const fl=[];for(const k of want){const v=fit.views.find(v=>v.k==k);const w=Math.round(H*v.W/v.H);await page.setViewport({width:w,height:H});await new Promise(r=>setTimeout(r,200));
 await page.evaluate((v,R,o)=>{const s=__head,T=s.T;s.freeze=true;s.nextBlink=1e9;s.yawT=0;s.yaw=0;s.smileOn=o.smile;s.forceBlink=null;s.mx=0;s.my=0;
  s.view=(b,c)=>{b.matrixAutoUpdate=false;b.matrix.set(...R[0],0,...R[1],0,...R[2],0,0,0,0,1);b.matrixWorldNeedsUpdate=true;c.position.set(-v.q[3],-v.q[4],Math.exp(v.q[5]));c.rotation.set(0,0,0);c.fov=2*Math.atan(.5*v.H/v.f)*180/Math.PI;c.aspect=v.W/v.H;c.updateProjectionMatrix();c.updateMatrixWorld();s.noTurn=true};s.bare=o.bare;__step(60)},v,R3(v.q[0],v.q[1],v.q[2]),{smile:k=='smile',bare:+(process.env.BARE||0)});
 await page.screenshot({path:`${process.env.PRE||'cmp'}_${k}.png`});execFileSync('ffmpeg',['-v','error','-y','-i',v.file,'-i',`${process.env.PRE||'cmp'}_${k}.png`,'-filter_complex',`[0]scale=${w}:${H}[a];[1]scale=${w}:${H}[b];[a][b]hstack`,`cmpp_${k}.png`]);fl.push('-i',`cmpp_${k}.png`)}
execFileSync('ffmpeg',['-v','error','-y',...fl,'-filter_complex',want.length>1?`hstack=${want.length}`:'null',out]);await close();
