"""AnyGrok editable logic atlas generator, docs-scoped. No runtime/deployment claims."""
from pathlib import Path
import xml.etree.ElementTree as ET
import json, sys, importlib.util, hashlib, copy, subprocess
sys.stdout.reconfigure(encoding='utf-8')
sys.dont_write_bytecode=True
ROOT=Path('D:/dev/copypaste/anygrok/docs')
OUT=ROOT/'diagrams/drawio'; QA=ROOT/'qa'; OUT.mkdir(parents=True,exist_ok=True); QA.mkdir(exist_ok=True)
SKILL=Path('C:/dsh/data/skills/ai-software-drawio')
PAL={'platform':('#dae8fc','#6c8ebf'),'kernel':('#ffe6cc','#d79b00'),'external':('#f5f5f5','#666666'),'decision':('#fff2cc','#d6b656'),'success':('#d5e8d4','#82b366'),'risk':('#f8cecc','#b85450'),'auth':('#e1d5e7','#9673a6')}
FONT='Microsoft YaHei'
mx=ET.Element('mxfile',{'host':'AnyGrok requirements atlas','version':'26.0.0','agent':'docs/tools/drawio-build-atlas.py','type':'device'})
pages=[]
SRC={'architecture':'docs/01-product-and-architecture.md#L349-L412','identity':'docs/01-product-and-architecture.md#L34-L57','auth':'docs/01-product-and-architecture.md#L168-L201','payment':'docs/01-product-and-architecture.md#L121-L166','usage':'docs/01-product-and-architecture.md#L250-L290','settlement':'docs/01-product-and-architecture.md#L291-L322','privacy':'docs/01-product-and-architecture.md#L323-L348','feasibility':'docs/02-sub2api-feasibility-and-validation.md#L14-L97'}

class Page:
 def __init__(self,pid,title,flow,src,w=1880,h=1140):
  self.id=pid; self.title=title; self.src=src; self.flow=flow; self.w=w; self.h=h; self.nodes={}; self.edges=[]; self.groups={}
  self.d=ET.SubElement(mx,'diagram',{'id':pid,'name':title})
  self.m=ET.SubElement(self.d,'mxGraphModel',{'dx':str(w),'dy':str(h),'grid':'1','gridSize':'10','guides':'1','tooltips':'1','connect':'1','arrows':'1','fold':'1','page':'1','pageScale':'1','pageWidth':str(w),'pageHeight':str(h),'math':'0','shadow':'0','background':'#ffffff'})
  self.r=ET.SubElement(self.m,'root');ET.SubElement(self.r,'mxCell',{'id':'0'});ET.SubElement(self.r,'mxCell',{'id':'1','parent':'0'})
  self.note('title',title,40,20,w-80,50,size=30,bold=True)
  self.note('status','DRAFT v0.2 · 拟建逻辑，非部署现状 · 上线门禁待验证 · 金额 / 费率未定 · 本地不用 Docker / WSL / 虚拟化',40,80,w-80,40,size=15)
  self.note('source','来源：'+src+'  |  图中不含提示词正文或凭证值',40,h-100,w-80,30,size=13)
  self.note('legend','归属 / 语义：蓝 AnyGrok　橙 Sub2API　灰 外部　紫 授权　黄 门禁　绿 已核验状态　红 异常 / 冻结；实线业务流，虚线回执 / 待验证控制。',40,h-60,w-80,30,size=13)
  pages.append(self)
 def idof(self,n):return self.id+'_'+n
 def meta(self,owner,kind='node',boundary='platform',ref=None):
  return {'data-owner':owner,'data-kind':kind,'data-boundary':boundary,'data-authority':'proposed-draft-v0.2','data-source-ref':ref or self.src,'data-data-class':'metadata-only'}
 def note(self,n,text,x,y,w,h,size=16,bold=False):
  c=ET.SubElement(self.r,'mxCell',{'id':self.idof(n),'value':text,'style':f'text;html=1;whiteSpace=wrap;align=left;verticalAlign=middle;fontFamily={FONT};fontSize={size};fontColor=#243447;'+('fontStyle=1;' if bold else ''),'vertex':'1','parent':'1',**self.meta('AnyGrok','annotation')})
  ET.SubElement(c,'mxGeometry',{'x':str(x),'y':str(y),'width':str(w),'height':str(h),'as':'geometry'});return c
 def group(self,n,title,x,y,w,h,color='platform'):
  fill,stroke=PAL[color];c=ET.SubElement(self.r,'mxCell',{'id':self.idof(n),'value':title,'style':f'swimlane;startSize=40;container=1;pointerEvents=0;collapsible=0;horizontal=1;html=1;whiteSpace=wrap;fillColor=#ffffff;swimlaneFillColor=#ffffff;strokeColor={stroke};dashed=1;fontFamily={FONT};fontSize=17;fontStyle=1;fontColor=#243447;','vertex':'1','parent':'1',**self.meta('AnyGrok','boundary',n)})
  ET.SubElement(c,'mxGeometry',{'x':str(x),'y':str(y),'width':str(w),'height':str(h),'as':'geometry'});self.groups[n]=(x,y);return c
 def node(self,n,text,x,y,owner='AnyGrok',role='platform',w=260,h=100,parent=None,shape=None,obj=None):
  fill,stroke=PAL[role]; prefix=shape or ('rhombus;' if role=='decision' else 'rounded=1;arcSize=10;')
  px,py=self.groups.get(parent,(0,0)); boundary=parent or ('external' if owner not in ['AnyGrok','Sub2API'] else owner)
  c=ET.SubElement(self.r,'mxCell',{'id':self.idof(n),'value':text,'style':f'{prefix}whiteSpace=wrap;html=1;convertToSvg=1;fillColor={fill};strokeColor={stroke};strokeWidth=1.5;fontFamily={FONT};fontSize=19;fontColor=#243447;align=center;verticalAlign=middle;spacing=12;','vertex':'1','parent':self.idof(parent) if parent else '1','data-object-ref':obj or n,**self.meta(owner,boundary=boundary)})
  ET.SubElement(c,'mxGeometry',{'x':str(x-px),'y':str(y-py),'width':str(w),'height':str(h),'as':'geometry'});self.nodes[n]=(x,y,w,h,c);return c
 def edge(self,s,t,label='',ss='R',ts='L',pts=None,dashed=False,owner=None,eid=None,extra=''):
  ports={'R':(1,.5),'L':(0,.5),'T':(.5,0),'B':(.5,1),'R1':(1,.25),'R2':(1,.75),'L1':(0,.25),'L2':(0,.75),'T1':(.25,0),'T2':(.75,0),'B1':(.25,1),'B2':(.75,1)}
  sx,sy=ports[ss];tx,ty=ports[ts]; n=eid or 'e'+str(len(self.edges)+1)
  own=owner or self.nodes[s][4].get('data-owner')
  c=ET.SubElement(self.r,'mxCell',{'id':self.idof(n),'value':label,'edge':'1','parent':'1','source':self.idof(s),'target':self.idof(t),'style':f'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;endArrow=blockThin;endFill=1;strokeWidth=1.6;strokeColor=#536b80;fontColor=#243447;fontFamily={FONT};fontSize=16;labelBackgroundColor=#ffffff;spacing=5;exitX={sx};exitY={sy};entryX={tx};entryY={ty};'+('dashed=1;' if dashed else '')+extra,**self.meta(own,'relationship')})
  g=ET.SubElement(c,'mxGeometry',{'relative':'1','as':'geometry'});
  if pts:
   a=ET.SubElement(g,'Array',{'as':'points'})
   for xx,yy in pts:ET.SubElement(a,'mxPoint',{'x':str(xx),'y':str(yy)})
  self.edges.append({'id':self.idof(n),'source':self.idof(s),'target':self.idof(t),'label':label,'owner':own});return c

p=Page('p01','01 系统与信任边界','architecture / control vs data plane',SRC['architecture'],1920,1160)
p.group('public','用户端 / 不受信任输入',40,180,300,790,'external')
p.group('edge','公开接入边界',420,180,300,790)
p.group('control','AnyGrok 私有控制面',800,180,340,790)
p.group('core','中台私网 / 独立权限',1230,640,300,330,'kernel')
p.group('upstream','外部服务 / 独立信任域',1600,180,280,790,'external')
p.node('human','消费方 / 供给方\nX 登录的个人',60,280,'User','external',260,parent='public',obj='platform.person')
p.node('client','客户应用\nAPI Key 仅用于 API',60,770,'Customer','external',260,parent='public',obj='consumer.application')
p.node('react','官网 + Dashboard\nReact / Vite',440,280,w=260,parent='edge',obj='platform.web')
p.node('api','API 边缘 / 反代\n调用数据面',440,770,role='kernel',w=260,parent='edge',obj='platform.api-edge')
p.node('bff','业务后端 + Worker\n身份 / 支付 / 分润 / 提现',840,280,w=260,parent='control',obj='platform.control-api')
p.node('adapter','Sub2API Adapter\n受限内部接口 / 禁通用代理',840,530,w=260,parent='control',obj='platform.gateway-adapter')
p.node('ledger','业务 PostgreSQL\n资金账本 / 归属 / outbox',840,770,role='success',w=260,parent='control',obj='platform.ledger')
p.node('kernel','Sub2API 内核\n运行时扣款唯一执行者\n独立 DB / Redis',1250,750,'Sub2API','kernel',260,140,parent='core',obj='gateway.kernel')
p.node('x','X OAuth\n仅身份 scopes',1620,280,'X','external',240,parent='upstream',obj='external.x-identity')
p.node('psp','支付 / 出款渠道\n服务端验签与查询',1620,530,'PaymentProvider','external',240,parent='upstream',obj='external.payment-provider')
p.node('grok','Grok 上游\n合格资源 / OAuth 待确认',1620,770,'xAI','external',240,parent='upstream',obj='external.grok')
p.edge('human','react','HTTPS 登录 / 操作')
p.edge('react','bff','HTTPS + 用户会话')
p.edge('bff','x','正式 OAuth / PKCE')
p.edge('bff','adapter','内部控制',ss='B',ts='T')
p.edge('bff','ledger','业务事务',ss='L2',ts='L1',pts=[(760,355),(760,795)])
p.edge('bff','psp','HTTPS 订单 / 回调验签',ss='R2',ts='T',pts=[(1190,355),(1190,470),(1740,470)])
p.edge('adapter','kernel','私网管理 / 归属校验',ss='R',ts='T1',pts=[(1180,580),(1180,680),(1315,680)])
p.edge('kernel','ledger','计量证据',ss='L',ts='R',dashed=True)
p.edge('client','api','HTTPS API 请求')
p.edge('api','kernel','仅数据面 / 不经 NestJS',ss='B',ts='B1',pts=[(570,1010),(1315,1010)])
p.edge('kernel','grok','TLS')

p=Page('p02','02 身份与资源映射 · 概念 ER','conceptual ER, NOT physical schema',SRC['identity'],1780,1280)
p.note('disclaimer','概念 ER：基数与归属语义，不是物理表、DDL 或已部署 schema；外部映射含环境 / 内核实例 / 对象类型 / 外部 ID。',40,140,1700,50,size=17,bold=True)
p.node('identity','X Identity\nprovider + stable subject',160,260,'AnyGrok','auth',300,110,obj='identity.x')
p.node('user','平台 User\n一个人可同时消费 + 供给',730,260,w=300,h=110,obj='platform.user')
p.node('consumer','Consumer 主体\nMVP 个人 / 后续组织',260,520,w=300,h=110,obj='consumer.account')
p.node('supplier','Supplier Profile\n合同 / 受益人 / 身份核验',1130,520,w=340,h=110,obj='supplier.profile')
p.node('downuser','Sub2API user\n下游消费余额 / Key 归属',260,780,'Sub2API','kernel',300,110,obj='gateway.consumer-user')
p.node('supply','Supply Account\n稳定资源身份 / 归属版本',1130,780,w=340,h=110,obj='supplier.supply-account')
p.node('key','API Key 引用\n1 个 user 可有多个 Key',260,1020,'AnyGrok','auth',300,110,obj='consumer.api-key-ref')
p.node('upaccount','Sub2API account\n上游凭证 / 调度状态',1130,1020,'Sub2API','kernel',340,110,obj='gateway.upstream-account')
p.edge('identity','user','1 : 1（MVP）',dashed=True,extra='startArrow=ERmandOne;endArrow=ERmandOne;')
p.edge('user','consumer','1 : 1（MVP）',ss='B1',ts='T',pts=[(805,440),(410,440)],dashed=True)
p.edge('user','supplier','1 : 0..1',ss='B2',ts='T',pts=[(955,440),(1300,440)],dashed=True)
p.edge('consumer','downuser','1 : 1 / ready 后',ss='B',ts='T',dashed=True)
p.edge('downuser','key','1 : 0..N',ss='B',ts='T',dashed=True,extra='startArrow=ERmandOne;endArrow=ERmany;')
p.edge('supplier','supply','1 : 0..N',ss='B',ts='T',dashed=True,extra='startArrow=ERmandOne;endArrow=ERmany;')
p.edge('supply','upaccount','1 : 1 / 授权通过',ss='B',ts='T',dashed=True)
p.note('ownership','历史归属按生效时间冻结；解绑不转移历史收益。\n消费余额 ≠ 供应收益 ≠ 上游容量；充值本金不能直接提现。',650,760,390,290,size=19)

p=Page('p03','03 Grok 授权与隔离入池','supply OAuth onboarding',SRC['auth'],1840,1040)
p.node('gate','G0 门禁\n客户端资格 / 商业供给许可\n尚待确认',80,260,role='decision',w=280,h=140,obj='gate.oauth-client')
p.node('apply','供给者申请\n接受协议 / 分享范围',520,280,'User','external',260,100,obj='supply.application')
p.node('session','AnyGrok 授权会话\n绑定 user / 一次性 / TTL',960,280,role='auth',w=280,obj='supply.oauth-session')
p.node('official','官方授权页\nSub2API 生成 URL\n用户在官方完成授权',1400,280,'xAI','auth',300,100,obj='supply.official-consent')
p.node('verify','后端校验授权结果\nstate / PKCE / 身份\n不 fetch 任意回传 URL',1400,580,role='auth',w=300,h=120,obj='supply.authorization-verification')
p.node('isolated','建立中台 account\n原子不可调度 / 隔离池\n凭证仅留受控中台',960,580,'Sub2API','kernel',280,120,obj='gateway.quarantined-account')
p.node('review','继续：权益核验 + 审核\n见第 04 页\n此时仍不可调度',520,580,role='decision',w=280,h=120,shape='rounded=1;',obj='supply.pending-review')
p.node('rejected','门禁 / 授权失败\n拒绝 / 过期 / 串号 / 重放\n不入池、不产生收益',80,580,role='risk',w=280,h=120,obj='supply.authorization-rejected')
p.edge('gate','apply','仅许可明确后')
p.edge('apply','session','申请')
p.edge('session','official','授权链接（会话留后端）')
p.edge('official','verify','允许的回调 / 手工结果',ss='B',ts='T')
p.edge('verify','isolated','校验通过',ss='L',ts='R')
p.edge('isolated','review','保存资源归属',ss='L',ts='R')
p.edge('gate','rejected','未通过：停止',ss='B',ts='T')
p.edge('verify','rejected','校验失败',ss='B',ts='B',pts=[(1550,820),(220,820)])
p.note('guard','禁止收集用户密码 / Cookie；默认 loopback 回调 ≠ 托管 SaaS 回调资格。授权结果不进入埋点或日志。',80,890,1620,40,size=17)

p=Page('p04','04 审核、调度与撤销生命周期','supply review and revocation',SRC['auth'],1900,1160)
p.node('isolated','verifying / 隔离资源\nschedulable = false',80,240,'Sub2API','kernel',280,obj='gateway.quarantined-account')
p.node('entitlement','权益 / 归属 / 隐私核验\n不消费额外付费余额\nprepaid / on-demand',520,240,w=300,h=120,obj='supply.eligibility-check')
p.node('approval','运营审核\n许可 + 证据齐备？',1000,220,role='decision',w=280,h=140,obj='supply.review-gate')
p.node('active','active\n确认分享范围后开启调度',1480,240,'Sub2API','success',280,obj='gateway.active-account')
p.node('denied','pending_review / suspended\n不满足条件：保持不可调度',1000,500,role='risk',w=300,obj='supply.review-hold')
p.node('paused','paused / quota_exhausted\nreauth / rate_limited\n恢复需重新验证条件',1480,500,'Sub2API','decision',280,120,shape='rounded=1;',obj='gateway.unavailable-account')
p.node('request','供给者撤销申请\nrevoking（不立即声称完成）',1480,800,'User','external',280,110,obj='supply.revoke-request')
p.node('halt','停止新调度\n等待内核与缓存确认',1040,800,'Sub2API','kernel',260,110,obj='gateway.scheduling-stop')
p.node('drain','在途请求\n按政策结束 / 中止',600,800,'Sub2API','kernel',260,110,obj='gateway.inflight-drain')
p.node('revoke','撤销上游授权\n删除 / 失效相应凭证',160,800,'Sub2API','auth',260,110,obj='supply.upstream-revoke')
p.node('done','revoked / 确认完成\n历史归属、结算和债务保留',160,500,role='success',w=280,h=110,obj='supply.revoked')
p.node('unknown','撤销失败 / 未确认\n本地仍禁调度\n提示去官方撤销并核查',600,500,role='risk',w=280,h=120,obj='supply.revocation-pending')
p.edge('isolated','entitlement','只读 / 低成本探测')
p.edge('entitlement','approval','核验结果')
p.edge('approval','active','通过')
p.edge('approval','denied','否',ss='B',ts='T')
p.edge('active','paused','暂停 / 失效 / 限额',ss='B',ts='T')
p.edge('paused','request','随时申请撤销',ss='B',ts='T')
p.edge('active','request','active 也可撤销',ss='R',ts='R',pts=[(1830,290),(1830,855)],dashed=True)
p.edge('request','halt','发出禁调度指令',ss='L',ts='R')
p.edge('halt','drain','停止确认后',ss='L',ts='R')
p.edge('drain','revoke','收尾完成',ss='L',ts='R')
p.edge('revoke','done','成功回执',ss='T',ts='B')
p.edge('revoke','unknown','失败 / 超时',ss='L',ts='L',pts=[(80,855),(80,730),(540,730),(540,560)],dashed=True)
p.note('guard','暂停和撤销不同：先控制真实调度，再确认上游授权失效；不得因解除绑定删除已发生的计量或收益。',80,970,1720,50,size=18)

# Sequence geometry is generated by the skill's seqlayout module, not hand placed.
seq={"title":"05 充值到账时序","participants":[{"id":"customer","label":"客户\nUser"},{"id":"bff","label":"AnyGrok\n业务后端"},{"id":"psp","label":"支付渠道\nExternal"},{"id":"ledger","label":"账本 / Outbox\nAnyGrok"},{"id":"core","label":"Sub2API\n执行余额"}],"messages":[
{"from":"customer","to":"bff","label":"01 创建订单（金额 / 币种未定）","activate":False},
{"from":"bff","to":"psp","label":"02 建立托管支付订单","activate":False},
{"from":"psp","to":"customer","label":"03 托管支付页；用户付款","return":True},
{"from":"psp","to":"bff","label":"04 服务端支付通知（可重复）","async":True,"activate":False},
{"from":"bff","to":"psp","label":"05 验签 + 必要查询 / 订单金额币种归属","activate":False},
{"from":"psp","to":"bff","label":"06 已核实支付状态","return":True},
{"from":"bff","to":"ledger","label":"07 事务：支付去重 + 预付负债 + outbox","activate":False},
{"from":"ledger","to":"bff","label":"08 待执行加额度指令；固定业务键","return":True},
{"from":"bff","to":"core","label":"09 add 额度 / Idempotency-Key 固定","activate":False},
{"from":"core","to":"bff","label":"10 确认回执 / 原操作结果","return":True},
{"from":"bff","to":"ledger","label":"11 记录额度到账回执 + 对账关联","activate":False},
{"from":"bff","to":"customer","label":"12 已确认可用；未确认则显示到账中","return":True}]}
(OUT/'05-payment.sequence.json').write_text(json.dumps(seq,ensure_ascii=False,indent=2),encoding='utf-8')
spec=importlib.util.spec_from_file_location('skillseq',SKILL/'scripts/seqlayout.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
mod.MIN_SPACING=400;mod.LIFELINE_W=240;mod.ROW=70;mod.HEADER_H=60;mod.TOP=80
raw=ET.fromstring(mod.layout(seq));d=raw.find('diagram');d.set('id','p05');d.set('name','05 充值到账时序');model=d.find('mxGraphModel');r=model.find('root');model.set('pageWidth','2140');model.set('pageHeight','1460');model.set('background','#ffffff')
# shift generated geometry downward to leave a draft header; preserve calculated message anchors.
for c in list(r):
 old=c.get('id');
 if old in ['0','1']:continue
 c.set('id','p05_'+old)
 for k in ['source','target','parent']:
  val=c.get(k)
  if val and val not in ['0','1']:c.set(k,'p05_'+val)
 sender=seq['messages'][int(old[1:])]['from'] if old.startswith('m') and old[1:].isdigit() else old
 c.set('data-owner','Sub2API' if sender=='core' else 'PaymentProvider' if sender=='psp' else 'User' if sender=='customer' else 'AnyGrok')
 c.set('data-kind','relationship' if c.get('edge')=='1' else 'node');c.set('data-authority','proposed-draft-v0.2');c.set('data-source-ref',SRC['payment']);c.set('data-data-class','metadata-only');c.set('data-object-ref',old)
 c.set('style',c.get('style','')+f'fontFamily={FONT};fontSize=17;fontColor=#243447;'+('fillColor=#dae8fc;strokeColor=#6c8ebf;' if c.get('vertex')=='1' else 'labelBackgroundColor=#ffffff;'))
 g=c.find('mxGeometry')
 if g is not None and c.get('parent')=='1' and c.get('vertex')=='1':g.set('y',str(float(g.get('y','0'))+120))
 # no self messages => no generated absolute edge waypoints.
for nid,value,y,size in [('title','05 充值到账时序',20,30),('status','DRAFT v0.2 · 拟建非部署 · 门禁待验证 · 金额 / 费率未定 · 本地不用虚拟化',80,16),('safety','超时：查询同一原操作；未知结果不重复加款。幂等 TTL 到期或协调器不可用必须人工核查。充值本金不能直接提现。',1320,17),('source','来源：'+SRC['payment']+'  |  seqlayout.py 自动几何；实线请求，虚线通知 / 回执；无凭证值或支付卡号。',1390,14)]:
 c=ET.SubElement(r,'mxCell',{'id':'p05_'+nid,'value':value,'vertex':'1','parent':'1','style':f'text;html=1;whiteSpace=wrap;align=left;fontFamily={FONT};fontSize={size};fontColor=#243447;','data-owner':'AnyGrok','data-kind':'annotation','data-authority':'proposed-draft-v0.2','data-source-ref':SRC['payment'],'data-data-class':'metadata-only'})
 ET.SubElement(c,'mxGeometry',{'x':'40','y':str(y),'width':'2050','height':'50','as':'geometry'})
mx.append(d)
seq_meta={'id':'p05','title':'05 充值到账时序','flow':'payment confirmed -> ledger/outbox -> idempotent credit -> receipt','source':SRC['payment'],'layout':'bundled seqlayout.py deterministic','width':2140,'height':1460}

p=Page('p06','06 调用、重试与唯一执行扣费','request / attempt / debit',SRC['payment']+' ; '+SRC['usage'],1840,1260)
p.node('request','客户逻辑请求 R\n租户 / Key / 请求模型',80,260,'Customer','external',280,obj='usage.logical-request')
p.node('validate','Sub2API 鉴权 / 预算\n并发约束需实测',520,260,'Sub2API','kernel',280,obj='gateway.request-admission')
p.node('select','选择合格供给\n排除本人 / 关联受益人',960,260,'Sub2API','kernel',280,obj='gateway.supply-selection')
p.node('a','Attempt A\n记录真实 account / 结果',1400,260,'Sub2API','kernel',280,obj='usage.attempt-a')
p.node('b','Attempt B\n仅响应开始前允许的重试',1400,550,'Sub2API','kernel',280,120,obj='usage.attempt-b')
p.node('confirmed','最终计量确认\nactual account + usage\n缺证据不作零用量',960,550,'Sub2API','success',280,120,obj='usage.confirmed-metering')
p.node('debit','Sub2API 最终消费扣费\n唯一运行时执行者\n内部重试不重复扣整单',520,550,'Sub2API','kernel',280,120,obj='usage.final-debit')
p.node('evidence','稳定扣费 / usage 证据\nAnyGrok inbox 去重摄取\n见第 07 页收益归因',80,550,w=280,h=120,obj='usage.billing-evidence')
p.node('pending','billing_pending / 异常核查\n无最终 usage / 中断 / 超时\n不释放可提现收益',740,850,role='risk',w=340,h=120,obj='usage.billing-pending')
p.edge('request','validate','HTTPS / 元数据')
p.edge('validate','select','通过')
p.edge('select','a','选择 A')
p.edge('a','b','A 失败：允许重试',ss='B',ts='T')
p.edge('b','confirmed','B 成功',ss='L',ts='R')
p.edge('a','confirmed','A 成功 / 不走 B',ss='L2',ts='T',pts=[(1330,335),(1330,470),(1100,470)])
p.edge('confirmed','debit','实际计量',ss='L',ts='R')
p.edge('debit','evidence','已扣费事实',ss='L',ts='R')
p.edge('confirmed','pending','未确认 / 部分输出待核实',ss='B',ts='T2',pts=[(1100,760),(995,760)],dashed=True)
p.note('guard','首版不在 SSE 已输出后透明跨账号续接。每次尝试独立保留账号归属；失败重试成本不能伪装第二份客户收入。',80,1010,1660,40,size=17)

p=Page('p07','07 计费证据到供给收益归因','billing evidence / attribution / earning',SRC['usage']+' ; '+SRC['privacy'],1840,1260)
p.node('evidence','已核实扣费证据\n稳定事件 ID / 请求 / 账号',80,260,w=300,h=110,obj='usage.billing-evidence')
p.node('join','关联历史归属 + 规则快照\n请求发生时的受益人 / 费率',550,260,w=300,h=110,obj='earning.attribution-snapshot')
p.node('gate','合格收益门禁\n实付 / 归因 / 非关联 / 有证据？',1040,240,role='decision',w=300,h=150,obj='earning.eligibility-gate')
p.node('hold','排除 / 待核实\n赠金、关联自消费、缺失证据\n平台整响应缓存：无本次供给',1490,260,role='risk',w=300,h=140,obj='earning.excluded-or-pending')
p.node('basis','合格净额（金额未定）\n实付核销 - 已公示费用/调整',1040,580,w=300,h=120,obj='earning.qualified-net')
p.node('earning','收益 = 净额 × 分成 × 权重\n分成费率未定 / 权重和 ≤ 1\n总收益 ≤ 合格净额',550,580,role='success',w=320,h=140,obj='earning.pending-line')
p.node('settle','待结算收益条目\n唯一键 / 原交易关联\n不是即时可提现余额',80,580,w=300,h=140,obj='earning.pending-settlement')
p.node('views','双视图隔离\n客户：自己的消费账单\n供给者：匿名资源用量 + 收益',550,850,role='auth',w=320,h=120,obj='privacy.role-separated-views')
p.edge('evidence','join','核验后摄取')
p.edge('join','gate','归属 / 价格 / 资金来源')
p.edge('gate','hold','否 / 排除')
p.edge('gate','basis','是',ss='B',ts='T')
p.edge('basis','earning','冻结规则版本',ss='L',ts='R')
p.edge('earning','settle','幂等入收益账',ss='L',ts='R')
p.edge('earning','views','最少必要元数据',ss='B',ts='T',dashed=True)
p.note('guard','上游前缀缓存 ≠ 平台整响应缓存。供应商不得看到客户身份、IP、提示词或输出；上游账号历史可见性仍是上线门禁。',80,1010,1660,40,size=17)

p=Page('p08','08 周结、风险保留与调整','weekly close -> conditional release',SRC['settlement'],1840,1100)
p.node('usage','已核验待结算条目\n去重 / 归属 / 规则快照',80,250,w=300,h=110,obj='settlement.eligible-lines')
p.node('watermark','周期水位 + 对账截止\nAsia/Taipei 周一 00:00\n左闭右开 / 日程待定',550,250,role='decision',w=300,h=140,shape='rounded=1;',obj='settlement.period-watermark')
p.node('close','周结确认\n冻结证据 / 结算单唯一\n不是资金风险立即结束',1040,250,w=300,h=130,obj='settlement.closed-batch')
p.node('risk','风控 / 准备金规则\n比例、释放条件未定',1490,250,role='decision',w=300,h=130,obj='settlement.release-gate')
p.node('reserve','风险保留余额\n拒付风险可能跨周\n不可提现',1490,600,role='risk',w=300,h=120,obj='wallet.risk-held')
p.node('available','已释放可提现余额\n仅收益，非充值本金\n见第 09 页',1040,600,role='success',w=300,h=120,obj='wallet.withdrawable-earnings')
p.node('statement','发布结算单 / 申诉入口\n按资源、周期追溯',550,600,w=300,h=120,obj='settlement.statement')
p.node('adjust','迟到计量 / 退款 / 拒付\n新调整单关联原交易/原周期\n不静默修改已关账结算单',80,600,role='risk',w=320,h=140,obj='settlement.adjustment')
p.edge('usage','watermark','周期归集')
p.edge('watermark','close','数据与对账齐备')
p.edge('close','risk','确认收益')
p.edge('risk','reserve','保留部分',ss='B',ts='T')
p.edge('risk','available','释放部分',ss='L2',ts='T',pts=[(1410,347),(1410,470),(1190,470)])
p.edge('reserve','available','条件满足再释放',ss='L',ts='R',dashed=True)
p.edge('available','statement','已释放 / 保留分别展示',ss='L',ts='R')
p.edge('statement','adjust','后续事件 / 争议',ss='L',ts='R',dashed=True)
p.edge('adjust','watermark','进入后续周期核验',ss='T',ts='B1',pts=[(240,470),(625,470)],dashed=True)
p.note('guard','周结任务可重放但不能重复入账。七天不是拒付风险上限；保留额及追索责任需经营、渠道和合同共同确认。',80,890,1640,50,size=18)

p=Page('p09','09 提现与 result_unknown 处理','earnings payout lifecycle',SRC['settlement'],1900,1160)
p.node('available','已释放可提现收益\n≠ 充值本金 / 赠金 / 容量',80,240,role='success',w=300,h=110,obj='wallet.withdrawable-earnings')
p.node('request','用户随时申请\nKYC / 地区 / 收款账户\n最低额、费率未定',550,240,'User','external',300,130,obj='payout.request')
p.node('reserve','原子占款\navailable → payout_inflight\n并发申请不能重复使用',1040,240,w=300,h=130,obj='payout.funds-reserved')
p.node('review','审核与风控\n首版人工复核',1490,240,role='decision',w=300,h=130,obj='payout.review-gate')
p.node('submit','渠道出款 processing\n固定出款业务键 / 单一原单',1490,580,'PaymentProvider','external',300,120,obj='payout.processing')
p.node('unknown','result_unknown\n超时 ≠ 失败\n继续占款，不解冻 / 不重付',1040,580,role='risk',w=300,h=140,obj='payout.result-unknown')
p.node('query','查询 / 验签原出款\n只核查同一原单',550,580,w=300,h=120,obj='payout.original-operation-query')
p.node('decision','结果已明确？',80,560,role='decision',w=300,h=140,obj='payout.confirmation-gate')
p.node('paid','paid\n核销收益应付 / 保存凭证',80,850,role='success',w=300,h=110,obj='payout.paid')
p.node('failed','failed / cancelled 已确认\n释放占款回收益钱包\n不能错误增加消费余额',550,850,role='risk',w=320,h=130,obj='payout.confirmed-failure')
p.node('hold','审核拒绝 / 未决\n拒绝按政策释放；未决保持占款\n可审计，不删除原单',1490,850,role='risk',w=300,h=130,obj='payout.review-hold')
p.edge('available','request','仅该余额可申请')
p.edge('request','reserve','权限 / 幂等校验')
p.edge('reserve','review','已占款')
p.edge('review','submit','通过',ss='B',ts='T')
p.edge('review','hold','拒绝 / 未决',ss='R',ts='R',pts=[(1830,305),(1830,915)],dashed=True)
p.edge('submit','unknown','超时 / 结果不确定',ss='L',ts='R')
p.edge('unknown','query','查询原操作',ss='L',ts='R')
p.edge('query','decision','已核验回执',ss='L',ts='R')
p.edge('decision','paid','成功',ss='B1',ts='T1')
p.edge('decision','failed','确定失败 / 撤销',ss='B2',ts='T',pts=[(305,770),(710,770)])
p.edge('decision','unknown','仍未知：不释放',ss='T',ts='T',pts=[(230,450),(1190,450)],dashed=True)
p.note('guard','可随时申请 ≠ 即时到账。支付渠道时效、税费、风控和审核以正式规则为准；结果未知时禁止再发新款。',80,1020,1720,40,size=17)

# Persist multi-page editable document and independent page sources.
ET.indent(mx,space='  ')
ET.ElementTree(mx).write(OUT/'anygrok-logic-atlas.drawio',encoding='utf-8',xml_declaration=True)
manifest=[]
for idx,d in enumerate(mx.findall('diagram'),1):
 single=ET.Element('mxfile',{'host':'AnyGrok draft v0.2'});single.append(copy.deepcopy(d));slug=d.get('id')
 name=f'{idx:02d}-{slug}.drawio';ET.ElementTree(single).write(OUT/name,encoding='utf-8',xml_declaration=True)
 page=next((p for p in pages if p.id==slug),None)
 info={'id':slug,'number':idx,'name':d.get('name'),'source':str((OUT/name).relative_to(ROOT)),'draft_png':f'diagrams/drawio/{idx:02d}-{slug}.draft.png','dom':f'qa/drawio-{slug}.dom.html','flow':page.flow if page else seq_meta['flow'],'references':page.src if page else seq_meta['source'],'layout':'manual small view (<15 business nodes), per skill fallback' if page else 'bundled seqlayout.py deterministic','business_nodes':len(page.nodes) if page else len(seq['participants']),'status':'source-created; rendering-pending'}
 manifest.append(info)
report={'version':'draft v0.2','scope':'proposed requirements, NOT deployed architecture','source_documents':[{'path':'docs/01-product-and-architecture.md','sha256':hashlib.sha256((ROOT/'01-product-and-architecture.md').read_bytes()).hexdigest()},{'path':'docs/02-sub2api-feasibility-and-validation.md','sha256':hashlib.sha256((ROOT/'02-sub2api-feasibility-and-validation.md').read_bytes()).hexdigest()}],'atlas':'diagrams/drawio/anygrok-logic-atlas.drawio','pages':manifest,'native_cli':None,'graphviz':None,'render_strategy':'isolated headless Edge / diagrams.net viewer DOM fallback','automatic_visual_repair_limit':2,'claims':['OAuth client eligibility pending','commercial pooling license pending','amount and rates undecided','no local virtualization','no prompts or credentials embedded','recharge principal cannot go to payout'],'semantic_scope':'declared logical relationships only, no runtime security or commercial permission proof'}
(OUT/'manifest.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'atlas':str(OUT/'anygrok-logic-atlas.drawio'),'pages':[(x['id'],x['name'],x['business_nodes']) for x in manifest]},ensure_ascii=False,indent=2))
