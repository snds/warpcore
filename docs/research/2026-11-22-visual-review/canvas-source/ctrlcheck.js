const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch({channel:'chrome'});const p=await b.newPage({viewport:{width:1440,height:900}});
const dir=process.argv[2];const out={};
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.dc.html'))){
 const phone=/^Phone|ProjectPhone/.test(f);await p.setViewportSize(phone?{width:390,height:844}:{width:1440,height:900});
 await p.goto('file://'+process.cwd()+'/'+dir+'/'+f);await p.waitForTimeout(400);
 const r=await p.evaluate(()=>{const o=[];const sel='button,input:not([type=checkbox]):not([type=radio]),select,[role=button],[role=switch],[role=combobox],[role=searchbox],[role=textbox]';
  for(const e of document.querySelectorAll(sel)){const s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden')continue;const rr=e.getBoundingClientRect();if(!rr.width)continue;
   if(e.closest('nav[aria-label=Tabs]'))continue;if(e.getAttribute('role')==='switch'||e.getAttribute('role')==='tab'||e.closest('[role=tablist]'))continue;
   const h=Math.round(rr.height);const field=/INPUT|SELECT|TEXTAREA/.test(e.tagName)||/combobox|searchbox|textbox/.test(e.getAttribute('role')||'');
   const circle=Math.abs(rr.width-rr.height)<1;
   if(field? h!==32 : ![28,32,44].includes(h)) o.push((field?'F ':'B ')+h+'x'+Math.round(rr.width)+' '+(e.getAttribute('aria-label')||e.textContent||e.placeholder||'').trim().replace(/\s+/g,' ').slice(0,40));}
  return o});
 if(r.length)out[f]=r;}
console.log(JSON.stringify(out,null,1));await b.close()})();
