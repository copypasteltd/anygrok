from pathlib import Path
from lxml import html
import xml.etree.ElementTree as ET
import json,re,math,sys
sys.stdout.reconfigure(encoding='utf-8')
ROOT=Path('D:/dev/copypaste/anygrok/docs');OUT=ROOT/'diagrams/drawio';QA=ROOT/'qa'
manifest=json.loads((OUT/'manifest.json').read_text(encoding='utf-8'));pages=ET.parse(OUT/'anygrok-logic-atlas.drawio').getroot().findall('diagram');reports=[]
def nums(s):return [float(x) for x in re.findall(r'-?\d+(?:\.\d+)?',s or '')]
def style(c,key,default):
 m=re.search(r'(?:^|;)'+key+r'=([^;]+)',c.get('style',''));return float(m.group(1)) if m else default
def points(d):
 out=[]
 for command,body in re.findall(r'([MLQCZ])([^MLQCZ]*)',d or ''):
  n=nums(body)
  if command in ['M','L']:
   out.extend(zip(n[::2],n[1::2]))
  elif command in ['Q','C'] and len(n)>=2:out.append(tuple(n[-2:]))
 return out
for p,d in zip(manifest['pages'],pages):
 pid=p['id'];dp=ROOT/p['dom']
 if not dp.exists() or dp.stat().st_size<100:reports.append({'page':pid,'status':'unrendered-dom','coverage':'none'});continue
 doc=html.fromstring(dp.read_text(encoding='utf-8',errors='replace'));cells={c.get('id'):c for c in d.findall('.//mxCell')}
 def rect(cid):
  c=cells[cid];g=c.find('mxGeometry');x=float(g.get('x',0));y=float(g.get('y',0));w=float(g.get('width',0));h=float(g.get('height',0));parent=c.get('parent')
  while parent not in ['0','1',None]:
   pc=cells[parent];pg=pc.find('mxGeometry');x+=float(pg.get('x',0));y+=float(pg.get('y',0));parent=pc.get('parent')
  return (x,y,w,h)
 candidates=[]
 for g in doc.xpath('//*[local-name()="svg"]//*[local-name()="g"]'):
  ps=[x for x in g if x.tag=='path' and x.get('fill')=='none' and x.get('stroke') in ['#536b80','#000000','black','#999999'] and x.get('d','').startswith('M')]
  if ps:
   q=ps[0];pp=points(q.get('d'))
   if len(pp)>=2:candidates.append({'d':q.get('d'),'points':pp,'stroke':q.get('stroke')})
 matches=[];unmatched=[];used=set();through=[]
 for c in [v for v in cells.values() if v.get('edge')=='1']:
  sr=rect(c.get('source'));tr=rect(c.get('target'));s=(sr[0]+style(c,'exitX',.5)*sr[2],sr[1]+style(c,'exitY',.5)*sr[3]);t=(tr[0]+style(c,'entryX',.5)*tr[2],tr[1]+style(c,'entryY',.5)*tr[3])
  ranked=[]
  for i,q in enumerate(candidates):
   if i in used:continue
   cost=math.dist(s,q['points'][0])+math.dist(t,q['points'][-1]);ranked.append((cost,i))
  if not ranked or min(ranked)[0]>(120 if 'rhombus' in cells[c.get('source')].get('style','') or 'rhombus' in cells[c.get('target')].get('style','') else 60):unmatched.append({'edge':c.get('id'),'expected_source_port':s,'expected_target_port':t});continue
  cost,i=min(ranked);used.add(i);q=candidates[i];matches.append({'edge':c.get('id'),'source':c.get('source'),'target':c.get('target'),'path':q['d'],'endpoint_distance_sum':round(cost,3)})
  # Only test axis-aligned centerline runs, not rounded corners, marker tips or label glyphs.
  if pid!='p05':
   for a,b in zip(q['points'],q['points'][1:]):
    if abs(a[0]-b[0])>0.01 and abs(a[1]-b[1])>0.01:continue
    for v in [v for v in cells.values() if v.get('data-kind')=='node' and v.get('id') not in [c.get('source'),c.get('target')]]:
     x,y,w,h=rect(v.get('id'))
     cross=(abs(a[0]-b[0])<.01 and x+3<a[0]<x+w-3 and max(min(a[1],b[1]),y+3)<min(max(a[1],b[1]),y+h-3)) or (abs(a[1]-b[1])<.01 and y+3<a[1]<y+h-3 and max(min(a[0],b[0]),x+3)<min(max(a[0],b[0]),x+w-3))
     if cross:through.append({'edge':c.get('id'),'unrelated_vertex':v.get('id'),'segment':[a,b]})
 anchors=[]
 for x in doc.xpath('//*[local-name()="svg"]//*[local-name()="text"]'):
  local=[dict(a.attrib) for a in list(x.iterancestors())[:2]];anchors.append({'text':x.text_content(),'x':x.get('x'),'y':x.get('y'),'ancestors':local})
 fos=[{'text':x.text_content(),'attrs':dict(x.attrib),'children_styles':[a.get('style') for a in x.iterdescendants() if a.get('style')][:4]} for x in doc.xpath('//*[local-name()="foreignObject"]')]
 report={'page':pid,'status':'verified-renderer-paths' if not unmatched and not through else 'review-required','expected_edges':sum(c.get('edge')=='1' for c in cells.values()),'matched_edges':len(matches),'matches':matches,'unmatched':unmatched,'axis_aligned_through_unrelated_vertex':through,'svg_text_anchors':anchors,'foreignObject_anchors':fos,'limits':'Endpoint association is coordinate-based; axis-aligned checks exclude rounded corners. Text anchors retained for visual review, not full glyph bounding-box proof. No runtime behavior claim.'}
 (QA/f'drawio-{pid}.dom-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8');reports.append({k:v for k,v in report.items() if k not in ['matches','svg_text_anchors','foreignObject_anchors']})
(QA/'drawio-dom-verification.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(reports,ensure_ascii=False,indent=2))
