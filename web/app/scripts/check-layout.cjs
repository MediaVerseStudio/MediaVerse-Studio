// Development aid: opens every page and tab of the real program, on a COPY of a data folder, at several window sizes, and lists boxes that shrank to their words, run
// off the window, stick out of their parent, stand unevenly in a list, overlap or cut their text. Also saves a picture of each. Nothing is changed; leave
// library-share.json out of the copy, so that no TV or phone finds it. Build first: npm run build.
// Run: npx electron scripts/check-layout.cjs <data-folder-copy> <output-dir> [sizes] [review tabs] [seconds to wait for slow tabs]
// Expected: only "OVERLAP input.ft-input…" (narrow number boxes in Fix tags, whose overhang is hidden by their cell).
const { app, BrowserWindow } = require("electron"); const fs=require("node:fs"), path=require("node:path");
const [data,out,sizes="1000x900,1400x900,1932x1300,2560x1300",onlyTabs="",slowSeconds="0"]=process.argv.slice(2); fs.mkdirSync(out,{recursive:true}); app.setPath("userData",path.resolve(data)); require("../electron/main.js");
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const audit=`(()=>{ const found=new Map(); const note=(k,t)=>{ if(!found.has(k)) found.set(k,{n:0,t}); found.get(k).n++; };
 const name=(e)=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+[...e.classList].slice(0,2).map(c=>'.'+c).join('');
 const shown=(e)=>e.checkVisibility?.({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length;
 const page=document.querySelector('main')||document.body; const all=[...page.querySelectorAll('*')].filter(e=>!(e instanceof SVGElement)&&shown(e));
 if(document.documentElement.scrollWidth>innerWidth+1) note('page scrolls sideways',document.documentElement.scrollWidth+'>'+innerWidth);
 for(const e of all){ const r=e.getBoundingClientRect(); const p=e.parentElement, ps=getComputedStyle(p), s=getComputedStyle(e);
  if(s.position==='absolute'||s.position==='fixed') continue;
  const m=e.computedStyleMap(); const auto=m.get('margin-left')?.toString()==='auto'&&m.get('margin-right')?.toString()==='auto';
  const col=(ps.display.includes('flex')&&ps.flexDirection.startsWith('column'))||ps.display.includes('grid');
  if(auto&&col&&m.get('width')?.toString()==='auto'){ const max=parseFloat(s.maxWidth)||1e9; const room=p.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight); if(r.width<Math.min(max,room)-4) note('SHRUNK '+name(e)+' in '+name(p),Math.round(r.width)+' of '+Math.round(Math.min(max,room))); }
  let clip=false; for(let a=e.parentElement;a&&a!==document.body;a=a.parentElement){ const o=getComputedStyle(a).overflowX; if(o!=='visible'){clip=true;break;} }
  if(!clip&&r.width>0&&(r.right>innerWidth+2||r.left<-2)) note('OFF SCREEN '+name(e),Math.round(r.left)+'..'+Math.round(r.right));
  const pr=p.getBoundingClientRect(); if(!clip&&r.width>0&&(r.right>pr.right+3)&&ps.display!=='inline'&&parseFloat(s.marginRight)>=0) note('STICKS OUT '+name(e)+' of '+name(p),'by '+Math.round(r.right-pr.right));
  if((s.overflowX==='hidden'||s.overflowX==='clip')&&s.textOverflow!=='ellipsis'&&e.scrollWidth>e.clientWidth+3&&e.childElementCount===0&&e.textContent.trim()) note('CUT TEXT '+name(e),e.textContent.trim().slice(0,40));
  if(/^(BUTTON|H[1-4]|LABEL)$/.test(e.tagName)&&e.scrollWidth>e.clientWidth+3&&s.display!=='inline'&&s.overflowX==='visible') note('TEXT WIDER THAN '+name(e),e.textContent.trim().slice(0,40));
 }
 for(const p of all.filter(e=>e.childElementCount>1)){ const kids=[...p.children].filter(c=>shown(c)&&/^(SECTION|ARTICLE|DIV|LI|P|FIELDSET)$/.test(c.tagName)); if(kids.length<2) continue; const by={}; for(const k of kids) (by[k.className]??=[]).push(k.getBoundingClientRect());
   for(const [c,rs] of Object.entries(by)){ if(rs.length<2||!c) continue; const stacked=rs.every((r,i)=>!i||r.top>=rs[i-1].bottom-2); const ls=rs.map(r=>Math.round(r.left)); if(stacked&&Math.max(...ls)-Math.min(...ls)>3) note('UNEVEN .'+c+' in '+name(p),'left '+Math.min(...ls)+'..'+Math.max(...ls)); } }
 const ks=[...page.querySelectorAll('button,input,select,a')].filter(shown).filter(e=>getComputedStyle(e).position==='static'); for(let i=0;i<Math.min(ks.length,400);i++){ const a=ks[i].getBoundingClientRect(); for(let j=i+1;j<Math.min(ks.length,i+8);j++){ if(ks[i].contains(ks[j])) continue; const b=ks[j].getBoundingClientRect(); const w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top); if(w>4&&h>4) note('OVERLAP '+name(ks[i])+' '+name(ks[j]),(ks[i].textContent||'').trim().slice(0,20)+' / '+(ks[j].textContent||'').trim().slice(0,20)); } }
 return [...found].map(([k,v])=>k+' x'+v.n+' ('+v.t+')'); })()`;
app.whenReady().then(async()=>{ try{
 let w; for(let i=0;i<100&&!w;i++){[w]=BrowserWindow.getAllWindows(); await wait(100);} w.webContents.setAudioMuted(true); w.setPosition(-9000,0);
 const run=(c)=>w.webContents.executeJavaScript(c).catch(e=>'ERR '+e.message.slice(0,80)); await wait(3500);
 const seen=new Map(); let W0=0,H0=0; w.webContents.debugger.attach('1.3'); const only=onlyTabs.split(',').filter(Boolean); const slow=Number(slowSeconds);
 const look=async(label,shoot)=>{ const iw=await run('innerWidth'); if(iw!==W0) console.log('WRONG WIDTH',label,iw); const r=await run(audit); for(const t of Array.isArray(r)?r:[r]){ const k=t.replace(/ x\d+ .*$/,''); if(!seen.has(k)) seen.set(k,[t,[]]); seen.get(k)[1].push(label);} if(shoot) fs.writeFileSync(path.join(out,label.replace(/[ :/]/g,'-')+'.png'),Buffer.from((await w.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data,'base64')); };
 for(const size of sizes.split(',')){ const [W,H]=size.split('x').map(Number); await w.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:1,mobile:false}); await wait(300); W0=W; H0=H;
  const go=async(sel,ms=900)=>{ const ok=await run(`(()=>{const b=document.querySelector(${JSON.stringify(sel)}); if(!b||b.hidden) return false; b.click(); return true})()`); await wait(ms); return ok; };
  for(const p of ['home','rip']) if(!only.length&&await go(`[data-page=${p}]`)) await look(`${W} ${p}`,true);
  await go('[data-page=library]'); const tabs=await run(`[...document.querySelectorAll('#library-page [role=tab], #library-page .lib-tab')].length`)||0;
  for(let i=0;i<Math.max(1,tabs);i++){ await run(`[...document.querySelectorAll('#library-page [role=tab], #library-page .lib-tab')][${i}]?.click()`); await wait(700); await look(`${W} library${i}`,true); }
  await go('[data-page=review]'); for(const t of ['flagged','fixtags','artists','ids','match','missing','audit','artwork','lyrics','ear','defects']) if((!only.length||only.includes(t))&&await go(`[data-review=${t}]`,t==='fixtags'?1800:900)){ for(let q=0;q<slow&&await run(`/so far|Checking songs/.test(document.querySelector('#review-page').innerText)`);q++) await wait(1000); if(t==='fixtags'){ await run(`[...document.querySelectorAll('.ft-actions button')].find(b=>b.textContent==='Show files')?.click()`); await wait(400); await run(`[...document.querySelectorAll('.ft-actions button')].find(b=>b.textContent.startsWith('Other editions'))?.click()`); await wait(400);} await look(`${W} review-${t}`,true); }
  await go('[data-page=settings]'); for(const s of await run(`[...document.querySelectorAll('[data-settings-section]')].map(b=>b.dataset.settingsSection)`)) if(await go(`[data-settings-section=${s}]`,500)) await look(`${W} settings-${s}`,true);
 }
 for(const [,[t,where]] of seen) console.log(t,'|',where.length>5?where.slice(0,4).join(', ')+' +'+(where.length-4):where.join(', ')); console.log('done');
}catch(e){console.error('failed',e);} finally{app.exit(0);} });
