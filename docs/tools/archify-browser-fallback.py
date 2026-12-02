from pathlib import Path
import subprocess, json, time, hashlib
from xml.etree import ElementTree as ET
ROOT=Path(__file__).resolve().parents[2]
EDGE=Path('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
OUT=ROOT/'docs/qa/archify-browser-fallback'
OUT.mkdir(parents=True,exist_ok=True)
items=[('architecture','docs/diagrams/archify/architecture-20261202-042029/anygrok-architecture.html'),('funds','docs/diagrams/archify/funds-20261202-042029/anygrok-funds.html'),('payout','docs/diagrams/archify/payout-20261202-042029/anygrok-payout.html')]
report={'method':'Independent Edge dump-dom and screenshot; not official Archify browser-check','officialBrowserCheck':'failed: Windows DevTools pipe startup','results':[]}
for name,rel in items:
    src=ROOT/rel; png=OUT/(name+'.png'); dom=OUT/(name+'.dom.html'); profile=OUT/('profile-'+name)
    argv=[str(EDGE),'--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--user-data-dir='+str(profile),'--dump-dom','--screenshot='+str(png),'--window-size=1600,1100','--virtual-time-budget=5000',src.as_uri()]
    started=time.time(); proc=subprocess.Popen(argv,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    terminated=False
    try: out,err=proc.communicate(timeout=30)
    except subprocess.TimeoutExpired:
        terminated=True
        subprocess.run(['taskkill','/PID',str(proc.pid),'/T','/F'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        out,err=proc.communicate(timeout=10)
    dom.write_bytes(out); (OUT/(name+'.stderr.txt')).write_bytes(err)
    html=out.decode('utf-8','replace')
    report['results'].append({'name':name,'artifact':rel,'sha256':hashlib.sha256(src.read_bytes()).hexdigest(),'screenshot':str(png.relative_to(ROOT)) if png.exists() else None,'dom':str(dom.relative_to(ROOT)),'domBytes':len(out),'svgCount':html.count('<svg'),'scriptFailureText':'error loading' in html.lower(),'exitCode':proc.returncode,'cleanupTermination':terminated,'elapsedSeconds':round(time.time()-started,2),'pid':proc.pid,'sandboxDisabled':False})
    print(json.dumps(report['results'][-1],ensure_ascii=False),flush=True)
(OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
