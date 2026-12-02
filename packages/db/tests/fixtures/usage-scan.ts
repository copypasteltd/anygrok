import { createHash, randomUUID } from 'node:crypto';
import type {RuntimeBinding} from '@anygrok/sub2api-adapter';
import { createInitialState, usageScanNamespace, type PlatformState, type UsageScanPolicy, type UsageScanRequest } from '@anygrok/domain';
import { parseUsageScanRawPage, type UsageScanReceiptPort, type UsageScanRawReceipt } from '../../src/usage-scan-replay.js';
export const SCAN_TIME = '2026-12-02T00:00:00.000Z';
export const SCAN_BINDING:RuntimeBinding = { environment: 'synthetic', instance: 'scanner-fixture', epoch: '1', native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1', config_sha256: 'c'.repeat(64), profile: 'read' as const };
export function scanPolicy(): UsageScanPolicy { const { config_sha256, profile, ...binding } = SCAN_BINDING; return { namespace: usageScanNamespace(binding), pageSize: 1, overlapMs: 172800000, matureDays: 7, leaseMs: 30000, minIntervalMs: 60000 }; }
export function scanState(): PlatformState { const state = createInitialState({ demo: false, now: SCAN_TIME }); state.users.owner = { id: 'owner', userId: 'owner', subject: 'scanner-fixture-only', name: 'Scanner fixture', roles: ['consumer'], status: 'active', consumerId: 'consumer', supplierId: null, createdAt: SCAN_TIME, revision: '1', locale: 'en', timezone: 'UTC' }; state.consumers.consumer = { consumer_id: 'consumer', user_id: 'owner', native_user_id: '12', environment: SCAN_BINDING.environment, native_instance: SCAN_BINDING.instance, native_epoch: SCAN_BINDING.epoch, simulation: false }; return state; }
export function rawUsagePage(page = 1, options: { id?: string; user?: string; cost?: string; pages?: number; total?: string; empty?: boolean } = {}): string {
    const item = '{"id":' + (options.id ?? '9007199254740993') + ',"user_id":' + (options.user ?? '12') + ',"api_key_id":88,"account_id":99,"request_id":"private-request","model":"grok","input_tokens":5,"output_tokens":2,"total_cost":1.123456789012,"actual_cost":' + (options.cost ?? '0.000000000001') + ',"created_at":"2026-12-01T13:00:00.000Z","billing_type":0}';
    return '{"code":0,"data":{"items":[' + (options.empty ? '' : item) + '],"total":' + (options.total ?? '2') + ',"page":' + page + ',"page_size":1,"pages":' + (options.pages ?? 2) + '}}';
}
export function rawReceipt(request: UsageScanRequest, rawBody = rawUsagePage(Number(request.query.page)), observedAt = SCAN_TIME): UsageScanRawReceipt {
    const hash = createHash('sha256').update(rawBody).digest('hex'); return { namespace: scanPolicy().namespace, request: structuredClone(request), sourceRef: 'native-response-sha256:' + hash, rawDigest: 'sha256:' + hash, status: 200, rawBody, observedAt };
}
export function scanReceipts(): UsageScanReceiptPort & { put(receipt: UsageScanRawReceipt): void; rows: Map<string, UsageScanRawReceipt>; calls: string[] } {
    const rows = new Map<string, UsageScanRawReceipt>(), calls: string[] = [];
    return { rows, calls, put(receipt) { rows.set(receipt.sourceRef, structuredClone(receipt)); }, async ready() { return true; }, async lookup(input) { calls.push(input.sourceRef); const receipt = rows.get(input.sourceRef); return receipt ? structuredClone(receipt) : undefined; } };
}
export const scanId = (): string => randomUUID();
export function projected(receipt: UsageScanRawReceipt) { return { effectState: 'none' as const, evidenceRef: receipt.sourceRef, data: parseUsageScanRawPage(receipt.rawBody, receipt.request) }; }
