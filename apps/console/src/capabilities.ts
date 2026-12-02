/** Browser capabilities are backend facts, never inferred from demo/native or a role name. */
export type ActionCapability = { enabled: boolean; reason: string; fields: Record<string, unknown> };
const record = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function actionCapability(context: unknown, operationId: string): ActionCapability {
    const action = record(record(record(context).capabilities).actions)[operationId];
    const value = record(action);
    const reasons = Array.isArray(value.blocking_reasons) ? value.blocking_reasons.filter((v): v is string => typeof v === 'string') : [];
    return { enabled: value.enabled === true, reason: typeof value.reason === 'string' ? value.reason : reasons.join(' / ') || (value.enabled === true ? '服务端已开放此动作；提交时仍会重新核验' : '服务端未发布可用动作，保持关闭'), fields: record(value.fields) };
}
export function readOperation(path: string): string {
    const route = path.split('?')[0] ?? '';
    const map: Record<string, string> = { '/ops/supply':'listSupplyReviewQueue', '/ops/payouts':'listOpsPayouts', '/ops/refunds':'listOpsRefunds', '/ops/reconciliation-cases':'listReconciliationCases', '/ops/risk/cases':'listRiskCases', '/ops/config/versions':'listConfigVersions', '/ops/audit':'listAudit', '/ops/support/tickets':'listOpsSupportTickets', '/ops/evidence':'listEvidence', '/ops/approvals':'listApprovals', '/ops/identity/bootstrap-requests':'listOpsBootstrapRequests', '/ops/identity/recovery-cases':'listOpsRecoveryCases' };
    if (map[route]) return map[route];
    if (/^\/ops\/settlements\/[^/]+$/.test(route)) return 'getOpsSettlement';
    if (/^\/ops\/operations\/[^/]+$/.test(route)) return 'getOpsOperation';
    if (/^\/ops\/support\/tickets\/[^/]+$/.test(route)) return 'getOpsSupportTicket';
    if (/^\/ops\/support\/tickets\/[^/]+\/messages$/.test(route)) return 'listOpsSupportMessages';
    if (/^\/ops\/config\/versions\/[^/]+$/.test(route)) return 'getConfigVersion';
    if (/^\/ops\/config\/versions\/[^/]+\/diff$/.test(route)) return 'getConfigDiff';
    if (/^\/ops\/evidence\/[^/]+$/.test(route)) return 'getEvidence';
    return '';
}
export function officialLoginUrl(value: unknown): string {
    if (typeof value !== 'string') throw new Error('BAD_AUTHORIZATION_URL');
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'x.com' || url.port || url.username || url.password || url.pathname !== '/i/oauth2/authorize' || url.hash) throw new Error('BAD_AUTHORIZATION_URL');
    return url.href;
}
export function sameOriginPolicyUrl(value: unknown): string | null {
    return typeof value === 'string' && /^\/legal\/[a-z][a-z0-9/-]*$/.test(value) ? value : null;
}
export function isFinalKeyState(state: unknown): boolean { return state === 'revoked' || state === 'expired'; }
