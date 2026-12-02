import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {launchOwnedEdge} from './roadmap-browser.mjs';
const root=path.resolve('.');const out=path.join(root,'docs/technical/qa/reader');await mkdir(out,{recursive:true});
const b=await launchOwnedEdge(root);const report={scope:'isolated native Edge local handbook UI checks only',businessTests:'NOT_RUN',checks:[]};
try{
 const html=await readFile(path.join(root,'docs/technical/index.html'),'utf8');
 const {frameTree}=await b.page.send('Page.getFrameTree');
 await b.page.send('Page.setDocumentContent',{frameId:frameTree.frame.id,html});
 for(const [width,height] of [[1600,1000],[768,1024],[390,844]]){
  await b.page.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const rows=await b.page.evaluate('(()=>{const rows=[];for(const btn of document.querySelectorAll("nav button[data-doc]")){btn.click();rows.push({doc:btn.dataset.doc,scroll:document.documentElement.scrollWidth,viewport:innerWidth,visible:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).length})}document.querySelector("nav button[data-doc=stack]").click();return rows})()');
  report.checks.push({type:'chapterResponsive',width,height,rows,passed:rows.length===11&&rows.every(r=>r.scroll<=r.viewport+1&&r.visible===1)});
  const shot=await b.page.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,'technical-'+width+'.png'),Buffer.from(shot.data,'base64'));
 }
 report.checks.push({type:'search',result:await b.page.evaluate('(()=>{const s=document.getElementById("search");s.value="ND-006";s.dispatchEvent(new Event("input",{bubbles:true}));let hit=document.querySelector("#search-results button");if(!hit){s.value="关键技术验收";s.dispatchEvent(new Event("input",{bubbles:true}));hit=document.querySelector("#search-results button")}let label=hit?.textContent;hit?.click();return {matches:document.querySelectorAll("#search-results button").length,label,visible:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).map(e=>e.dataset.doc)}})()')});
 report.checks.push({type:'mobileMenu',result:await b.page.evaluate('(()=>{const s=document.getElementById("sidebar");const before=s.inert;document.getElementById("menu").click();const opened=!s.inert&&document.body.classList.contains("menu-open");document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));return {before,opened,closed:s.inert,focus:document.activeElement.id}})()')});
 report.checks.push({type:'contractsNavigation',result:await b.page.evaluate('(()=>{document.querySelector("nav button[data-doc=api]").click();return {visible:[...document.querySelectorAll(".chapter")].filter(e=>!e.hidden).map(e=>e.dataset.doc),title:document.title}})()')});
 report.status=report.checks.filter(c=>c.type==='chapterResponsive').every(c=>c.passed)&&report.checks.find(c=>c.type==='search').result.matches>0?'pass':'fail';
}catch(e){report.status='error';report.error=String(e);process.exitCode=1}finally{report.cleanup=await b.cleanup();await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2))}
console.log(JSON.stringify(report));
