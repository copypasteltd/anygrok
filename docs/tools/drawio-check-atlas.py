"""Object-reference, source-reference and renderer evidence checks for declared draft diagrams."""
from pathlib import Path
import xml.etree.ElementTree as ET
import json, subprocess, sys, hashlib, re, collections
from lxml import html
from PIL import Image
sys.stdout.reconfigure(encoding='utf-8')
ROOT=Path('D:/dev/copypaste/anygrok/docs');OUT=ROOT/'diagrams/drawio';QA=ROOT/'qa';SKILL=Path('C:/dsh/data/skills/ai-software-drawio')
atlas=OUT/'anygrok-logic-atlas.drawio';tree=ET.parse(atlas);manifest=json.loads((OUT/'manifest.json').read_text(encoding='utf-8'));results=[];assertions=[];issues=[]
def assertion(name,ok,evidence):
 assertions.append({'check':name,'passed':bool(ok),'evidence':evidence})
 if not ok:issues.append(name)
for d in tree.getroot().findall('diagram'):
 pid=d.get('id');cells=d.findall('.//mxCell');ids={c.get('id'):c for c in cells};edges=[c for c in cells if c.get('edge')=='1'];nodes=[c for c in cells if c.get('data-kind')=='node'];pairs={(c.get('source'),c.get('target')) for c in edges}
 defects=[]
 if len(ids)!=len(cells):defects.append('duplicate IDs')
 for c in cells:
  cid=c.get('id')
  if cid in ['0','1']:continue
  if c.get('parent') not in ids:defects.append(cid+' invalid parent')
  if not c.get('data-owner') or not c.get('data-source-ref'):defects.append(cid+' missing owner/provenance')
  if c.get('edge')=='1':
   for k in ['source','target']:
    if c.get(k) not in ids:defects.append(cid+' dangling '+k)
   g=c.find('mxGeometry')
   if g is None or g.get('relative')!='1':defects.append(cid+' invalid edge geometry')
  if c.get('data-kind')=='node' and not c.get('data-object-ref'):defects.append(cid+' missing object-ref')
 refs=sorted({r.strip() for c in cells for r in c.get('data-source-ref','').split(' ; ') if r.strip()})
 for ref in refs:
  match=re.fullmatch(r'docs/([^#]+)#L(\d+)-L?(\d+)',ref)
  if not match:defects.append('malformed source ref '+ref);continue
  path=ROOT/match.group(1)
  if not path.is_file():defects.append('missing source '+ref);continue
  count=len(path.read_text(encoding='utf-8').splitlines())
  if not (1<=int(match[2])<=int(match[3])<=count):defects.append('out of range source '+ref)
 if pid=='p02':
  assertion('Concept ER explicit non-physical',any('不是物理' in c.get('value','') for c in cells),pid+'_disclaimer')
  for s,t in [('consumer','downuser'),('downuser','key'),('supplier','supply'),('supply','upaccount')]:assertion('ER '+s+' -> '+t,(pid+'_'+s,pid+'_'+t) in pairs,[pid+'_'+s,pid+'_'+t])
 if pid=='p03':assertion('OAuth qualification gate before application',(pid+'_gate',pid+'_apply') in pairs,pid+'_gate');assertion('Quarantined before review',(pid+'_isolated',pid+'_review') in pairs,pid+'_isolated')
 if pid=='p04':
  for s,t in [('approval','active'),('approval','denied'),('halt','drain'),('drain','revoke'),('revoke','done'),('revoke','unknown')]:assertion('Supply lifecycle '+s+' -> '+t,(pid+'_'+s,pid+'_'+t) in pairs,[pid+'_'+s,pid+'_'+t])
  assertion('Quarantined account non-schedulable','false' in ids[pid+'_isolated'].get('value',''),pid+'_isolated')
 if pid=='p05':
  labels=[c.get('value','') for c in edges];assertion('Payment has 12 ordered messages',len(edges)==12 and all(str(i+1).zfill(2) in labels[i] for i in range(12)),[c.get('id') for c in edges])
  assertion('Payment credit uses fixed idempotency key',any('Idempotency-Key' in x for x in labels),'p05_m8')
 if pid=='p06':
  assertion('Only final debit executor is Sub2API',ids[pid+'_debit'].get('data-owner')=='Sub2API',pid+'_debit')
  assertion('Actual attempts distinguish A and B',all(pid+'_'+x in ids for x in ['a','b','request']),[pid+'_a',pid+'_b',pid+'_request'])
 if pid=='p07':assertion('Earning gate has excluded and qualified branches',all((pid+'_gate',pid+'_'+x) in pairs for x in ['hold','basis']),pid+'_gate')
 if pid=='p08':assertion('Weekly settlement separates reserve and release',all((pid+'_risk',pid+'_'+x) in pairs for x in ['reserve','available']),pid+'_risk')
 if pid=='p09':
  assertion('result_unknown queries original payout',(pid+'_unknown',pid+'_query') in pairs,pid+'_unknown')
  assertion('unknown does not directly release/pay',all((pid+'_unknown',pid+'_'+x) not in pairs for x in ['failed','paid']),pid+'_unknown')
  assertion('still unknown keeps reservation',(pid+'_decision',pid+'_unknown') in pairs,pid+'_decision')
  assertion('recharge principal excluded from withdrawable','充值本金' in ids[pid+'_available'].get('value','') and '≠' in ids[pid+'_available'].get('value',''),pid+'_available')
 assertion('Page '+pid+' references and owners valid',not defects,defects or 'all parents, endpoints, objects and source ranges resolve')
 allvalues=' '.join(c.get('value','') for c in cells)
 assertion('Page '+pid+' draft status explicit','DRAFT v0.2' in allvalues and ('非部署' in allvalues) and '未定' in allvalues,pid+'_status')
 results.append({'page':pid,'nodes':len(nodes),'edges':len(edges),'cells':len(cells),'reference_defects':defects,'business_nodes_below_15_or_automatic':len(nodes)<15 or pid=='p05'})
# Run skill structural validator with score for immutable evidence.
v=subprocess.run([sys.executable,str(SKILL/'scripts/validate.py'),str(atlas),'--score'],capture_output=True,text=True,encoding='utf-8',timeout=60);(QA/'drawio-validate-score.txt').write_text(v.stdout+v.stderr,encoding='utf-8')
vj=subprocess.run([sys.executable,str(SKILL/'scripts/validate.py'),str(atlas),'--json'],capture_output=True,text=True,encoding='utf-8',timeout=60);(QA/'drawio-validate.json').write_text(vj.stdout,encoding='utf-8')
renderer=[]
for p in manifest['pages']:
 pid=p['id'];rp=QA/f'drawio-{pid}.render.json';dp=ROOT/p['dom'];png=ROOT/p['draft_png'];rr=json.loads(rp.read_text(encoding='utf-8')) if rp.exists() else {'render_gate_passed':False,'state':'pending'}
 if dp.exists():
  try:
   doc=html.fromstring(dp.read_text(encoding='utf-8',errors='replace'));svgs=doc.xpath('//*[local-name()="svg"]');paths=doc.xpath('//*[local-name()="svg"]//*[local-name()="path"]');fos=doc.xpath('//*[local-name()="foreignObject"]')
   pathrows=[{'d':x.get('d'),'stroke':x.get('stroke'),'fill':x.get('fill'),'transform':x.get('transform')} for x in paths]
   anchors=[{'x':x.get('x'),'y':x.get('y'),'width':x.get('width'),'height':x.get('height'),'text':x.text_content()[:180]} for x in fos]
   (QA/f'drawio-{pid}.dom-geometry.json').write_text(json.dumps({'page':pid,'path_segments':pathrows,'label_anchors':anchors,'coverage':'actual viewer SVG paths and foreignObject anchors retained; geometric matching to XML reported separately'},ensure_ascii=False,indent=2),encoding='utf-8')
   rr['viewer_paths']=len(paths);rr['viewer_labels']=len(fos)
  except Exception as exc:rr['dom_parse_error']=str(exc)
 if png.exists():
  with Image.open(png) as im:rr['png_embedded_xml']=any('mxfile' in str(k).lower() or 'mxfile' in str(val).lower() for k,val in im.info.items());rr['png_format']=im.format
 renderer.append(rr)
report={'atlas':str(atlas),'assertions':assertions,'assertions_passed':sum(x['passed'] for x in assertions),'assertions_total':len(assertions),'issues':issues,'pages':results,'structural_exit':v.returncode,'structure_score_output':v.stdout.strip().splitlines()[-2:],'renderer':renderer,'authority':'declared draft semantic checks, not deployment or security proof'}
(QA/'drawio-object-reference-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'assertions_passed':report['assertions_passed'],'assertions_total':len(assertions),'issues':issues,'validator_exit':v.returncode,'score':report['structure_score_output'],'rendered':sum(x.get('render_gate_passed',False) for x in renderer)},ensure_ascii=False,indent=2))
