const {chromium}=require('playwright');
const boards=['PhoneHome','PhoneHomeLight','PhoneMenu','PhoneProject','PhoneThread','ProjectPhone'];
(async()=>{const b=await chromium.launch({channel:'chrome'});const p=await b.newPage({viewport:{width:390,height:844}});
for(const n of boards){await p.goto('file://'+process.cwd()+'/canvas/project/'+n+'.dc.html');await p.waitForTimeout(700);
const r=await p.evaluate(()=>{const out=[];for(const el of document.querySelectorAll('*')){const cs=getComputedStyle(el);const rr=el.getBoundingClientRect();
if(rr.top<640||rr.height<30||rr.height>120)continue; if(parseFloat(cs.borderTopLeftRadius)<14)continue;
const pt=parseFloat(cs.paddingTop)+parseFloat(cs.borderTopWidth),pb=parseFloat(cs.paddingBottom)+parseFloat(cs.borderBottomWidth);
const innerC=rr.top+pt+(rr.height-pt-pb)/2;
for(const c of el.children){const cr=c.getBoundingClientRect();if(cr.height<8)continue;const off=(cr.top+cr.height/2)-innerC;
const over=cr.height-(rr.height-pt-pb);
if(Math.abs(off)>0.6||over>0.5)out.push({pill:(el.getAttribute('aria-label')||el.tagName)+' h'+rr.height+' bs:'+cs.boxSizing,child:(c.textContent||c.getAttribute('aria-label')||'').trim().slice(0,20),h:cr.height,off:+off.toFixed(1),over:+over.toFixed(1)});}}return out});
console.log(n, r.length?JSON.stringify(r):'ok');}
await b.close()})();
