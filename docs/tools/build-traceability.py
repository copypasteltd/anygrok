from pathlib import Path
import re,json,csv
ROOT=Path(__file__).resolve().parents[1]
REQ=ROOT/'requirements'
def seq(prefix,a,b): return [f'{prefix}-{i:03d}' for i in range(a,b+1)]
def t(*ids): return [f'TC-{i:03d}' for i in ids]
# Manually reviewed primary verification relationships. These are plans, never execution results.
rows={
'FR-ID-001':('/login; /auth/x/callback','Identity / Session','G1',[1,2,3],[1,4,5]),
'FR-ID-002':('/app/onboarding','ConsumerAccount / GatewayMapping','G1',[1,4,8,16,46],[1,3,9]),
'FR-ID-003':('/app/settings/security','Session','G1',[4,37],[1,5,11]),
'FR-ID-004':('/app/settings/security; 恢复流程','StepUpEvidence','G1',[4,25,37],[1,5,11]),
'FR-ID-005':('/app; 资格提示','角色 / 资格 / account status','G1',[4,35,37],[1,5,11]),
'FR-ID-006':('/app/settings/profile; notifications','User / ConsentVersion','G1-P1',[38,39],[1,5]),
'FR-CONS-001':('/app/consume; /app/models','Catalog / BalanceObservation','G1',[20,35,41],[3,5,7]),
'FR-CONS-002':('/app/keys','ApiKeyRef / KeyOperation','G1',[4,5,40],[1,3,5,11]),
'FR-CONS-003':('/app/keys/:keyId','ApiKeyRef','G1',[5,29,40],[3,5,11]),
'FR-CONS-004':('/app/keys/:keyId','KeyPolicyVersion','G1',[10,34,40],[3,5,10]),
'FR-CONS-005':('/app/models; API数据面','LogicalRequest / RequestAttempt','G1',[10,11,12,13,14,31,40],[3,7,10]),
'FR-CONS-006':('/app/usage/:requestRef','UsageEvidence / DebitEvidence','G1',[4,12,14,15,41],[1,5,7,8]),
'FR-CONS-007':('/app/analytics','UsageProjection / ExportOperation','G1-P1',[4,15,32,39,41],[5,7,8]),
'FR-CONS-008':('/app/billing/top-up; orders','PaymentOrder / CreditOperation','G1',[6,7,8,9,10,45],[5,6,9,10]),
'FR-SUP-001':('/app/supply/apply','SupplierProfile / Application','G2',[2,3,17,35],[1,4,5]),
'FR-SUP-002':('/app/supply/connect','SupplyAuthorizationSession','G2',[2,3,17],[4,5,11]),
'FR-SUP-003':('/app/supply/connect','SupplyResource / GatewayMapping','G2',[2,4,17,19,46],[1,3,4]),
'FR-SUP-004':('/app/supply/accounts/:resourceId','CapacityObservation / 多轴状态','G2',[18,20,35],[3,4,5]),
'FR-SUP-005':('/app/supply/accounts/:resourceId; /ops','verifying / approval / schedulable','G2',[17,20,26,35],[3,4,11]),
'FR-SUP-006':('/app/supply/accounts/:resourceId/sharing','SharePolicyVersion / included isolation','G2',[20,21,40],[3,4,10]),
'FR-SUP-007':('/app/supply/accounts/:resourceId','暂停操作 / 调度确认','G2',[18,33,43],[3,4,5]),
'FR-SUP-008':('/app/supply/accounts/:resourceId','revoking / revoked / 凭证版本','G2',[2,18,19,28],[1,4,11]),
'FR-SUP-009':('/app/supply/usage','匿名UsageProjection','G2',[4,11,14,19,26],[1,5,7,8]),
'FR-SUP-010':('/app/earnings; settlements; payouts','EarningLine / Statement / WithdrawalOrder','G2估算-G3真实',[22,23,24,39,44],[5,10]),
'FR-OPS-001':('/ops','RBAC / ApprovalEvidence','G1',[4,25,42,43],[1,5,11]),
'FR-OPS-002':('/ops/supply; risk','RiskCase / 审核','G2',[17,20,21,35,43],[3,4,5]),
'FR-OPS-003':('/app/support; /ops/tickets','SupportCase / DisputeRef','G1',[4,42],[1,5,11]),
'FR-OPS-004':('/ops/configuration','PricingVersion / RuleVersion','G1-G3',[19,30,41,43,47],[5,7,12]),
'FR-OPS-005':('/ops/alerts; incidents','Incident / CapabilityFlag','G1-G3',[27,30,33,43],[2,8,11,12]),
'FR-OPS-006':('/ops/audit','AuditLog / AdjustmentRef','G1-G3',[4,25,36,42,43],[5,8,11]),
'FR-BILL-001':('/app/billing/top-up','FinancialQuote / PaymentOrder','G1',[6,7,45],[5,6,10]),
'FR-BILL-002':('/app/billing/orders','PaymentAttempt / ProviderPaymentEvent','G1',[6,7,9,45],[5,6,8]),
'FR-BILL-003':('/app/billing/orders; onboarding','CreditOperation / Outbox','G1',[8,9,10,16,46],[8,9,10]),
'FR-BILL-004':('/app/billing; earnings','CreditLot / FundingAllocation','G1',[13,21,22,23],[7,10]),
'FR-BILL-005':('/app/usage','LogicalRequest / Attempt / DebitEvidence','G1',[10,11,12,13,14,15,46,47],[7,8,10]),
'FR-BILL-006':('/app/billing; /app/payouts','Money / Rate / QuoteSnapshot','G1',[14,45],[5,7,10]),
'FR-BILL-007':('/ops/reconciliation','ReconciliationRun / Case','G1-G3',[8,9,15,16,27,28,46],[8,9,10]),
'FR-BILL-008':('/app/billing/orders; /ops/refunds','RefundCase / ChargebackCase','G1-G3',[6,10,22,24,45],[6,9,10]),
'FR-SET-001':('/app/supply/usage','OwnershipVersion / RequestAttempt','G2-G3',[11,15,17,19,46,47],[1,7,10]),
'FR-SET-002':('/app/earnings','EarningLine / FundingAllocation','G2-G3',[11,12,13,14,21,22,46],[7,8,10]),
'FR-SET-003':('/app/settlements; /ops/settlements','SettlementBatch / Statement','G3',[15,16,22,32],[7,8,10]),
'FR-SET-004':('/app/settlements/:id','Adjustment / CreditLot追溯','G3',[19,22,24,44,47],[7,8,10]),
'FR-SET-005':('/app/earnings; /ops/risk','RiskCase / pending-held-available','G3',[20,21,22,23,25],[3,7,10]),
'FR-SET-006':('/app/settlements; 受控导出','Statement / 匿名凭证','G3',[4,19,22,26,32,36,41],[1,5,7,8]),
'FR-PAY-001':('/app/payout-accounts; payouts','FinancialQuote / BeneficiaryRef','G3',[23,25,35,45],[5,10,11]),
'FR-PAY-002':('/app/payouts','available → reserved','G3',[23,24,44],[5,8,10]),
'FR-PAY-003':('/ops/payouts; /app/payouts','review / ApprovalEvidence','G3',[23,25,43,44,45],[5,10,11]),
'FR-PAY-004':('/app/payouts/:payoutId','PayoutAttempt / result_unknown','G3',[9,16,24,28,44],[6,8,10]),
'FR-PAY-005':('/app/payouts/:payoutId','ProviderPayoutEvent / paid','G3',[7,24,25,29,44],[6,8,10]),
'FR-PAY-006':('/app/payouts/:payoutId','cancel_requested / cancelled','G3',[18,23,24,44,45],[5,6,10])}
cat=[]
for f in sorted(REQ.glob('*.md')):
    if f.name.startswith('07-'):continue
    text=f.read_text(encoding='utf-8')
    for m in re.finditer(r'^### ((?:FR-[A-Z]+|IR)-\d{3})[ —｜]+(.+)$',text,re.M):
        ident,title=m.groups(); end=text.find('\n### ',m.end()); block=text[m.end():end if end>=0 else len(text)]
        pri=re.search(r'P[012]',block)
        cat.append({'id':ident,'title':title,'source':'requirements/'+f.name,'line':text[:m.start()].count('\n')+1,'priority':pri.group() if pri else 'P0-target','kind':'FR' if ident.startswith('FR') else 'IR'})
    for line_no,line in enumerate(text.splitlines(),1):
        m=re.match(r'\| (NFR-[A-Z]+-\d{3}) \| (.+?) \|',line)
        if m:cat.append({'id':m[1],'title':m[2],'source':'requirements/'+f.name,'line':line_no,'kind':'NFR','priority':'P0-target'})
    if f.name=='03-financial-rules.md':
        ac=re.findall(r'^\| (AC-[A-Z]+-\d{3}-[A-Z]) \|',text,re.M)
    if f.name=='06-quality-and-acceptance.md':
        tc={m[1]:{'title':m[2],'source':f.name,'status':'NOT_RUN'} for m in re.finditer(r'^\| (TC-\d{3}) \| (.+?) \|',text,re.M)}
fr=[c for c in cat if c['kind']=='FR'];assert len(fr)==50,(len(fr),[c['id'] for c in fr])
assert set(c['id'] for c in fr)==set(rows)
assert len(tc)==47,len(tc)
assert len(ac)==62,len(ac)
for c in cat:
    if c['kind']=='FR':
        pages,state,gate,tests,irs=rows[c['id']];c.update(pages=pages,state=state,gate=gate,tests=t(*tests),integration=seq('IR',1,1) if False else [f'IR-{i:03d}' for i in irs],status='SPECIFIED_NOT_IMPLEMENTED')
        for x in c['tests']:assert x in tc,x
irs=[c for c in cat if c['kind']=='IR'];nfr=[c for c in cat if c['kind']=='NFR'];assert len(irs)==12;assert len(nfr)==21
out=['# AnyGrok 需求追踪矩阵与评审闭环','', '- 版本：draft v0.2 · 待用户评审。','- 本表关联的是需求、设计和拟执行验收，不是实现覆盖率或测试通过率。所有TC均为 NOT_RUN；外部门禁未因文档交付而通过。','- 功能需求50条，集成要求12条，非功能21条；资金子验收62组，系统场景47条，决策22项。','', '## 1. 追踪规则','', '1. 单条功能以原文为权威；这里给出主要页面/实体、所属门禁、集成契约和主要验收场景。映射不表示少数TC替代原条目全部验收。','2. 62个AC为资金细粒度Given/When/Then，和TC互补，不能仅跑TC就宣称全部AC通过。','3. 需求变更保留ID并版本化；语义完全变更时新增ID，更新规则、页面、状态、API、图表和测试，不能只改营销文案。','4. 页面路由是建议，领域实体是概念；图表为主路径摘要，复杂守卫以领域/资金文档为准。','', '## 2. 功能—页面—领域—契约—验收','', '| 需求 | 优先级/阶段 | 页面入口 | 关键实体/状态 | 主要IR | 主要TC（均未执行） |','|---|---|---|---|---|---|']
for c in fr:
    link=f"[{c['id']} {c['title']}](<{Path(c['source']).name}#L{c['line']}>)"
    out.append(f"| {link} | {c['priority']} / {c['gate']} | {c['pages']} | {c['state']} | {', '.join(c['integration'])} | {', '.join(c['tests'])} |")
out+=['','## 3. 资金AC的完整登记','', '| 功能需求 | 细粒度AC（全部 NOT_RUN） | 汇入TC |','|---|---|---|']
for c in fr:
    if c['id'].startswith(('FR-BILL','FR-SET','FR-PAY')):
        suffix=c['id'][3:];acs=[x for x in ac if x.startswith('AC-'+suffix+'-')];assert acs,c['id'];c['acceptanceCriteria']=acs
        out.append(f"| {c['id']} | {', '.join(acs)} | {', '.join(c['tests'])} |")
irmap={1:[1,4,17,19,46],2:[27,28,31,36],3:[4,5,17,20,21,40],4:[2,3,17,18,20,35],5:[4,5,6,23,25,34,37,38,39,42,43,45],6:[6,7,24,29],7:[11,12,13,14,15,19,46,47],8:[9,15,16,22,27,28,46],9:[8,9,10,16],10:[10,11,12,13,21,22,23,24,44,45],11:[3,4,5,25,26,29,34,35],12:[30,31,35,36,41,43]}
out+=['','## 4. 集成契约追踪','', '| IR | 相关功能 | 主要测试 |','|---|---|---|']
for c in irs:
    n=int(c['id'][-3:]);tests=t(*irmap[n]);c.update(tests=tests,status='SPECIFIED_NOT_IMPLEMENTED')
    related=[f['id'] for f in fr if c['id'] in f['integration']]
    out.append(f"| [{c['id']} {c['title']}](<05-system-and-api-contracts.md#L{c['line']}>) | {', '.join(related)} | {', '.join(tests)} |")
nfrtests={'SEC-001':[1,2,3,37],'SEC-002':[4,23,25,37,38,42,43],'SEC-003':[5,18,29],'SEC-004':[2,3,34,42],'SEC-005':[6,7,24,29],'SEC-006':[4,13,26],'SEC-007':[9,14,21,22,23,25,45],'SEC-008':[3,20,26,29,35],'REL-001':[1,6,9,10,16,17,23,24,44,46],'REL-002':[7,15,16,27,30,46],'REL-003':[8,9,12,16,18,24,27,44],'REL-004':[11,12,13,14,15,19,20,22,47],'REL-005':[27,28],'PERF-001':[31],'PERF-002':[31],'PERF-003':[32],'PERF-004':[32],'OPS-001':[27,32,33],'OPS-002':[28,36],'OPS-003':[30,33,43],'OPS-004':[36]}
out+=['','## 5. 非功能验收追踪','', '| NFR | 原规范 | 主要TC |','|---|---|---|']
for c in nfr:
    tests=t(*nfrtests[c['id'][4:]]);c.update(tests=tests,status='SPECIFIED_NOT_TESTED');out.append(f"| {c['id']} | [要求与方法](<06-quality-and-acceptance.md#L{c['line']}>) | {', '.join(tests)} |")
out+=['','## 6. 逻辑图与文档主题','', '| 图 | 主要主题 | 关联需求 |','|---|---|---|', '| [Archify A1 总体架构](<../diagrams/archify/architecture-20261202-042029/anygrok-architecture.html>) | 业务控制面/内核数据面/唯一扣费 | IR-001/002/003/010/011 |', '| [Archify A2 资金证据流](<../diagrams/archify/funds-20261202-042029/anygrok-funds.html>) | 本金、规则快照、计量与分润 | FR-BILL-003/004/005/007；FR-SET-001~005 |', '| [Archify A3 提现状态](<../diagrams/archify/payout-20261202-042029/anygrok-payout.html>) | 占款/审批/支付/unknown | FR-PAY-001~006；TC-023/024/044/045 |', '| [Draw.io 图册](<../diagrams/drawio/atlas-review.html>) / [编辑源](<../diagrams/drawio/anygrok-logic-atlas.drawio>) | 系统、身份关系、授权/撤销、充值、消费归因、资金、周结、提现 | 具体页对照见图册说明；涉及全部七类FR |', '| [甘特依赖路线图](<../roadmap/roadmap.html>) | G0~G3情景依赖、外部门禁、缓冲、G4另列 | [DEC-022及排期假设](<00-scope-and-decisions.md>) |', '', '## 7. 待决策与责任闭环', '', '- 决策唯一登记源为[范围与决策](<00-scope-and-decisions.md>)的 DEC-001~022；图表或示例不关闭TBD。','- 开放真实订阅供给的前提：DEC-001商业、DEC-011客户端、DEC-012上游隐私、DEC-016现金隔离，以及DEC-017/018计量/重试。','- 收款/出款的前提：DEC-006地区币种税务、DEC-007渠道、DEC-008分润、DEC-009周期释放、DEC-010提现准备金。','- G0研究评审与外部许可状态独立；即使原型完成，也不得把未批业务改为生产。', '', '## 8. 静态可追踪与真实验证的区别', '', '- 本轮可验证：ID唯一/连续、引用存在、AC与FR归属、TC映射、JSON样例、文件链接、图源结构及路线图派生一致性。','- 本轮不能证明：真实OAuth、上游权益/许可、支付出款、内核计费准确性、性能SLA、隐私门禁或生产可用性。','- [交付检查报告](<../qa/documentation-validation.md>)列实际完成的静态/图表检查及未完成的浏览器标准门禁。','']
(REQ/'07-traceability.md').write_text('\n'.join(out),encoding='utf-8')
(ROOT/'qa/requirement-catalog.json').write_text(json.dumps({'version':'draft v0.2','requirements':cat,'financialAC':ac,'testCases':tc,'decisionCount':22,'businessTests':'NOT_RUN'},ensure_ascii=False,indent=2),encoding='utf-8')
with (REQ/'07-traceability.csv').open('w',encoding='utf-8-sig',newline='') as f:
    writer=csv.writer(f);writer.writerow(['id','title','priority','gate','pages','state','integration','planned_tests','status'])
    for c in fr:writer.writerow([c['id'],c['title'],c['priority'],c['gate'],c['pages'],c['state'],','.join(c['integration']),','.join(c['tests']),c['status']])
print(json.dumps({'FR':len(fr),'IR':len(irs),'NFR':len(nfr),'AC':len(ac),'TC':len(tc)},ensure_ascii=False))
