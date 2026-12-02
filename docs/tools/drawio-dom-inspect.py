from pathlib import Path
from lxml import html
import json,sys
sys.stdout.reconfigure(encoding='utf-8')
p=Path('D:/dev/copypaste/anygrok/docs/qa/drawio-p01.dom.html')
d=html.fromstring(p.read_text(encoding='utf-8'))
paths=d.xpath('//*[local-name()="svg"]//*[local-name()="path"]')
print(json.dumps({'edge_parent_samples':[{'path':x.get('d'),'parents':[{'tag':a.tag,'attr':dict(a.attrib)} for a in list(x.iterancestors())[:3]]} for x in paths if x.get('stroke')=='#536b80'][:2],'svg_text_samples':[{'text':x.text_content()[:150],'x':x.get('x'),'y':x.get('y'),'parents':[dict(a.attrib) for a in list(x.iterancestors())[:2]]} for x in d.xpath('//*[local-name()="svg"]//*[local-name()="text"]')][:8]},ensure_ascii=False,indent=2))
