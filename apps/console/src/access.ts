export type Audience = 'app' | 'ops';
export function safeReturnTo(value: unknown, audience: Audience = 'app'): string { if (typeof value !== 'string' || !/^\/(?:app|ops)(?:\/[A-Za-z0-9_/-]*)?$/.test(value))
    return audience === 'ops' ? '/ops' : '/app'; if (audience === 'ops' && !value.startsWith('/ops'))
    return '/ops'; if (audience === 'app' && !value.startsWith('/app'))
    return '/app'; return value; }
export function queryKey(audience: Audience, userId: string, scope: string, path: string) { return ['api-v1', audience, userId, scope, path] as const; }
export function allowedAudience(expected: Audience, actual: unknown): boolean { return expected === actual; }
export function isReady(value: unknown): boolean { return value === 'ready'; }
export const routes = ['/login', '/auth/result', '/app', '/app/onboarding', '/app/consume', '/app/models', '/app/models/:modelId', '/app/keys', '/app/keys/:keyId', '/app/usage', '/app/usage/:requestRef', '/app/analytics', '/app/billing/top-up', '/app/billing/orders', '/app/billing/orders/:orderId', '/app/support', '/app/support/:ticketId', '/app/settings', '/app/settings/profile', '/app/settings/security', '/app/settings/notifications', '/app/supply', '/app/supply/apply', '/app/supply/connect', '/app/supply/accounts', '/app/supply/accounts/:resourceId', '/app/supply/accounts/:resourceId/sharing', '/app/supply/usage', '/app/earnings', '/app/settlements', '/app/settlements/:settlementId', '/app/payout-accounts', '/app/payouts', '/app/payouts/:payoutId', '/ops', '/ops/supply', '/ops/payouts', '/ops/refunds', '/ops/settlements', '/ops/reconciliation', '/ops/risk', '/ops/config', '/ops/audit', '/ops/support', '/ops/governance', '/ops/identity'] as const;

