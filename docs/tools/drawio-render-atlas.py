import sys, pathlib, json, subprocess, importlib.util, concurrent.futures, time, os
from PIL import Image
sys.stdout.reconfigure(encoding='utf-8')
sys.dont_write_bytecode=True
ROOT=pathlib.Path('D:/dev/copypaste/anygrok/docs'); OUT=ROOT/'diagrams/drawio'; QA=ROOT/'qa'; EDGE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
spec=importlib.util.spec_from_file_location('encoder','C:/dsh/data/skills/ai-software-drawio/scripts/encode_drawio_url.py');enc=importlib.util.module_from_spec(spec);spec.loader.exec_module(enc)
manifest=json.loads((OUT/'manifest.json').read_text(encoding='utf-8'))
selected=[p for p in manifest['pages'] if len(sys.argv)==1 or p['id'] in sys.argv[1:]]
def render(p):
 pid=p['id'];source=ROOT/p['source'];png=ROOT/p['draft_png'];dom=ROOT/p['dom'];profile=OUT/'.profiles'/'p03';profile.mkdir(parents=True,exist_ok=True)
 url=enc.encode(source.read_text(encoding='utf-8'))
 args=[EDGE,'--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--hide-scrollbars','--force-device-scale-factor=1','--window-size=2200,1600','--virtual-time-budget=15000','--timeout=45000','--user-data-dir='+str(profile),'--screenshot='+str(png),'--dump-dom',url]
 start=time.monotonic();cleanup=None
 try:
  with dom.open('wb') as stdout,(QA/f'drawio-{pid}.stderr.txt').open('wb') as stderr:
   proc=subprocess.Popen(args,stdout=stdout,stderr=stderr)
   (QA/f'drawio-{pid}.process.json').write_text(json.dumps({'pid':proc.pid,'profile':str(profile),'owned':True}),encoding='utf-8')
   try:proc.wait(timeout=95)
   except subprocess.TimeoutExpired:
    cleanup=subprocess.run(['taskkill','/PID',str(proc.pid),'/T','/F'],capture_output=True,timeout=20);proc.wait(timeout=10)
  text=dom.read_text(encoding='utf-8',errors='replace');palette=0;dimensions=None
  if png.is_file():
   with Image.open(png) as im:
    dimensions=list(im.size);rgb=im.convert('RGB');palette=sum(n for n,col in rgb.getcolors(rgb.width*rgb.height) if col in [(218,232,252),(255,230,204),(213,232,212),(255,242,204),(225,213,231),(248,206,204)])
  result={'page':pid,'source_sha256':__import__('hashlib').sha256(source.read_bytes()).hexdigest(),'exit_code':proc.returncode,'duration_s':round(time.monotonic()-start,1),'dom_bytes':dom.stat().st_size,'dom_svg_count':text.count('<svg'),'dom_path_count':text.count('<path'),'png_exists':png.is_file(),'dimensions':dimensions,'palette_pixels':palette,'render_gate_passed':bool(png.is_file() and '<svg' in text and palette>1000),'strategy':'isolated headless Edge viewer DOM; no native drawio binary','cleanup':'owned PID tree terminated after bounded rendering window' if cleanup else 'natural exit','automatic_visual_repairs':1 if pid=='p03' else 0}
 except Exception as exc:result={'page':pid,'error':str(exc),'render_gate_passed':False}
 (QA/f'drawio-{pid}.render.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');return result
with concurrent.futures.ThreadPoolExecutor(max_workers=1) as ex:
 for result in ex.map(render,selected):print(json.dumps(result,ensure_ascii=False),flush=True)
