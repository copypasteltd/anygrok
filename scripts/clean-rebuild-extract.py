from pathlib import Path
import argparse, hashlib, importlib.util, json, zipfile
p=argparse.ArgumentParser()
p.add_argument('--archive', required=True)
p.add_argument('--validation', required=True)
p.add_argument('--destination', required=True)
a=p.parse_args()
archive=Path(a.archive).resolve(strict=True)
report=json.loads(Path(a.validation).resolve(strict=True).read_text(encoding='utf-8'))
if archive.name != report['archive'] or archive.stat().st_size != report['bytes'] or hashlib.sha256(archive.read_bytes()).hexdigest() != report['sha256']:
    raise ValueError('Archive bytes do not match immutable validation')
destination=Path(a.destination)
if not destination.is_absolute() or destination.exists():
    raise ValueError('Extraction requires a new absolute destination')
parent=destination.parent.resolve(strict=True)
if destination.parent != parent:
    raise ValueError('Extraction parent may not be an alias or link')
spec=importlib.util.spec_from_file_location('reviewed_archive',Path(__file__).with_name('zip-source.py'))
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
with zipfile.ZipFile(archive) as z:
    names=z.namelist()
    if len(names)!=len(set(names)) or len(names)>10000 or sum(i.file_size for i in z.infolist())>512*1024*1024:
        raise ValueError('Archive member/size budget rejected')
    if z.testzip(): raise ValueError('Archive CRC failed')
    manifest_bytes=z.read('anygrok/releases/source-manifest.json')
    manifest=json.loads(manifest_bytes)
    selected=module.validate_manifest(manifest)
    expected={'anygrok/'+name for name in selected}|{'anygrok/releases/source-manifest.json'}
    if set(names)!=expected or len(expected)!=report['archiveEntries']:
        raise ValueError('Archive exact member set rejected')
    if manifest.get('sourceCommit')!=report.get('sourceCommit') or manifest.get('candidate')!=report.get('candidate'):
        raise ValueError('Archive source identity rejected')
    for i in z.infolist():
        module.safe_path(i.filename)
        if i.is_dir() or (i.external_attr>>16)&0o170000 != 0o100000:
            raise ValueError('Nonregular extraction member rejected')
    destination.mkdir()
    for i in z.infolist():
        target=destination/i.filename
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(z.read(i))
root=destination/'anygrok'
for i in manifest['files']:
    data=module.regular_bytes(root,i['path'])
    if len(data)!=i['bytes'] or hashlib.sha256(data).hexdigest()!=i['sha256']:
        raise ValueError('Extracted source bytes rejected')
for rel in ('node_modules','.tools','apps/api/dist','apps/console/dist','apps/console/dist-ops','apps/site/dist','packages/db/generated'):
    if (root/rel).exists(): raise ValueError('Archive unexpectedly includes installed artifacts')
print(json.dumps({'status':'EXACT_BYTES_EXTRACTED','sourceCommit':manifest.get('sourceCommit'),'candidate':manifest.get('candidate'),'files':len(selected),'archiveEntries':len(expected),'root':str(root),'dependencies':'NOT_INSTALLED','build':'NOT_RUN'}))
