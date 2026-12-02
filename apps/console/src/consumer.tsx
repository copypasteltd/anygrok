import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, ArrowUpRight, KeyRound, Layers3, Plus, ShieldCheck, Wallet, Search, RotateCw, Trash2 } from 'lucide-react';
import { Amount, Badge, Button, Card, CopyButton, DataTable, DataTime, Dialog, Empty, Field, Notice, PageHeading, State, formatDecimal, type Column } from '@anygrok/ui';
import { api, write, stepUpForIntent, ApiError, object, text, list, items, strings, idOf, useCommand, type JsonRecord, metadataOf } from './api';
import { useApi, useCatalog, useSession, siteOrigin } from './session';
import { actionCapability, isFinalKeyState } from './capabilities';
import { queryString, summaryRows, frozenQueryParams } from './query-state';
import { Coverage, Pagination, UsageFilters, ExportPanel } from './query-ui';
import { sessionEvent } from './session-events';
import { QueryView, CommandError, CommandResult, OperationPanel, Ref, DetailRows, ClosedNative } from './shared';
export function Dashboard() { const s = useSession(); return <><PageHeading eyebrow="WORKSPACE / OVERVIEW" title={'欢迎回来，' + text(s.user.display_name, '开发者')} description="接入、供给与资产各自清楚。所有金额和执行状态以服务端已确认结果为准。" action={<Link className="ag-button ag-button--primary" to="/app/keys"><KeyRound size={16} aria-hidden="true"/>管理 API Key</Link>}/><div className="stack"><BalanceCards /><div className="grid-2"><Card title="你的构建入口" description="不在浏览器内代发任何模型计费请求"><div className="quick-links"><Link to="/app/models"><Layers3 size={21} aria-hidden="true"/><div><strong>模型与适用价格</strong><p>已发布能力、协议及价格版本</p></div><ArrowUpRight size={18} aria-hidden="true"/></Link><Link to="/app/keys"><KeyRound size={21} aria-hidden="true"/><div><strong>API Key</strong><p>创建、一次性交付、停用与轮换</p></div><ArrowUpRight size={18} aria-hidden="true"/></Link><Link to="/app/billing/top-up"><Wallet size={21} aria-hidden="true"/><div><strong>充值与订单</strong><p>服务端报价，收款与入额分开核验</p></div><ArrowUpRight size={18} aria-hidden="true"/></Link></div></Card><Card title="资源供给" description="与消费身份独立的授权与贡献"><div className="ag-card-body"><div className="supply-empty-icon"><ShieldCheck size={34} aria-hidden="true"/></div><h3>先核验，再分享。</h3><p className="section-gap">许可、原账号隐私与付费隔离缺一不可。演示只使用合成资源，不代表真实准入已开放。</p><Link className="link-arrow section-gap" to="/app/supply">查看供给中心 <ArrowRight size={15} aria-hidden="true"/></Link></div></Card></div><Card title="开始使用" description="让每一步都有可查证的结果"><div className="onboarding-steps">{[['模型目录', '核对协议与适用价格', '/app/models'], ['获取 Key', '创建后只交付一次', '/app/keys'], ['充值额度', '报价确认后跟踪原订单', '/app/billing/top-up'], ['用量核对', '来源报告与已核验费用分开', '/app/usage']].map(([a, b, c], i) => <Link to={c!} key={a}><span className="step-number">{i + 1}</span><strong>{a}</strong><p>{b}</p><ArrowRight size={16} aria-hidden="true"/></Link>)}</div></Card></div></>; }
export function BalanceCards() { const q = useApi('/consumer/balance', 'consumer'); const catalog = useCatalog(); const unit = text(object(catalog.data?.options).currency_label, '币种配置'); return <QueryView query={q}>{d => { const b = object(d.execution_balance), p = object(d.platform_funds); return <><div className="grid-3"><Card><div className="metric"><div className="metric-label"><Wallet size={16} aria-hidden="true"/>消费执行余额</div><Amount value={b.amount} unit={unit}/><DataTime value={b.observed_at}/><div className="metric-foot">{b.stale === true ? <State value="stale"/> : <Badge tone="info">来源观测 · 非逐笔账务</Badge>}</div></div></Card><Card><div className="metric"><div className="metric-label">平台预付责任</div><Amount value={p.paid_prepaid_liability} unit={unit}/><DataTime value={p.as_of}/><div className="metric-foot"><State value={p.reconciliation_status}/> 不与收益合并</div></div></Card><Card><div className="metric"><div className="metric-label">账务核验门禁</div><h3>{d.financial_posting_enabled === true ? '按获准证据执行' : '自动财务入账关闭'}</h3><p className="metric-foot">来源金额不等于逐笔可信扣款凭证。余额未知不显示为 0。</p><Link className="link-arrow section-gap" to="/app/usage">查看用量证据 <ArrowRight size={15} aria-hidden="true"/></Link></div></Card></div>{b.stale === true && <Notice tone="warning">余额快照已过时。请重新查询，未核实金额不能当作可用额度。</Notice>}</>; }}</QueryView>; }
export function Consume() { return <><PageHeading eyebrow="CONSUMER / BALANCE" title="消费中心" description="消费余额只供模型调用，不是供给收益或可提现资金。" action={<Link to="/app/billing/top-up" className="ag-button ag-button--primary">充值额度 <ArrowUpRight size={16} aria-hidden="true"/></Link>}/><div className="stack"><BalanceCards /><UsageSummary /><Card title="接入资源"><div className="ag-card-body row"><Link className="ag-button ag-button--secondary" to="/app/models">浏览模型</Link><Link className="ag-button ag-button--secondary" to="/app/keys">管理 Key</Link><a className="link-arrow" href={siteOrigin + '/developers'}>开发者指南 <ArrowUpRight size={15} aria-hidden="true"/></a></div></Card></div></>; }
export function Onboarding() { const q = useApi('/me/provisioning'); return <><PageHeading title="账户开通状态" description="开通结果从服务端查询。未就绪时不能创建 Key 或充值。"/><Card><QueryView query={q}>{d => <div className="ag-card-body stack"><State value={d.status}/><DetailRows rows={[["消费主体", <Ref value={d.consumer_id}/>], ["阻断原因", strings(d.blocking_reasons).join(' / ') || '无已发布原因']]}/><DataTime value={d.observed_at}/>{typeof d.operation_id === 'string' && <OperationPanel id={d.operation_id}/>}<Link className="link-arrow" to="/app/support">需要帮助？创建工单 →</Link></div>}</QueryView></Card></>; }
export function Models() { const q = useApi('/consumer/catalog', 'consumer'); const { modelId } = useParams(); const [search, setSearch] = useState(''); return <><PageHeading eyebrow="CONSUMER / CATALOG" title={modelId ? '模型详情' : '模型与价格'} description="仅呈现服务端批准的适用能力；演示模型不产生真实推理。没有价格时显示未发布。"/><Card title="本人适用目录" action={<Button variant="ghost" onClick={() => void q.refetch()} busy={q.isFetching}>刷新目录</Button>}><div className="inline-filter"><label htmlFor="model-search">查找模型</label><input id="model-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="按显示名称筛选当前目录"/></div><QueryView query={q}>{d => { const models = items(d).filter(m => (!modelId || m.model_id === modelId) && text(m.display_name).toLowerCase().includes(search.toLowerCase())); return <><div className="model-grid">{models.map(m => <article className="model-card" key={idOf(m) || text(m.model_id)}><div className="model-card-top"><Layers3 size={23} aria-hidden="true"/><State value={m.capability_status}/></div><h2>{text(m.display_name)}</h2><p className="mono">{strings(m.protocols).join(' · ') || '协议未发布'}</p><div className="model-prices">{list(m.prices).length ? list(m.prices).map((p, i) => <div key={i}><span>{text(p.unit)}</span><Amount small value={p.price}/></div>) : <span className="muted">公开价格未发布</span>}</div>{strings(m.limitations).map(r => <Badge key={r}>{r}</Badge>)}<DataTime value={m.effective_at} label="生效"/><small className="muted">价格版本 <Ref value={m.pricing_version_id}/></small><div className="section-gap"><Link className="link-arrow" to={'/app/models/' + text(m.model_id)}>查看详情 <ArrowRight size={14} aria-hidden="true"/></Link></div></article>)}</div>{!models.length && <Empty title={search ? '当前目录没有匹配项' : '尚无可展示模型'} description="未发布能力不会自动加入目录。"/>}<div className="sticky-note"><DataTime value={d.observed_at}/>只读目录不会调用模型，不消耗额度。</div></>; }}</QueryView></Card></>; }
const keySchema = z.object({ name: z.string().trim().min(1, '请输入 Key 名称').max(80, '名称不能超过 80 字') });
export type KeyPolicyDraft = { expiresAt: string; ipAllowlist: string };
export type KeyPolicyFeatures = { expiry: boolean; ipAllowlist: boolean };
const emptyKeyPolicyDraft: KeyPolicyDraft = { expiresAt: '', ipAllowlist: '' };
const keyTimestamp = z.iso.datetime({ offset: true }).refine(value => /^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]{1,3})?(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(value));
const keyAddress = z.union([z.ipv4(), z.ipv6(), z.cidrv4()]);
function keyAddresses(value: string): string[] { return value.trim() ? value.trim().split(/[\n,]/).map(address => address.trim()) : []; }
const keyPolicyDraftSchema = z.object({
    expiresAt: z.string().trim().refine(value => value === '' || keyTimestamp.safeParse(value).success, '请输入含秒与 Z 或明确时区偏移的有效 ISO 时间（最多毫秒）'),
    ipAllowlist: z.string().refine(value => { const addresses = keyAddresses(value); return addresses.length <= 32 && new Set(addresses).size === addresses.length && addresses.every(address => address.length <= 80 && keyAddress.safeParse(address).success); }, '每行或逗号分隔一个 IPv4、IPv6 地址或 IPv4 CIDR；最多 32 项，不可重复')
});
const existingKeyPolicySchema = z.object({ access_profile_id: z.uuid(), expires_at: keyTimestamp.nullable(), budget: z.null(), ip_allowlist: z.array(z.string().max(80)).max(32) }).strict();
const keyReasonSchema = z.string().max(1000, '说明不能超过 1000 字').refine(value => !/[\u0000-\u001f\u007f]/.test(value), '说明不可包含换行或控制字符');
/** Policy fields are independent backend facts, never inferred from mode, role or a global manifest. */
export function keyPolicyFeatures(context: unknown): KeyPolicyFeatures {
    const fields = object(object(context).options).native_key_fields;
    if (!Array.isArray(fields) || fields.length > 2 || new Set(fields).size !== fields.length || !fields.every(field => field === 'expiry' || field === 'ip_allowlist')) return { expiry: false, ipAllowlist: false };
    return { expiry: fields.includes('expiry'), ipAllowlist: fields.includes('ip_allowlist') };
}
export function keyPolicyDraft(value: unknown): KeyPolicyDraft {
    const policy = object(value);
    return { expiresAt: text(policy.expires_at, ''), ipAllowlist: strings(policy.ip_allowlist).join('\n') };
}
function requestedKeyPolicy(context: unknown, accessProfileId: unknown, draft: KeyPolicyDraft, previous?: JsonRecord) {
    const features = keyPolicyFeatures(context), values = keyPolicyDraftSchema.parse(draft), profile = z.uuid().parse(accessProfileId);
    const prior = previous ? existingKeyPolicySchema.parse(previous) : null;
    const addresses = keyAddresses(values.ipAllowlist);
    if (!features.expiry && values.expiresAt !== (prior?.expires_at ?? '')) throw new Error('服务端未发布可修改的到期限制；未静默删除草稿');
    if (!features.ipAllowlist && JSON.stringify(addresses) !== JSON.stringify(prior?.ip_allowlist ?? [])) throw new Error('服务端未发布可修改的 IP 限制；未静默删除草稿');
    return { access_profile_id: profile, expires_at: features.expiry ? values.expiresAt || null : prior?.expires_at ?? null, budget: null, ip_allowlist: features.ipAllowlist ? addresses : [...(prior?.ip_allowlist ?? [])] };
}
export function keyCreateRequest(context: unknown, ready: boolean, accessProfileId: unknown, values: KeyPolicyDraft & { name: string }) {
    if (!actionCapability(context, 'createKey').enabled || !ready || !z.uuid().safeParse(accessProfileId).success) throw new ApiError(503, 'CAPABILITY_UNAVAILABLE', '', 'none');
    return { path: '/consumer/keys', body: { name: keySchema.parse(values).name, policy: requestedKeyPolicy(context, accessProfileId, values) } };
}
function editableKeyPolicy(key: JsonRecord): JsonRecord | null {
    const stored = existingKeyPolicySchema.safeParse(key.policy);
    if (!stored.success || Object.hasOwn(key, 'expires_at') && (key.expiry_observation_status === 'unknown' || key.expires_at == null && !(key.expires_at === null && key.expiry_observation_status === 'observed')) || Object.hasOwn(key, 'ip_allowlist') && key.ip_allowlist == null) return null;
    const current = { ...stored.data, ...(Object.hasOwn(key, 'expires_at') ? { expires_at: key.expires_at } : {}), ...(Object.hasOwn(key, 'ip_allowlist') ? { ip_allowlist: key.ip_allowlist } : {}) };
    const parsed = existingKeyPolicySchema.safeParse(current);
    return parsed.success ? parsed.data : null;
}
export function keyPolicyEditDraft(key: JsonRecord): KeyPolicyDraft { return keyPolicyDraft(editableKeyPolicy(key)); }
export function canEditKeyPolicy(context: unknown, key: JsonRecord): boolean {
    const fields = keyPolicyFeatures(context);
    return actionCapability(context, 'updateKey').enabled && (fields.expiry || fields.ipAllowlist) && ['active', 'disabled'].includes(text(key.state)) && z.uuid().safeParse(key.key_ref_id).success && typeof key.revision === 'string' && /^[1-9][0-9]*$/.test(key.revision) && editableKeyPolicy(key) !== null;
}
export function keyPolicyUpdateRequest(context: unknown, key: JsonRecord, draft: KeyPolicyDraft) {
    if (!canEditKeyPolicy(context, key)) throw new ApiError(503, 'CAPABILITY_UNAVAILABLE', '', 'none');
    const policy = editableKeyPolicy(key)!;
    return { path: '/consumer/keys/' + encodeURIComponent(idOf(key)), body: { policy: requestedKeyPolicy(context, policy.access_profile_id, draft, policy) }, options: { revision: text(key.revision), method: 'PATCH' as const } };
}
export function keyRevokeBody(comment: string) {
    const value = keyReasonSchema.parse(comment);
    return { reason_code: 'user_requested', ...(value.trim() ? { comment: value } : {}) };
}
export function KeyPolicyInputs({ draft, onChange, features, prefix, disabled = false }: { draft: KeyPolicyDraft; onChange: (draft: KeyPolicyDraft) => void; features: KeyPolicyFeatures; prefix: string; disabled?: boolean }) {
    const parsed = keyPolicyDraftSchema.safeParse(draft), errors = parsed.success ? {} : parsed.error.flatten().fieldErrors;
    return <div className="stack">
        {features.expiry && <Field id={prefix + '-expiry'} label="到期时间（ISO / 明确时区）" hint="留空请求不设置到期限制。必须含秒及 Z 或明确偏移；有效期限与标准化由服务端重新核验。" error={errors.expiresAt?.[0]}><input id={prefix + '-expiry'} value={draft.expiresAt} onChange={e => onChange({ ...draft, expiresAt: e.target.value })} placeholder="2030-12-31T23:59:59Z" autoComplete="off" disabled={disabled} aria-invalid={!!errors.expiresAt} aria-describedby={prefix + '-expiry-' + (errors.expiresAt ? 'error' : 'hint')}/></Field>}
        {features.ipAllowlist && <Field id={prefix + '-ips'} label="IP 白名单" hint="每行或逗号分隔一个 IPv4、IPv6 地址或 IPv4 CIDR，最多 32 项；留空请求不限制 IP。服务端验证并标准化，不接受主机名或 URL。" error={errors.ipAllowlist?.[0]}><textarea id={prefix + '-ips'} value={draft.ipAllowlist} onChange={e => onChange({ ...draft, ipAllowlist: e.target.value })} rows={4} autoComplete="off" disabled={disabled} aria-invalid={!!errors.ipAllowlist} aria-describedby={prefix + '-ips-' + (errors.ipAllowlist ? 'error' : 'hint')}/></Field>}
        {!features.expiry && <p className="muted">服务端未发布可修改的到期限制。</p>}{!features.ipAllowlist && <p className="muted">服务端未发布可修改的 IP 限制。</p>}
        <Notice>当前不支持 Key 硬预算或零透支保证。访问范围由服务端批准；到期与 IP 变更需等待执行回读确认。</Notice>
    </div>;
}
function KeyPolicyEditor({ value, context, command, close, reload }: { value: JsonRecord; context: unknown; command: ReturnType<typeof useCommand>; close: () => void; reload: () => unknown }) {
    const [draft, setDraft] = useState(() => keyPolicyEditDraft(value)), [error, setError] = useState('');
    const allowed = canEditKeyPolicy(context, value);
    return <Dialog open onOpenChange={open => { if (!open) close(); }} title="修改 Key 限制" description="当前返回策略与变更草稿分开。提交使用原版本并经过服务端二次验证；只有执行回读确认后才视为生效。"><div className="stack"><KeyFacts value={value}/><form onSubmit={async e => { e.preventDefault(); if (command.busy || command.uncertain) return; setError(''); try { const request = keyPolicyUpdateRequest(context, value, draft); const result = await command.run(request.path, request.body, request.options); if (result) { close(); void reload(); } } catch (cause) { setError(cause instanceof z.ZodError ? '限制格式不符合要求，请检查草稿。' : cause instanceof Error ? cause.message : '无法提交此策略'); } }}><KeyPolicyInputs draft={draft} onChange={setDraft} features={keyPolicyFeatures(context)} prefix="edit-key-policy" disabled={command.busy || command.uncertain}/>{!allowed && <Notice tone="warning">当前动作或字段能力未开放，或原策略不完整；未自动补齐未知限制。</Notice>}{error && <Notice tone="danger">{error}</Notice>}<CommandError error={command.error}/><div className="form-actions"><Button type="button" variant="secondary" onClick={close}>返回</Button><Button type="submit" busy={command.busy} disabled={!allowed || command.uncertain || !keyPolicyDraftSchema.safeParse(draft).success}>提交限制变更</Button></div></form></div></Dialog>;
}
export function Keys() {
    const [params] = useSearchParams();
    const q = useApi('/consumer/keys?' + new URLSearchParams({ limit: '50', ...(params.get('cursor') ? { cursor: params.get('cursor')! } : {}) }), 'consumer');
    const provision = useApi('/me/provisioning'), catalog = useCatalog(), s = useSession();
    const { keyId } = useParams();
    const detail = useApi('/consumer/keys/' + encodeURIComponent(keyId ?? ''), 'consumer', { enabled: !!keyId });
    const [open, setOpen] = useState(false), [selected, setSelected] = useState<JsonRecord | null>(null), [policyKey, setPolicyKey] = useState<JsonRecord | null>(null);
    const [action, setAction] = useState<'revoke' | 'rotate' | 'disable' | null>(null), [reason, setReason] = useState(''), [search, setSearch] = useState('');
    const [secretKey, setSecretKey] = useState<KeyDeliverySelection | null>(null);
    const [createPolicy, setCreatePolicy] = useState<KeyPolicyDraft>(emptyKeyPolicyDraft), [policyError, setPolicyError] = useState('');
    const command = useCommand();
    const form = useForm<z.infer<typeof keySchema>>({ resolver: zodResolver(keySchema), defaultValues: { name: '' } });
    const opts = object(catalog.data?.options), ready = object(provision.data).status === 'ready';
    const canCreate = s.can('createKey') && ready && z.uuid().safeParse(opts.access_profile_id).success;
    const reload = () => { void q.refetch(); if (keyId) void detail.refetch(); };
    async function create(values: z.infer<typeof keySchema>) {
        if (command.busy || command.uncertain) return;
        setPolicyError('');
        try { const request = keyCreateRequest(s.context, ready, opts.access_profile_id, { ...values, ...createPolicy }); const result = await command.run(request.path, request.body); if (result) { setOpen(false); form.reset(); setCreatePolicy(emptyKeyPolicyDraft); reload(); } }
        catch (cause) { setPolicyError(cause instanceof z.ZodError ? '限制格式不符合要求，请检查草稿。' : cause instanceof Error ? cause.message : '无法提交此策略'); }
    }
    const columns: Column<JsonRecord>[] = [
        { key: 'name', label: 'Key 名称 / 引用', render: k => <Link to={'/app/keys/' + idOf(k)}><strong>{text(k.name)}</strong><div><Ref value={idOf(k)}/></div></Link> },
        { key: 'prefix', label: '脱敏标识', render: k => <code>{text(k.masked_prefix, '生成后显示')}</code> },
        { key: 'state', label: '生命周期', render: k => <State value={k.state}/> },
        { key: 'created', label: '创建时间', render: k => <DataTime value={k.created_at} label=""/> },
        { key: 'actions', label: '操作', render: k => <div className="row">
            {k.secret_delivery_available === true && <Button disabled={!s.can('deliverKeySecret') || !keyDeliverySelection(k)} title={s.reason('deliverKeySecret')} variant="secondary" onClick={() => setSecretKey(keyDeliverySelection(k))}>领取一次性 Key</Button>}
            <Button variant="ghost" title={s.reason('updateKey')} disabled={!canEditKeyPolicy(s.context, k) || command.uncertain} onClick={() => setPolicyKey(k)}>修改限制</Button>
            <Button variant="ghost" title={s.reason('rotateKey')} disabled={!s.can('rotateKey') || !['active', 'disabled'].includes(text(k.state))} onClick={() => { setSelected(k); setAction('rotate'); setReason(''); }}>轮换</Button>
            <Button variant="ghost" title={s.reason('updateKey')} disabled={!s.can('updateKey') || k.state !== 'active'} onClick={() => { setSelected(k); setAction('disable'); setReason(''); }}>可恢复停用</Button>
            <Button variant="ghost" title={s.reason('revokeKey')} disabled={!s.can('revokeKey') || isFinalKeyState(k.state)} onClick={() => { setSelected(k); setAction('revoke'); setReason(''); }}>终局撤销</Button>
        </div> }
    ];
    const keyRows = keyId ? (detail.data ? [object(detail.data)] : []) : items(q.data).filter(k => text(k.name).toLowerCase().includes(search.toLowerCase()));
    const reasonError = keyReasonSchema.safeParse(reason).success ? undefined : '说明不能超过 1000 字，且不可包含换行或控制字符。';
    return <><PageHeading eyebrow="CONSUMER / API KEYS" title="API Key" description="明文只交付一次。列表、操作进度和历史均不保存完整 Key；不要把 Key 写进浏览器代码。" action={<Button title={s.reason('createKey')} onClick={() => setOpen(true)} disabled={!canCreate}><Plus size={16} aria-hidden="true"/>创建 Key</Button>}/><div className="stack">
        {!s.can('createKey') && <Notice tone="warning" title="创建能力未开放">{s.reason('createKey')}</Notice>}{!ready && provision.isSuccess && <Notice tone="warning">消费主体尚未就绪，请先查看<Link to="/app/onboarding">开通状态</Link>。</Notice>}
        <CommandError error={command.error}/><CommandResult result={command.result} onSettled={reload}/>
        <Card title="访问凭证" description="仅提供服务端明确发布的到期/IP 限制；未知限制不自动补齐，不提供硬预算或零透支开关"><div className="inline-filter"><label htmlFor="key-search">筛选 Key</label><input id="key-search" value={search} onChange={e => setSearch(e.target.value)} placeholder="按当前页名称查找"/><Button variant="ghost" onClick={reload} busy={q.isFetching || detail.isFetching}>刷新列表</Button></div><QueryView query={keyId ? detail : q}>{d => <><DataTable caption="本人 API Key · 当前页 · 不含历史明文" columns={columns} rows={keyRows} rowKey={idOf} empty={<Empty title={search ? '没有匹配的 Key' : '还没有 Key'} description="创建一个具备服务端批准范围的访问凭证。"/>}/>{!keyId && <Pagination response={d} fetching={q.isFetching}/>} {keyId && <div className="ag-card-body"><KeyFacts value={d}/></div>}</>}</QueryView></Card>
    </div><Dialog open={open} onOpenChange={setOpen} title="创建 API Key" description="仅使用服务端批准的访问配置。受理不代表生效；原操作确认后再领取一次性明文。"><form onSubmit={form.handleSubmit(create)}><Field id="key-name" label="Key 名称" error={form.formState.errors.name?.message} hint="用于识别应用，不要输入秘密或客户信息。"><input id="key-name" {...form.register('name')} aria-invalid={!!form.formState.errors.name} aria-describedby={form.formState.errors.name ? 'key-name-error' : 'key-name-hint'} autoComplete="off" disabled={command.busy || command.uncertain}/></Field><KeyPolicyInputs draft={createPolicy} onChange={setCreatePolicy} features={keyPolicyFeatures(s.context)} prefix="create-key-policy" disabled={command.busy || command.uncertain}/>{policyError && <Notice tone="danger">{policyError}</Notice>}<div className="form-actions"><Button variant="secondary" type="button" onClick={() => setOpen(false)}>取消</Button><Button type="submit" busy={command.busy} disabled={!canCreate || command.uncertain || !keyPolicyDraftSchema.safeParse(createPolicy).success}>{s.demo ? '确认创建合成 Key' : '确认创建获准 Key'}</Button></div><CommandError error={command.error}/></form></Dialog>
    <Dialog open={!!action} onOpenChange={value => { if (!value) setAction(null); }} title={action === 'rotate' ? '确认轮换 Key' : action === 'disable' ? '确认可恢复停用 Key' : '确认终局撤销 Key'} description="提交后会返回原操作。只有执行层确认后才标记生效；关闭弹窗不等于取消操作。"><div className="stack"><DetailRows rows={[["Key", text(selected?.name)], ["引用", <Ref value={selected && idOf(selected)}/>], ["当前状态", <State value={selected?.state}/>]]}/>{action === 'revoke' ? <Field id="key-reason" label="终局撤销说明（可选）" hint="仅提交非敏感说明，勿输入 Key、Cookie 或密码；以服务端原意图回执为准。" error={reasonError}><input id="key-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} aria-invalid={!!reasonError} aria-describedby={reasonError ? 'key-reason-error' : 'key-reason-hint'}/></Field> : <Notice tone="warning">{action === 'disable' ? '可恢复停用仅阻止新调用，不删除历史；服务端回读确认后生效。' : '新 Key 交付与旧 Key 失效遵守后端顺序；没有默认无限重叠窗口。'}</Notice>}<CommandError error={command.error}/><div className="form-actions"><Button variant="secondary" onClick={() => setAction(null)}>返回</Button><Button variant={action === 'revoke' ? 'danger' : 'primary'} busy={command.busy} disabled={!s.can(action === 'rotate' ? 'rotateKey' : action === 'disable' ? 'updateKey' : 'revokeKey') || command.uncertain || (action === 'revoke' && !!reasonError)} onClick={async () => { if (!selected || !action || !s.can(action === 'rotate' ? 'rotateKey' : action === 'disable' ? 'updateKey' : 'revokeKey')) return; const result = await command.run('/consumer/keys/' + encodeURIComponent(idOf(selected)) + (action === 'disable' ? '' : '/' + action), action === 'rotate' ? { overlap_policy: 'revoke_old_after_new' } : action === 'disable' ? { enabled: false } : keyRevokeBody(reason), { revision: text(selected.revision), method: action === 'disable' ? 'PATCH' : 'POST' }); if (result) { setAction(null); reload(); } }}>确认{action === 'rotate' ? '轮换' : action === 'disable' ? '可恢复停用' : '终局撤销'}</Button></div></div></Dialog>
    {policyKey && <KeyPolicyEditor key={idOf(policyKey)} value={policyKey} context={s.context} command={command} close={() => setPolicyKey(null)} reload={reload}/>}{secretKey && <SecretDelivery key={secretKey.id + ':' + secretKey.revision} value={secretKey} close={() => { setSecretKey(null); reload(); }}/>}</>;
}
export type KeyDeliverySelection = { id: string; revision: string };
/** Preserve the selected row's wire revision verbatim, including values beyond Number precision. */
export function keyDeliverySelection(value: JsonRecord): KeyDeliverySelection | null {
    return z.uuid().safeParse(value.key_ref_id).success && typeof value.revision === 'string' && /^(0|[1-9][0-9]*)$/.test(value.revision)
        ? { id: value.key_ref_id as string, revision: value.revision } : null;
}
export function keyDeliveryRequest(value: KeyDeliverySelection) {
    if (!keyDeliverySelection({ key_ref_id: value.id, revision: value.revision })) throw new ApiError(0, 'VERSION_CONFLICT', '', 'none');
    return { path: '/consumer/keys/' + encodeURIComponent(value.id) + '/secret-delivery', body: { reason_code: 'initial_delivery' }, options: { revision: value.revision, method: 'POST' as const } };
}
export type KeyDeliveryResult = { kind: 'secret'; secret: string } | { kind: 'pending'; operation: JsonRecord };
/** One attempt per mounted modal; never retain a reply or reset the fence, even after a lost response. */
export async function claimKeyDeliveryOnce(value: KeyDeliverySelection, claimed: { current: boolean }, lifecycle: { active: () => boolean; verifying: (value: boolean) => void }): Promise<KeyDeliveryResult | null> {
    if (claimed.current) return null;
    claimed.current = true;
    const request = keyDeliveryRequest(value);
    try {
        lifecycle.verifying(true);
        const stepUp = await stepUpForIntent('deliverKeySecret', value.id, request.body);
        lifecycle.verifying(false);
        if (!lifecycle.active()) return null;
        const data = await write(request.path, request.body, { ...request.options, key: crypto.randomUUID(), stepUp });
        if (!lifecycle.active()) return null;
        if (Object.hasOwn(data, 'operation')) {
            const operation = object(data.operation);
            if (!z.uuid().safeParse(operation.operation_id).success || Object.hasOwn(data, 'secret')) throw new ApiError(202, 'BAD_RESPONSE', '');
            return { kind: 'pending', operation };
        }
        if (data.key_ref_id !== value.id || typeof data.secret !== 'string' || data.secret.length < 16 || data.secret.length > 1024 || !keyTimestamp.safeParse(data.delivered_at).success) throw new ApiError(200, 'BAD_RESPONSE', '');
        return { kind: 'secret', secret: data.secret };
    } finally { lifecycle.verifying(false); }
}
export function KeyDeliveryContent({ secret, operation, busy, claimed, error, claim, close }: {
    secret: string; operation: JsonRecord | null; busy: boolean; claimed: boolean; error: ApiError | null; claim: () => void; close: () => void;
}) {
    return <div className="stack"><Notice tone="warning">请在私密环境领取。不要截图、分享或发送给支持人员。</Notice>{secret ? <><pre className="secret-value" tabIndex={0} aria-label="本次创建的 Key">{secret}</pre><div><CopyButton text={secret} label="主动复制 Key"/></div><Button onClick={close}>已妥善保存，关闭</Button></> : <>
        <CommandError error={error}/>
        {operation && <><Notice tone="warning" title="明文交付结果待核实">本次回执不含明文。仅查询下方原操作，不会再次提交领取；操作状态不是你已收到 Key 的凭证。</Notice><OperationPanel id={text(operation.operation_id, '')}/></>}
        <Button busy={busy} disabled={claimed || !!operation || !!error} onClick={claim}>领取本次明文</Button>
        {error && <p className="muted">回执可能已丢失，不再自动领取；请查原 Key 后执行受控撤销或轮换。</p>}
    </>}</div>;
}
function SecretDelivery({ value, close }: { value: KeyDeliverySelection; close: () => void }) {
    const [secret, setSecret] = useState(''), [operation, setOperation] = useState<JsonRecord | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<ApiError | null>(null);
    const claimed = useRef(false), verifying = useRef(false), alive = useRef(true), secretTimer = useRef<ReturnType<typeof setTimeout> | null>(null), closeRef = useRef(close);
    const location = useLocation(), openedLocation = useRef(location.key);
    closeRef.current = close;
    function dismiss() {
        alive.current = false;
        if (secretTimer.current) { clearTimeout(secretTimer.current); secretTimer.current = null; }
        setSecret(''); setOperation(null); closeRef.current();
    }
    useEffect(() => {
        alive.current = true;
        const clear = (event: Event) => {
            setSecret('');
            // The intent-bound verification rotates the session through the existing context update.
            if (event instanceof CustomEvent && event.detail?.reason === 'step_up' && verifying.current) return;
            dismiss();
        };
        window.addEventListener('pagehide', clear); window.addEventListener('anygrok-session-expired', clear); window.addEventListener(sessionEvent, clear);
        return () => {
            alive.current = false;
            if (secretTimer.current) clearTimeout(secretTimer.current);
            window.removeEventListener('pagehide', clear); window.removeEventListener('anygrok-session-expired', clear); window.removeEventListener(sessionEvent, clear);
        };
    }, []);
    useEffect(() => { if (location.key !== openedLocation.current) dismiss(); }, [location.key]);
    async function claim() {
        if (claimed.current || !alive.current) return;
        setBusy(true);
        try {
            const result = await claimKeyDeliveryOnce(value, claimed, { active: () => alive.current, verifying: active => { verifying.current = active; } });
            if (!alive.current || !result) return;
            if (result.kind === 'pending') setOperation(result.operation);
            else { setSecret(result.secret); secretTimer.current = setTimeout(dismiss, 60000); }
        } catch (cause) { if (alive.current) setError(cause instanceof ApiError ? cause : new ApiError(0, 'NETWORK_UNKNOWN', '')); }
        finally { if (alive.current) setBusy(false); }
    }
    return <Dialog open onOpenChange={open => { if (!open) dismiss(); }} title="一次性 Key 交付" description="仅当前视图内存保留。关闭、离开、刷新或会话失效后不可重新查看；不会自动复制。"><KeyDeliveryContent secret={secret} operation={operation} busy={busy} claimed={claimed.current} error={error} claim={() => void claim()} close={dismiss}/></Dialog>;
}
export function UsageSummary({ query = '' }: { query?: string }) { const q = useApi('/consumer/usage-summary' + (query ? '?' + query : ''), 'consumer'); return <Card title="用量摘要 · 按币种/精度/计量分桶" description="不在前端相加不同币种，不把未知金额补成0；已知小计不代表完整总价。"><QueryView query={q}>{d=><><DataTable caption="同范围来源金额分桶 · 非完整逐笔扣款" rows={summaryRows(d)} rowKey={r=>[r.currency_config_id,r.monetary_scale_version_id,r.measurement_status].join('/')} columns={[{key:'status',label:'计量状态',render:r=><State value={r.measurement_status}/>},{key:'count',label:'记录数',render:r=>formatDecimal(text(r.count,''))},{key:'cost',label:'来源报告金额（仅此桶）',render:r=><Amount small value={r.source_cost}/>},{key:'posted',label:'已核验入账（仅此桶）',render:r=><Amount small value={r.proven_posted_amount}/>}]}/><Coverage value={d.coverage}/></>}</QueryView></Card>; }
export function KeyFacts({ value }: { value: JsonRecord }) {
    const policy = object(value.policy), expiry = Object.hasOwn(value, 'expires_at') ? value.expires_at : policy.expires_at;
    const ips = Object.hasOwn(value, 'ip_allowlist') ? value.ip_allowlist : policy.ip_allowlist;
    const knownIps = Array.isArray(ips) && ips.every(ip => typeof ip === 'string');
    const expiryKnown = !Object.hasOwn(value, 'expires_at') || value.expiry_observation_status !== 'unknown' && (typeof expiry === 'string' || expiry === null && value.expiry_observation_status === 'observed');
    return <DetailRows rows={[
        ["Key 引用", <Ref value={value.key_ref_id}/>], ["生命周期", <State value={value.state}/>], ["创建时间", <DataTime value={value.created_at} label=""/>],
        [Object.hasOwn(value, 'expires_at') ? "有效至（来源观测）" : "有效至（策略记录，非新观测）", !expiryKnown ? '未发布 / 待核实' : expiry === null ? '服务端返回无到期限制' : typeof expiry === 'string' ? <DataTime value={expiry} label=""/> : '未发布 / 待核实'],
        [Object.hasOwn(value, 'ip_allowlist') ? "IP 白名单（来源观测）" : "IP 白名单（策略记录，非新观测）", knownIps ? ips.length ? <ul>{ips.map(ip => <li key={ip}><code>{ip}</code></li>)}</ul> : '服务端返回空列表（不限制 IP）' : '未发布 / 待核实'],
        ["最近使用", <DataTime value={value.last_used_at} label=""/>], ["访问配置", <Ref value={policy.access_profile_id}/>],
        ["权限版本", <Ref value={value.effective_policy_version_id ?? policy.policy_version_id ?? value.policy_version_id}/>], ["原操作", <Ref value={value.operation_id}/>],
        ["预算", '未提供硬预算执行保证；不把未支持预算视为已生效']
    ]}/>;
}
export function Usage({ analytics = false }: { analytics?:boolean }) {
    const [params]=useSearchParams(); const query=queryString(params); const q=useApi('/consumer/usage?'+query,'consumer'); const {requestRef}=useParams(); const direct=useApi('/consumer/usage/'+encodeURIComponent(requestRef ?? ''),'consumer',{enabled:!!requestRef}); const [detail,setDetail]=useState<JsonRecord|null>(null);
    const columns:Column<JsonRecord>[]=[{key:'ref',label:'请求 / 观察引用',render:r=><button className="table-link" onClick={()=>setDetail(r)}><Ref value={r.request_ref ?? r.observation_id}/></button>},{key:'time',label:'发生时间',render:r=><DataTime value={r.occurred_at} label=""/>},{key:'model',label:'模型',render:r=><Ref value={r.model_id}/>},{key:'execution',label:'执行 / 计量',render:r=><div className="stack-small"><State value={r.execution_status ?? r.execution_state ?? r.state}/><State value={object(r.measurement).status}/></div>},{key:'tokens',label:'输入 / 输出 Tokens',render:r=><span className="mono">{formatDecimal(text(object(r.measurement).input_tokens,''))} / {formatDecimal(text(object(r.measurement).output_tokens,''))}</span>},{key:'cost',label:'来源报告金额',render:r=><Amount small value={r.source_cost}/>},{key:'posting',label:'财务核验',render:r=><Badge tone={r.financial_posted===true?'info':'warning'}>{r.financial_posted===true?'已按证据入账':'未入账 · 待核实'}</Badge>}];
    return <><PageHeading eyebrow="CONSUMER / OBSERVABILITY" title={analytics?'用量分析':'调用日志'} description="筛选直接发送服务端，分页使用冻结窗口与page.next_cursor。不暗中调用模型。"/><div className="stack">{analytics && q.isSuccess && <UsageSummary query={queryString(frozenQueryParams(params,object(q.data).coverage),false)+(metadataOf(q.data)?.snapshotId ? '&snapshot_id='+metadataOf(q.data)!.snapshotId : '')}/>}<Notice tone="warning">来源日志可能缺行或迟到。未知计量和费用不以0补齐；当前页不等于完整逐笔扣费凭证。</Notice>{requestRef && <Card title="原用量详情 · 独立归属核验"><QueryView query={direct}>{d=><div className="ag-card-body"><DetailRows rows={[["观察引用",<Ref value={d.observation_id}/>],["请求引用",<Ref value={d.request_ref}/>],["执行",<State value={d.execution_status ?? d.execution_state ?? d.state}/>],["计量",<State value={object(d.measurement).status}/>],["来源金额",<Amount value={d.source_cost}/>]]}/><Coverage value={d.coverage}/></div>}</QueryView></Card>}<Card title="本人用量凭证" description="UTC显式窗口 · 精确匹配 · 来源覆盖独立显示"><UsageFilters/><QueryView query={q}>{d=><><DataTable caption="本人用量 · 服务端已筛选当前快照页" rows={items(d)} columns={columns} rowKey={r=>text(r.observation_id)} empty={<Empty title="此服务端查询范围无已返回记录" description="空响应不代表来源无缺口，不会发起模型测试填充数据。"/>}/><Coverage value={d.coverage}/><Pagination response={d} fetching={q.isFetching}/><ExportPanel coverage={d.coverage} snapshotId={metadataOf(q.data)?.snapshotId ?? undefined}/></>}</QueryView></Card></div><Dialog open={!!detail} onOpenChange={v=>{if(!v)setDetail(null);}} title="本条用量观察凭证"><DetailRows rows={[["观察引用",<Ref value={detail?.observation_id}/>],["请求引用",<Ref value={detail?.request_ref}/>],["执行结果",<State value={detail?.execution_status ?? detail?.execution_state ?? detail?.state}/>],["计量状态",<State value={object(detail?.measurement).status}/>],["来源金额",<Amount small value={detail?.source_cost}/>],["核验原因",strings(detail?.reason_codes).join(' / ')||'未知'],["价格版本",<Ref value={detail?.pricing_version_id}/>]]}/><Link className="ag-button ag-button--secondary" to={'/app/support?reference='+encodeURIComponent(text(detail?.observation_id,''))+'&reference_type=usage'}>引用本条发起争议</Link></Dialog></>;
}