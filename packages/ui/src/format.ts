/** Formats decimal wire values without ever passing through binary floats. */
export function formatDecimal(value: string | null | undefined): string {
    if (value == null || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value))
        return '待核实';
    const [whole = '', fraction] = value.split('.');
    const sign = whole.startsWith('-') ? '−' : '';
    const grouped = whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return sign + grouped + (fraction === undefined ? '' : '.' + fraction);
}
export function formatDate(value: unknown, timeZone = 'Asia/Shanghai'): string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value))
        return '时间未知';
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return '时间未知';
    try {
        return new Intl.DateTimeFormat('zh-CN', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
    }
    catch {
        return '时间未知';
    }
}
export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';
const stateLabels: Record<string, [
    string,
    Tone
]> = {
    active: ['有效', 'success'], ready: ['已就绪', 'success'], approved: ['已批准', 'success'], approved_to_authorize: ['可开始授权', 'success'], operational: ['运行正常', 'success'], healthy: ['健康', 'success'], verified: ['已核验', 'success'], enabled: ['已生效', 'success'], succeeded: ['操作完成', 'success'], confirmed: ['已确认', 'success'], credited: ['额度已到账', 'success'], applied: ['已核实应用', 'success'], paid: ['已核实出款', 'success'], available: ['已释放可提', 'success'], consumed: ['已消费', 'neutral'],
    backend_pending: ['等待后端生效核验', 'warning'], validated: ['工件校验通过 · 未应用', 'info'], awaiting_customer: ['待客户补充', 'warning'], current: ['来源最近同步', 'info'], scheduled: ['已排期 · 未确认应用', 'warning'],
    queued: ['已排队', 'info'], running: ['处理中', 'info'], requested: ['已请求', 'info'], creating: ['创建中', 'info'], provisioning: ['账户开通中', 'info'], submitted: ['已提交', 'info'], verifying: ['核验中', 'info'], awaiting_authorization: ['等待授权', 'info'], auth_url_ready: ['授权入口就绪', 'info'], exchanging: ['授权交换中', 'info'], authorized_quarantined: ['已授权 · 隔离中', 'warning'], quarantined: ['隔离核验', 'warning'], pending_review: ['待审核', 'warning'], pending: ['待核实', 'warning'], evidence_pending: ['证据待核验', 'warning'], estimated: ['预估 · 非可提现', 'warning'], source_only: ['来源报告', 'warning'], provisional: ['暂定待证', 'warning'], reconciled: ['已对账范围', 'info'], held: ['保留核验', 'warning'], hold: ['风险保留', 'warning'], blocked: ['已受阻', 'warning'], review_required: ['待复核', 'warning'], reserved: ['已占款', 'info'], withdrawal_reserved: ['提现中占款', 'info'], processing: ['处理中', 'info'], credit_queued: ['额度到账排队', 'info'], credit_submitting: ['额度同步中', 'info'], awaiting_confirmation: ['待确认付款', 'warning'], created: ['已创建', 'info'], not_started: ['尚未开始', 'neutral'],
    result_unknown: ['结果未知 · 请查原操作', 'warning'], unknown: ['未知 / 待核实', 'warning'], credit_unknown: ['入额结果待核实', 'warning'], conflict_quarantined: ['冲突隔离', 'danger'], unverified: ['尚未核实', 'warning'], partial: ['部分覆盖', 'warning'], stale: ['数据已过时', 'warning'], pending_verification: ['待验证能力', 'warning'], unavailable: ['未开放', 'neutral'], disabled: ['已停用', 'neutral'], revoked: ['已撤销', 'neutral'], paused: ['已暂停', 'neutral'], pause_requested: ['已请求暂停', 'warning'], disable_requested: ['停用待确认', 'warning'], revoking: ['撤销处理中', 'warning'], cancel_requested: ['取消申请中 · 仍占款', 'warning'], restricted: ['受限制', 'warning'], rate_limited: ['上游限流', 'warning'], quota_exhausted: ['额度耗尽', 'warning'], reauth_required: ['需要重新授权', 'warning'], degraded: ['服务降级', 'warning'], maintenance: ['维护中', 'warning'], open: ['待处理', 'info'], investigating: ['调查中', 'info'], resolved: ['已结案', 'neutral'], issued: ['报价有效', 'info'], accepted: ['报价已接受', 'info'], linked: ['已关联原单', 'neutral'], draft: ['草稿', 'neutral'], collecting: ['收集中', 'info'], validating: ['核验中', 'info'], ready_for_review: ['待复核', 'warning'], closed: ['已关账', 'neutral'],
    failed: ['执行失败', 'danger'], rejected: ['已拒绝', 'danger'], denied: ['授权被拒绝', 'danger'], expired: ['已过期', 'neutral'], cancelled: ['已取消', 'neutral'], definitively_not_applied: ['已核实未执行', 'neutral'], definitively_failed: ['已核实未出款', 'danger'], definitively_unpaid_closed: ['已关闭 · 未收款', 'neutral'], exception: ['异常待处理', 'danger'], suspended: ['风控暂停', 'danger'], excluded: ['不计入贡献', 'neutral'], completed: ['执行完成', 'success'], known: ['字段已知', 'info'], complete: ['计量完整', 'info'], none: ['无已确认效果', 'neutral'], false: ['否', 'neutral'], true: ['是', 'info']
};
export function statePresentation(value: unknown): {
    label: string;
    tone: Tone;
    known: boolean;
} {
    const item = typeof value === 'string' ? stateLabels[value] : undefined;
    return item ? { label: item[0], tone: item[1], known: true } : { label: '未知状态 · 待核实', tone: 'warning', known: false };
}
export function shortRef(value: unknown): string { return typeof value === 'string' && value ? (value.length > 20 ? value.slice(0, 8) + '…' + value.slice(-6) : value) : '—'; }

