import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {launchOwnedEdge} from './roadmap-browser.mjs';
const root=path.resolve('.');const out=path.join(root,'docs/qa/reader');await mkdir(out,{recursive:true});
const b=await launchOwnedEdge(root);const report={method:'isolated native Edge CDP, injected local standalone document',businessTests:'NOT_RUN',checks:[]};
try {
const html=await readFile(path.join(root,'docs/index.html'),'utf8');
const {frameTree}=await b.page.send('Page.getFrameTree');
await b.page.send('Page.setDocumentContent',{frameId:frameTree.frame.id,html});
for(const [width,height] of [[1600,1000],[768,1024],[390,844]]){
await b.page.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
const result=await b.page.evaluate('(()=>({title:document.title,chapterCount:document.querySelectorAll(".chapter").length,active:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).map(e=>e.dataset.doc),pageWidth:document.documentElement.scrollWidth,viewport:innerWidth,bodyText:document.body.innerText.slice(0,90)}))()');
report.checks.push({type:'viewport',width,height,...result,noPageHorizontalOverflow:result.pageWidth<=width+1});
report.checks.push({type:'allChaptersOverflow',width,result:await b.page.evaluate('(()=>{const rows=[];for(const btn of document.querySelectorAll("nav button[data-doc]")){btn.click();rows.push({doc:btn.dataset.doc,scroll:document.documentElement.scrollWidth,viewport:innerWidth})}document.querySelector("nav button[data-doc=scope]").click();return rows})()')});
const shot=await b.page.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,'reader-'+width+'.png'),Buffer.from(shot.data,'base64'));
}
report.checks.push({type:'chapterNavigation',result:await b.page.evaluate('(()=>{document.querySelector("nav button[data-doc=finance]").click();return {title:document.title,visible:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).map(e=>e.dataset.doc),hash:location.hash}})()')});
report.checks.push({type:'search',result:await b.page.evaluate('(()=>{let s=document.getElementById("search");s.value="FR-PAY-004";s.dispatchEvent(new Event("input",{bubbles:true}));const hit=document.querySelector("#search-results button");const title=hit?.textContent;hit?.click();return {matches:document.querySelectorAll("#search-results button").length,title,visible:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).map(e=>e.dataset.doc),hash:location.hash}})()')});
report.checks.push({type:'traceNavigation',result:await b.page.evaluate('(()=>{document.querySelector("nav button[data-doc=trace]").click();return {visible:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).map(e=>e.dataset.doc),rows:document.querySelector("#doc-trace").querySelectorAll("tbody tr").length}})()')});
report.checks.push({type:'mobileMenu',result:await b.page.evaluate('(()=>{const s=document.getElementById("sidebar");const before=s.inert;document.getElementById("menu").click();const open=!s.inert&&document.body.classList.contains("menu-open");document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return {closedInitially:before,opened:open,closedAfterEscape:s.inert,focusReturned:document.activeElement.id==="menu"}})()')});
report.status=report.checks.filter(c=>c.type==='viewport').every(c=>c.noPageHorizontalOverflow&&c.chapterCount===8)&&report.checks.filter(c=>c.type==='allChaptersOverflow').every(c=>c.result.every(r=>r.scroll<=r.viewport+1))&&report.checks.find(c=>c.type==='search').result.matches>0?'pass':'fail';
} catch(e) {report.status='error';report.error=String(e);process.exitCode=1;} finally {report.cleanup=await b.cleanup();await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify(report));
