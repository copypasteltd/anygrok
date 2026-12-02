import type { DomainRecord } from '@anygrok/domain';
import { NormalizedMappingContext, field, nullable, record, hashField, mappedId } from './normalized-mapper.js';
import { integration } from './normalized-finance-mapper.js';
import { stableUuid } from './relational.js';
import { normalizedDigest, mappingRequired } from './normalized-validation.js';

const partition = 'all_mapped_consumers';
function nativeInstance(c: NormalizedMappingContext, run: DomainRecord): string {
    return integration(c, 'native', { ...run, created_at: c.state.createdAt }, undefined, []);
}
/** Operational scanner authority comes from replay of a fixed DB policy and independently read GET bytes. */
export function usageScanMappings(c: NormalizedMappingContext): void {
    for (const [key, run] of c.changed('scanRuns')) {
        if (run.kind !== 'usage_scan') continue;
        if (run.partition_key !== partition || run.stream !== 'usage' || !Array.isArray(run.mapped_consumers) || run.evidence_id !== undefined || run.complete_for_declared_window !== false || run.attempt_coverage !== 'not_complete' || run.debit_receipt_coverage !== 'none') mappingRequired('usageScan/' + key, 'operational-global-partition-and-no-financial-proof');
        const ns = record(run.namespace), cursor = stableUuid('usage-scan-cursor/v1', normalizedDigest([ns.environment!, ns.instance!, ns.epoch!, partition])), instance = nativeInstance(c, run);
        c.add('ingestion_cursors', { id: cursor, instance_id: instance, stream: 'usage', partition_key: partition, last_observed_position: record(run.last_observed_position), safe_position: null,
            scan_upper_bound: run.scan_upper_bound ?? null, continuation: run.continuation ?? null, source_retention_from: nullable(run, 'source_retention_from'), coverage_state: field(run, 'coverage_state', key),
            overlap_seconds: Number(run.overlap_seconds), lease_token: run.lease_token ? mappedId(String(run.lease_token)) : null, lease_until: nullable(run, 'lease_until'), last_success_at: nullable(run, 'last_success_at'), revision: field(run, 'cursor_revision', key) }, []);
        // evidence_ref stays null throughout the lifecycle. Actual last-page reference is mutable source_snapshot_ref.
        // This deliberately preserves the existing prepared-root immutable evidence_ref rule.
        c.add('source_scan_runs', { id: mappedId(key), cursor_id: cursor, started_at: field(run, 'started_at', key), finished_at: nullable(run, 'finished_at'), requested_range: record(run.requested_range),
            page_count: Number(run.page_count), row_count: field(run, 'row_count', key), continuation: run.continuation ?? null, coverage: field(run, 'coverage_state', key), source_snapshot_ref: nullable(run, 'source_snapshot_ref'), evidence_ref: null }, []);
    }
    for (const [key, usage] of c.changed('usage')) {
        const run = c.state.scanRuns[String(usage.scan_run_id)];
        if (run?.kind !== 'usage_scan') continue;
        if (usage.financial_posted !== false || usage.debit_receipt !== null || usage.attempt_coverage !== 'not_complete' || usage.evidence_id !== undefined || typeof usage.source_ref !== 'string' || !/^native-response-sha256:[a-f0-9]{64}$/.test(usage.source_ref) || usage.raw_digest !== 'sha256:' + usage.source_ref.slice('native-response-sha256:'.length)) mappingRequired('usage/' + key, 'independent-original-page-only');
        c.add('native_usage_sources', { id: mappedId(key), instance_id: nativeInstance(c, run), source_row_key: field(usage, 'native_row_id', key), payload_digest: hashField(usage, 'native_fingerprint', key), evidence_ref: usage.source_ref,
            native_request_id: null, native_api_key_id: nullable(usage, 'native_api_key_id'), native_user_id: field(usage, 'native_user_id', key), native_account_id: nullable(usage, 'native_account_id'), raw_actual_cost: nullable(usage, 'native_actual_cost_raw'), raw_total_cost: nullable(usage, 'native_total_cost_raw'),
            raw_metering: { ...record(usage.measurement), source_ref: usage.source_ref, raw_digest: usage.raw_digest!, scan_run_id: usage.scan_run_id!, partition_key: partition }, occurred_at: nullable(usage, 'occurred_at'), fetched_at: field(usage, 'observed_at', key), source_contract_digest: hashField(usage, 'source_contract_digest', key), observation_level: 'source_only' }, []);
    }
}
