import { z } from 'zod';
import { nativeDecimal, nativeId, nativeInteger } from './safety.js';
import type { AccountObservation, Consumer, NativeKey, NativePage, UsageObservation } from './types.js';
const label = z.string().max(512);
export const envelopeSchema = z.object({ code: nativeInteger, data: z.unknown().optional() });
export const consumerSchema = z.object({ id: nativeId, email: z.string().email(), username: label, role: z.literal('user'), status: label, balance: nativeDecimal, allowed_groups: z.array(nativeId).nullable(), restrict_public_groups: z.boolean() })
    .transform((v): Consumer => ({ id: v.id, email: v.email, username: v.username, role: v.role, status: v.status, balance: v.balance, allowedGroups: v.allowed_groups ?? [], restrictPublicGroups: v.restrict_public_groups }));
export const keySchema = z.object({ id: nativeId, user_id: nativeId, name: label, group_id: nativeId.nullable(), status: label, key: z.string().max(8192), quota: nativeDecimal.optional(), quota_used: nativeDecimal.optional(), expires_at:z.string().datetime({offset:true}).nullable().optional(), last_used_at:z.string().datetime({offset:true}).nullable().optional(), created_at:z.string().datetime({offset:true}).optional(),ip_whitelist:z.array(z.string().max(80)).optional() })
    .transform((v): NativeKey => ({ id: v.id, userId: v.user_id, name: v.name, groupId: v.group_id, status: v.status, prefix: v.key.length >= 8 ? v.key.slice(0, 7) + '…' : '[redacted]', ...(v.quota !== undefined ? { quota: v.quota } : {}), ...(v.quota_used !== undefined ? { quotaUsed: v.quota_used } : {}),...(v.expires_at!==undefined?{expiresAt:v.expires_at}:{}),...(v.last_used_at!==undefined?{lastUsedAt:v.last_used_at}:{}),...(v.created_at!==undefined?{createdAt:v.created_at}:{}),...(v.ip_whitelist!==undefined?{ipAllowlist:v.ip_whitelist}:{}) }));
// Key plaintext stays separate from all list/update projections.
export const createdKeySchema = z.object({ id: nativeId, user_id: nativeId, name: label, group_id: nativeId, status: label, key: z.string().min(16).max(8192) });
export const authSchema = z.object({ access_token: z.string().min(1).max(32768), refresh_token: z.string().max(32768).optional(), expires_in: nativeInteger.optional(), token_type: z.literal('Bearer').optional(), user: z.object({ id: nativeId, role: z.literal('user') }) });
export const grokAuthSchema = z.object({ auth_url: z.string().url().max(16384), session_id: z.string().min(1).max(1024), state: z.string().min(1).max(4096) });
export const grokTokenSchema = z.object({ access_token: z.string().min(1).max(32768), expires_at: nativeInteger, expires_in: nativeInteger.optional(), refresh_token: z.string().max(32768).optional(), id_token: z.string().max(32768).optional(), token_type: label.optional(), client_id: label.optional(), scope: z.string().max(4096).optional(), email: label.optional(), sub: label.optional(), team_id: label.optional(), subscription_tier: label.optional(), entitlement_status: label.optional() });
export const capabilitiesSchema = z.object({ password_auth_enabled: z.boolean() });
export const accountSchema = z.object({ id: nativeId, name: label, platform: label, type: label, status: label, schedulable: z.boolean(), group_ids: z.array(nativeId).optional(), groups: z.array(z.object({ id: nativeId })).optional(), concurrency: nativeInteger.optional() })
    .refine(v => v.group_ids !== undefined || v.groups !== undefined)
    .transform((v): AccountObservation => ({ id: v.id, name: v.name, platform: v.platform, type: v.type, status: v.status, schedulable: v.schedulable, groupIds: v.group_ids ?? v.groups!.map(g => g.id), ...(v.concurrency!==undefined&&BigInt(v.concurrency)<=1000n?{concurrencyLimit:Number(v.concurrency)}:{}) }));
export const usageSchema = z.object({ id: nativeId, user_id: nativeId, api_key_id: nativeId, account_id: nativeId.nullable(), request_id: z.string().max(4096), model: label, input_tokens: nativeInteger, output_tokens: nativeInteger, total_cost: nativeDecimal, actual_cost: nativeDecimal, created_at: z.string().datetime({ offset: true }), billing_type: nativeInteger })
    .transform((v): UsageObservation => ({ id: v.id, userId: v.user_id, apiKeyId: v.api_key_id, accountId: v.account_id, requestId: v.request_id, model: v.model, inputTokens: v.input_tokens, outputTokens: v.output_tokens, totalCost: v.total_cost, actualCost: v.actual_cost, createdAt: v.created_at, billingType: v.billing_type, source: 'native_http_observation', debitReceipt: false }));
export function pageSchema<T>(item: z.ZodType<T>) {
    return z.object({ items: z.array(item), total: nativeInteger, page: nativeInteger, page_size: nativeInteger, pages: nativeInteger })
        .refine(v => BigInt(v.page) > 0n && BigInt(v.page_size) > 0n && BigInt(v.pages) > 0n)
        .transform((v): NativePage<T> => ({ items: v.items, total: v.total, page: v.page, pageSize: v.page_size, pages: v.pages, source: 'native_http_observation', debitReceipt: false }));
}

