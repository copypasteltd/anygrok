import json, os, pathlib, shutil, subprocess, sys
root=pathlib.Path('D:/dev/copypaste/anygrok/docs')
qa=root/'qa'
qa.mkdir(parents=True,exist_ok=True)
skill=pathlib.Path('C:/dsh/data/skills/ai-software-drawio')
r=subprocess.run([sys.executable,str(skill/'scripts/diagramctl.py'),'doctor'],capture_output=True,text=True,encoding='utf-8',timeout=60)
(qa/'drawio-doctor.json').write_text(r.stdout,encoding='utf-8')
candidates=[pathlib.Path('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'),pathlib.Path('C:/Program Files/Microsoft/Edge/Application/msedge.exe'),pathlib.Path('C:/Program Files/Google/Chrome/Application/chrome.exe')]
candidates += [pathlib.Path(x) for x in [shutil.which('msedge'),shutil.which('chrome'),shutil.which('chromium')] if x]
report={'doctor_exit':r.returncode,'doctor':json.loads(r.stdout),'chromium_candidates':[str(p) for p in candidates if p.is_file()],'fallback':'isolated headless Chromium viewer DOM, never user browser profile','installations_performed':False}
(qa/'drawio-environment.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False,indent=2))
