from pathlib import Path
import re,json,sys,hashlib
from urllib.parse import unquote
from collections import Counter
ROOT=Path(__file__).resolve().parents[1]
TECH=ROOT/'technical'
errors=[];warnings=[];counts={};examples=0;links=[]
chapters=sorted(TECH.glob('[0-9][0-9]-*.md'))
if len(chapters)!=11:errors.append(f'Expected 11 chapters, got {len(chapters)}')
for f in chapters+[TECH/'README.md']:
    if not f.exists():errors.append('Missing '+str(f));continue
    s=f.read_text(encoding='utf-8')
    if chr(0) in s:errors.append(f.name+' NUL')
    if 'v0.3' not in s:errors.append(f.name+' version marker missing')
    fence=None;buf=[];lang=''
    for line in s.splitlines():
        if line.startswith('~~~') or line.startswith(chr(96)*3):
            ch=line[0]
            if fence is None:fence=ch;lang=line[3:].strip();buf=[]
            elif ch==fence:
                if lang=='json':
                    try:json.loads('\n'.join(buf));examples+=1
                    except Exception as e:errors.append(f.name+' JSON sample: '+str(e))
                fence=None;buf=[]
        elif fence:buf.append(line)
    if fence:errors.append(f.name+' unclosed fence')
    for m in re.finditer(r'!?\[[^\]]*\]\(<?([^)>]+)>?\)',s):links.append((f,m[1].strip('<>')))
for f,href in links:
    if href.startswith(('https:','http:','mailto:','#','data:')):continue
    bare=unquote(href.split('#')[0])
    if re.match(r'^[A-Za-z]:',bare):errors.append(f.name+' nonportable link '+href);continue
    target=(f.parent/bare).resolve()
    if not target.is_relative_to(ROOT):errors.append(f.name+' out-of-docs link '+href)
    elif not target.exists():errors.append(f.name+' missing link '+href)
counts['chapters']=len(chapters);counts['characters']=sum(len(f.read_text(encoding='utf-8')) for f in chapters);counts['localMarkdownLinks']=len(links);counts['jsonExamples']=examples
# Machine readable files are design contracts, never runtime proof.
contract=TECH/'contracts/platform-openapi.json'
try:o=json.loads(contract.read_text(encoding='utf-8'))
except Exception as e:errors.append('OpenAPI JSON '+str(e));o={}
methods={'get','post','put','patch','delete','head','options'}
ops=[]
def resolve(ref):
    if not ref.startswith('#/'):raise ValueError('External ref disallowed '+ref)
    v=o
    for k in ref[2:].split('/'):v=v[k.replace('~1','/').replace('~0','~')]
    return v
def walk(v,loc=''):
    if isinstance(v,dict):
        if '$ref' in v:
            try:resolve(v['$ref'])
            except Exception as e:errors.append('OpenAPI ref '+loc+' '+str(e))
        for k,x in v.items():walk(x,loc+'/'+k)
    elif isinstance(v,list):
        for i,x in enumerate(v):walk(x,loc+'/'+str(i))
walk(o)
if o and o.get('openapi')!='3.1.0':warnings.append('OpenAPI version '+str(o.get('openapi')))
for route,pi in o.get('paths',{}).items():
    for method,v in pi.items():
        if method not in methods:continue
        opid=v.get('operationId');ops.append(opid)
        if not opid:errors.append('Missing operationId '+method+' '+route)
        if not v.get('responses'):errors.append('No responses '+str(opid))
        params=pi.get('parameters',[])+v.get('parameters',[])
        pp=[]
        for p in params:
            if '$ref' in p:
                try:p=resolve(p['$ref'])
                except:continue
            if p.get('in')=='path':
                pp.append(p.get('name'))
                if p.get('required') is not True:errors.append('Path param not required '+str(opid))
        if set(re.findall(r'{([^}]+)}',route))!=set(pp):errors.append('Path parameters mismatch '+str(opid))
        for status,resp in v.get('responses',{}).items():
            if '$ref' in resp:
                try:resp=resolve(resp['$ref'])
                except:continue
            if not resp.get('description'):errors.append('Response description missing '+str(opid)+' '+status)
if len(ops)!=len(set(ops)):errors.append('Duplicate operationIds '+str([x for x,c in Counter(ops).items() if c>1]))
counts['apiPaths']=len(o.get('paths',{}));counts['apiOperations']=len(ops);counts['apiSchemas']=len(o.get('components',{}).get('schemas',{}))
try:compat=json.loads((TECH/'contracts/native-compatibility.json').read_text(encoding='utf-8'))
except Exception as e:errors.append('Compatibility JSON '+str(e));compat={}
# Parse SQL structural declarations without executing SQL or claiming PG syntax validation.
sql=(TECH/'contracts/platform-schema.sql').read_text(encoding='utf-8')
clean=re.sub(r'--[^\n]*','',sql)
def split_top(body):
    out=[];start=0;depth=0;quote=False;i=0
    while i<len(body):
        ch=body[i]
        if ch=="'":
            if quote and i+1<len(body) and body[i+1]=="'":i+=2;continue
            quote=not quote
        elif not quote:
            if ch=='(':depth+=1
            elif ch==')':depth-=1
            elif ch==',' and depth==0:out.append(body[start:i].strip());start=i+1
        i+=1
    out.append(body[start:].strip());return out
all_tables={};refs=[]
for m in re.finditer(r'CREATE TABLE\s+(\w+)\s*\(',clean,re.I):
    name=m[1];start=m.end();depth=1;quote=False;i=start
    while i<len(clean) and depth:
        ch=clean[i]
        if ch=="'":
            if quote and i+1<len(clean) and clean[i+1]=="'":i+=2;continue
            quote=not quote
        elif not quote:
            if ch=='(':depth+=1
            elif ch==')':depth-=1
        i+=1
    if depth:errors.append('Unclosed SQL table '+name);continue
    body=clean[start:i-1];cols=set()
    for part in split_top(body):
        cm=re.match(r'(\w+)\s+',part)
        if cm and cm[1].upper() not in {'PRIMARY','FOREIGN','UNIQUE','CHECK','CONSTRAINT','EXCLUDE'}:cols.add(cm[1])
    if name in all_tables:errors.append('Duplicate SQL table '+name)
    all_tables[name]=cols
    for rm in re.finditer(r'REFERENCES\s+(\w+)\s*\(([^)]+)\)',body,re.I):refs.append((name,rm[1],[x.strip() for x in rm[2].split(',')]))
for m in re.finditer(r'ALTER TABLE\s+(\w+)\s+ADD CONSTRAINT\s+\w+\s+FOREIGN KEY\s*\([^)]*\)\s+REFERENCES\s+(\w+)\s*\(([^)]+)\)',clean,re.I):refs.append((m[1],m[2],[x.strip() for x in m[3].split(',')]))
for owner,target,cols in refs:
    if target not in all_tables:errors.append('SQL reference missing table '+owner+' -> '+target)
    else:
        for col in cols:
            if col not in all_tables[target]:errors.append('SQL reference missing column '+owner+' -> '+target+'.'+col)
if re.search(r'CREATE\s+TRIGGER',clean,re.I):errors.append('Unexpected trigger')
if 'REVOKE ALL ON FUNCTION post_journal' not in clean:errors.append('Missing function PUBLIC revoke')
counts['sqlTables']=len(all_tables);counts['sqlForeignKeyTargetsChecked']=len(refs)
warnings.append('SQL checked for declarations/references only; no PostgreSQL execution, parser, role or migration test')
# Published acceptance plans must keep canonical coverage and unknown result boundaries.
security=(TECH/'08-security-observability-and-testing.md').read_text(encoding='utf-8') if (TECH/'08-security-observability-and-testing.md').exists() else ''
tc=re.findall(r'^\| (TC-\d{3}) \|',security,re.M)
if len(tc)!=47 or len(set(tc))!=47:errors.append('Technical TC mapping not exactly 47 unique')
counts['plannedBusinessTests']=len(tc)
for name,n in [('ADR',12),('NG',12),('DEV',24),('ND',14)]:
    s='\n'.join(f.read_text(encoding='utf-8') for f in chapters)
    ids=set(re.findall(r'\b'+re.escape(name)+r'-\d{3}\b',s))
    expected={f'{name}-{i:03d}' for i in range(1,n+1)}
    if not expected.issubset(ids):errors.append('Missing '+name+' IDs '+str(expected-ids))
    counts[name]=len(ids)
qa=TECH/'qa';qa.mkdir(exist_ok=True)
report={'status':'pass' if not errors else 'fail','scope':'static documentation and contract integrity only','runtimeBusinessTests':'NOT_RUN','nativeAPIIntegration':'NOT_RUN','sqlExecution':'NOT_RUN','counts':counts,'errors':errors,'warnings':warnings}
(qa/'static-validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
if errors:sys.exit(1)
