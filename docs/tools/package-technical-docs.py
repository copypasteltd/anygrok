from pathlib import Path
from datetime import datetime,timezone
import json,hashlib,zipfile
ROOT=Path(__file__).resolve().parents[1]
TECH=ROOT/'technical';OUT=TECH/'releases';OUT.mkdir(exist_ok=True)
archive=OUT/'AnyGrok-technical-development-v0.3.zip'
if archive.exists():raise SystemExit('Refuse overwrite existing archive')
include=[]
for p in sorted(ROOT.rglob('*')):
    if not p.is_file():continue
    rel=p.relative_to(ROOT)
    if 'releases' in rel.parts or any(x in rel.parts for x in ('.profiles','__pycache__','.git')):continue
    if any(x.startswith(('profile-','roadmap-edge-profile-')) for x in rel.parts):continue
    if p.name.endswith(('.pyc','.delivery-pending.json')):continue
    include.append(p)
manifest={'version':'draft v0.3','entrypoint':'technical/index.html','scope':'technical design, original requirements, diagrams and source contracts; business/runtime tests NOT_RUN','created_at':datetime.now(timezone.utc).isoformat(),'files':[]}
for p in include:
    b=p.read_bytes();manifest['files'].append({'path':p.relative_to(ROOT).as_posix(),'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()})
mp=OUT/'manifest.json';mp.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
with zipfile.ZipFile(archive,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for p in include:z.write(p,Path('AnyGrok-docs')/p.relative_to(ROOT))
    z.write(mp,'AnyGrok-docs/technical/releases/manifest.json')
with zipfile.ZipFile(archive) as z:
    bad=z.testzip()
    if bad:raise SystemExit('Bad CRC '+bad)
    for row in manifest['files']:
        if hashlib.sha256(z.read('AnyGrok-docs/'+row['path'])).hexdigest()!=row['sha256']:raise SystemExit('Hash mismatch '+row['path'])
report={'archive':archive.relative_to(ROOT).as_posix(),'entries':len(include)+1,'bytes':archive.stat().st_size,'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'crc':'pass','entryDigests':'all_match','profilesIncluded':False}
(OUT/'package-validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
