import puppeteer from 'puppeteer-core';
import http from 'http';import {readFileSync,existsSync,statSync} from 'fs';import {extname,join,normalize} from 'path';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.png':'image/png','.json':'application/json'};
export async function open(root,w=1000,h=1000){
 const srv=http.createServer((q,r)=>{const p=join(root,normalize(decodeURIComponent(q.url.split('?')[0])));if(!existsSync(p)||statSync(p).isDirectory()){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':types[extname(p)]||'application/octet-stream'});r.end(readFileSync(p))});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,protocolTimeout:600000,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--allow-file-access-from-files',`--window-size=${w},${h}`]});
 const page=await b.newPage();await page.setViewport({width:w,height:h});
 page.on('pageerror',e=>console.log('PAGEERR',String(e).slice(0,1500)));page.on('console',m=>{if(['error','warn','warning','log'].includes(m.type()))console.log('C:',m.text().slice(0,900))});
 return {page,url:`http://127.0.0.1:${srv.address().port}/`,close:async()=>{await b.close();srv.close()}};
}
