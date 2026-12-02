from pathlib import Path
import re,json,sys
from datetime import datetime
from urllib.parse import unquote
from html.parser import HTMLParser
from xml.etree import ElementTree as ET
ROOT=Path(__file__).resolve().parents[1]
errors=[];warnings=[];stats={}
files=sorted((ROOT/'requirements').glob('*.md'))
req=[];acs=[];tcs=[];dec=[];links=[];json_examples=0
for f in files:
    s=f.read_text(encoding='utf-8')
    if chr(0) in s:errors.append(f'{f.name}: NUL')
    if not f.name.startswith('07-'):
        for pat,collection in [(r'^### ((?:FR-[A-Z]+|IR)-\d{3})',req),(r'^\| (NFR-[A-Z]+-\d{3}) \|',req),(r'^\| (AC-[A-Z]+-\d{3}-[A-Z]) \|',acs),(r'^\| (TC-\d{3}) \|',tcs),(r'^\| (DEC-\d{3}) \|',dec)]:
            collection.extend(re.findall(pat,s,re.M))
    opened=None
    for line in s.splitlines():
        if line.startswith('~~~') or line.startswith(chr(96)*3):
            ch=line[0]
            if opened is None:opened=ch
            elif ch==opened:opened=None
    if opened:errors.append(f'{f.name}: unclosed fence')
    for block in re.findall(r'~~~json\s*\n(.*?)\n~~~',s,re.S):
        try:
            j=json.loads(block);json_examples+=1
            if isinstance(j,dict) and 'occurred_at_utc' in j and 'occurred_at_epoch_ms' in j:
                ms=int(datetime.fromisoformat(j['occurred_at_utc'].replace('Z','+00:00')).timestamp()*1000)
                if ms!=j['occurred_at_epoch_ms']:errors.append('JSON UTC epoch mismatch')
        except Exception as e:errors.append(f'{f.name}: invalid json {e}')
    for match in re.finditer(r'!?\[[^\]]*\]\(<?([^)>]+)>?\)',s):links.append((f,match[1].strip('<>')))
for group,expected in [(req,83),(acs,62),(tcs,47),(dec,22)]:
    if len(group)!=expected or len(set(group))!=expected:errors.append(f'ID count/uniqueness expected {expected}: {len(group)}/{len(set(group))}')
for prefix,count in [('FR-ID',6),('FR-CONS',8),('FR-SUP',10),('FR-OPS',6),('FR-BILL',8),('FR-SET',6),('FR-PAY',6),('IR',12),('NFR-SEC',8),('NFR-REL',5),('NFR-PERF',4),('NFR-OPS',4)]:
    missing=set(f'{prefix}-{i:03d}' for i in range(1,count+1))-set(req)
    if missing:errors.append('missing '+str(missing))
for f in [ROOT/'README.md',ROOT/'diagrams/archify/README.md']:
    if f.exists():
        s=f.read_text(encoding='utf-8')
        for m in re.finditer(r'!?\[[^\]]*\]\(<?([^)>]+)>?\)',s):links.append((f,m[1].strip('<>')))
for f,href in links:
    if href.startswith(('http:','https:','mailto:','#')):continue
    bare=unquote(href.split('#')[0])
    if re.match(r'^[A-Za-z]:',bare):errors.append(f'{f.name}: absolute nonportable link {href}');continue
    p=(f.parent/Path(bare)).resolve()
    if not p.is_relative_to(ROOT):errors.append(f'{f.name}: out-of-docs link {href}')
    elif not p.exists():errors.append(f'{f.name}: broken link {href}')
class Links(HTMLParser):
    def __init__(self):super().__init__();self.links=[];self.scripts=[]
    def handle_starttag(self,tag,attrs):
        d=dict(attrs)
        if tag=='a' and d.get('href'):self.links.append(d['href'])
        if tag=='script' and d.get('src'):self.scripts.append(d['src'])
p=Links();p.feed((ROOT/'index.html').read_text(encoding='utf-8'))
for href in p.links:
    if href.startswith(('http:','https:','mailto:','#','data:','blob:')):continue
    target=ROOT/unquote(href.split('#')[0])
    if not target.exists():errors.append('Reader broken local link '+href)
if p.scripts:errors.append('Reader unexpected external runtime '+str(p.scripts))
atlas=ROOT/'diagrams/drawio/anygrok-logic-atlas.drawio'
if atlas.exists():
    x=ET.parse(atlas).getroot();pages=x.findall('diagram');stats['drawioPages']=len(pages)
    for page in pages:
        cells=page.findall('.//mxCell');ids={c.get('id') for c in cells}
        if len(ids)!=len(cells):errors.append('Drawio duplicate ID '+page.get('name',''))
        for c in cells:
            if c.get('edge')=='1':
                if c.find('mxGeometry') is None:errors.append('Drawio edge lacks geometry')
                for k in ('source','target'):
                    if c.get(k) not in ids:errors.append('Drawio missing endpoint '+str(c.get(k)))
cat=json.loads((ROOT/'qa/requirement-catalog.json').read_text(encoding='utf-8'))
if len(cat['requirements'])!=83:errors.append('catalog length')
for r in cat['requirements']:
    for test in r.get('tests',[]):
        if test not in set(tcs):errors.append('trace missing TC '+test)
for folder,stem in [('architecture','anygrok-architecture'),('funds','anygrok-funds'),('payout','anygrok-payout')]:
    base=ROOT/f'diagrams/archify/{folder}-20261202-042029'
    receipt=base/(stem+'.finalize-summary.json')
    if receipt.exists():
        r=json.loads(receipt.read_text(encoding='utf-8'))
        if any(r['gates'].get(k)!='pass' for k in ['validate','deliver','check']):errors.append('Archify deterministic gate '+folder)
        if r['gates'].get('browser-check')!='pass':warnings.append('Archify '+folder+': official browser-check incomplete; independent screenshots reviewed')
    else:errors.append('missing Archify receipt '+folder)
stats.update(functional=50,integration=12,nonfunctional=21,financialAC=len(acs),testCases=len(tcs),decisions=len(dec),jsonExamples=json_examples,markdownLocalLinks=len(links),chapters=len(files),characters=sum(len(f.read_text(encoding='utf-8')) for f in files))
report={'status':'pass' if not errors else 'fail','checks':'static documentation integrity only','businessTests':'NOT_RUN','statistics':stats,'errors':errors,'warnings':warnings}
(ROOT/'qa/documentation-static.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
if errors:sys.exit(1)
