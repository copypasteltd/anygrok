from pathlib import Path
import json,hashlib,zipfile,re
from datetime import datetime,timezone
ROOT=Path(__file__).resolve().parents[1]
DEST=ROOT/'releases';DEST.mkdir(exist_ok=True)
archive=DEST/'AnyGrok-requirements-v0.2.zip'
if archive.exists():raise SystemExit('Refuse overwrite existing release archive')
files=[]
for p in sorted(ROOT.rglob('*')):
    if not p.is_file():continue
    rel=p.relative_to(ROOT)
    if rel.parts[0]=='releases' or any(x in rel.parts for x in ['.profiles','__pycache__','.git']):continue
    if any(x.startswith(('profile-','roadmap-edge-profile-')) for x in rel.parts):continue
    if p.suffix=='.pyc':continue
    if p.name in ['.archify-delivery-lock.json'] or p.name.endswith('.delivery-pending.json'):raise SystemExit('Unresolved delivery lock/journal '+str(rel))
    files.append(p)
manifest={'version':'draft v0.2','scope':'requirements and diagrams only; business tests NOT_RUN','created_at':datetime.now(timezone.utc).isoformat(),'entrypoint':'index.html','files':[]}
for p in files:
    b=p.read_bytes();manifest['files'].append({'path':p.relative_to(ROOT).as_posix(),'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()})
manifest_path=DEST/'manifest.json'
manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
with zipfile.ZipFile(archive,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for p in files:z.write(p,Path('AnyGrok-docs')/p.relative_to(ROOT))
    z.write(manifest_path,'AnyGrok-docs/releases/manifest.json')
with zipfile.ZipFile(archive) as z:
    broken=z.testzip()
    if broken:raise SystemExit('CRC error '+broken)
    for row in manifest['files']:
        b=z.read('AnyGrok-docs/'+row['path'])
        if hashlib.sha256(b).hexdigest()!=row['sha256']:raise SystemExit('digest mismatch '+row['path'])
report={'archive':str(archive.relative_to(ROOT)),'entries':len(files)+1,'bytes':archive.stat().st_size,'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'crc':'pass','entryDigests':'all matched','profileCachesIncluded':False}
(DEST/'package-validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
