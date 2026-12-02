from pathlib import Path
import json,shutil,sys
sys.stdout.reconfigure(encoding='utf-8')
root=Path('D:/dev/copypaste/anygrok/docs');target=root/'diagrams/drawio/.profiles'
expected=Path('D:/dev/copypaste/anygrok/docs/diagrams/drawio/.profiles').resolve()
if target.resolve()!=expected or target.is_symlink():raise SystemExit('Refuse unexpected cleanup path')
report=json.loads((root/'qa/drawio-browser-cleanup.json').read_text(encoding='utf-8-sig'))
if report['remaining']:raise SystemExit('Owned browser processes remain; refuse profile deletion')
count=sum(1 for p in target.rglob('*') if p.is_file()) if target.exists() else 0
if target.exists():shutil.rmtree(target)
out={'verified_target':str(expected),'files_removed':count,'profile_directory_exists':target.exists(),'owned_processes_remaining':len(report['remaining'])}
(root/'qa/drawio-profile-cleanup.json').write_text(json.dumps(out,indent=2),encoding='utf-8')
print(json.dumps(out,indent=2))
