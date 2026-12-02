from pathlib import Path
from PIL import Image
import json
root=Path(__file__).resolve().parents[1]
base=root/"docs"/"media"
plans={"app-flow":["app-overview","app-key-policy","app-usage"],"admin-flow":["admin-overview","admin-config"],"integrations-flow":["integrations","integrations-copy"]}
results=[]
for name,files in plans.items():
    frames=[]
    for stem in files:
        p=base/"screenshots"/(stem+".png")
        if not p.is_file(): continue
        im=Image.open(p).convert("RGB")
        im.thumbnail((1120,700),Image.Resampling.LANCZOS)
        canvas=Image.new("RGB",(1120,700),(245,248,252))
        canvas.paste(im,((1120-im.width)//2,(700-im.height)//2))
        frames.append(canvas.quantize(colors=192))
    if not frames: raise RuntimeError("No actual captured frames for "+name)
    target=base/"gif"/(name+".gif")
    target.parent.mkdir(parents=True,exist_ok=True)
    frames[0].save(target,save_all=True,append_images=frames[1:],duration=2300,loop=0,optimize=True)
    with Image.open(target) as check: results.append({"path":str(target.relative_to(root)).replace("\\","/"),"frames":getattr(check,"n_frames",1),"size":list(check.size),"bytes":target.stat().st_size,"kind":"actual screenshot sequence, not continuous video"})
print(json.dumps(results))
