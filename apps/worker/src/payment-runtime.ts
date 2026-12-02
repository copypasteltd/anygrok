import { createHash } from 'node:crypto';
import {withNormalizedProposalContext,withOriginalReceiptProposal,captureNormalizedId,type PlatformStore,type SourceEvidencePersistencePort} from '@anygrok/db';
import { signedReceiptEvidenceId,receiptInboxKey,PlatformError, assertApprovalRecords, financialPolicy, claimApprovedConnectorDispatch, applyTrustedReceiptTransition, applyFinancialOutcome, registerEvidence, financialCase, type PlatformState, type DomainRecord, type EngineDependencies } from '@anygrok/domain';
import { connectorPolicySchema,connectorCommandSchema, connectorPolicyDigest, connectorDigest, type PaymentConnector, type ConnectorPolicy, type ConnectorCommand, type SignedConnectorReceipt } from '@anygrok/payment-adapters';

export interface PaymentRunResult { status: 'idle' | 'blocked' | 'unknown' | 'applied' | 'held'; operation_id?: string; action?: 'send_once' | 'query_original'; reason?: string; evidence_id?: string; }
export interface PaymentRunOptions { evidencePersistence?: SourceEvidencePersistencePort; /** Explicit synthetic test harness only; production composition must never set this. */ allowSyntheticInMemoryOnly?: true; }
interface Claimed { command: ConnectorCommand; mode: 'send_once' | 'query_original'; }
function object(value: unknown): DomainRecord { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformError('PAYMENT_RUNTIME_INVALID_STATE', 409); return value as DomainRecord; }
function string(value: unknown): string { if (typeof value !== 'string' || !value) throw new PlatformError('PAYMENT_RUNTIME_INVALID_STATE', 409); return value; }
function assert(value: unknown, code: string): asserts value { if (!value) throw new PlatformError(code, 503); }
function reason(error: unknown): string { return error instanceof PlatformError ? error.code : 'PAYMENT_RUNTIME_DEPENDENCY_UNCONFIRMED'; }
function persistencePreflight(options: PaymentRunOptions, environment: string, kind: ConnectorCommand['operation_kind']): void {
  const port = options.evidencePersistence;
  if (!port) { assert(options.allowSyntheticInMemoryOnly === true, 'PAYMENT_ORIGINAL_EVIDENCE_PERSISTENCE_REQUIRED'); return; }
  assert(port.environment === environment && typeof port.persistOriginalReceipt === 'function', 'PAYMENT_EVIDENCE_PERSISTENCE_NAMESPACE_MISMATCH');
  const required = kind === 'create_payment' ? ['checkout_session', 'payment_receipt'] : kind === 'payout' ? ['payout_receipt'] : ['refund_receipt'];
  assert(required.every(receiptKind => port.capabilityKinds.includes(receiptKind)), 'PAYMENT_EVIDENCE_PERSISTENCE_KIND_UNAVAILABLE');
}
/** Frozen normalized source-receipt identity contract; matches the verifier's stableUuid namespace. */
function applyReceiptAtomically(state: PlatformState, deps: EngineDependencies, command: ConnectorCommand, evidenceId: string): void {
  const draft = structuredClone(state);
  applyFinancialOutcome(draft, deps, command.operation_id, { kind: 'receipt', evidence_id: evidenceId, send_fence: command.send_fence });
  Object.assign(state, draft);
}
function receiptInput(adapter: PaymentConnector, receipt: SignedConnectorReceipt, command: ConnectorCommand) {
  const checked = adapter.validateReceipt(receipt, command), e = checked.envelope;
  return { checked, input: { kind: e.kind, subject_id: e.subject_id, target_digest: e.target_digest, payload: e.payload as DomainRecord, environment: e.environment, ...(e.instance ? { instance: e.instance } : {}), ...(e.epoch ? { epoch: e.epoch } : {}), issued_at: e.issued_at, expires_at: e.expires_at, source_ref: e.source_ref, simulation: false } };
}
function assertPolicy(state: PlatformState, deps: EngineDependencies, adapter: PaymentConnector, policy: ConnectorPolicy): void {
  assert(!state.demo && !deps.demo && deps.environment === policy.environment && adapter.policy.enabled && policy.enabled, 'PAYMENT_CONNECTOR_NOT_ENABLED');
  assert(Date.parse(policy.expires_at) > Date.parse(deps.now()) && connectorDigest(adapter.policy) === connectorDigest(policy), 'PAYMENT_CONNECTOR_POLICY_CHANGED');
  assertApprovalRecords(state, { ids: policy.approval_ids, action: 'payment_connector', subjectId: policy.config_id, targetDigest: connectorPolicyDigest(policy), now: deps.now() });
}
function makeCommand(state: PlatformState, deps: EngineDependencies, operation: DomainRecord, policy: ConnectorPolicy): ConnectorCommand {
  const intent = object(operation.intent), kind = string(operation.kind);
  assert(['create_payment', 'payout', 'refund'].includes(kind), 'PAYMENT_RUNTIME_UNSUPPORTED_JOB');
  const p = financialPolicy(state, deps, string(intent.policy_id));
  assert(p.payload.provider === policy.provider_id && p.payload.currency_code === policy.currency_code && p.currency === policy.currency_config_id && p.scaleVersion === policy.monetary_scale_version_id && p.payload.merchant_id === policy.merchant_id && p.payload.channel_config_id === policy.channel_config_id && intent.merchant_id === policy.merchant_id && intent.environment === policy.environment, 'PAYMENT_CONNECTOR_FINANCIAL_POLICY_MISMATCH');
  if (kind === 'create_payment') assert(Array.isArray(p.payload.checkout_origins) && policy.checkout_origins.every(origin => (p.payload.checkout_origins as unknown[]).includes(origin)), 'PAYMENT_CHECKOUT_ORIGINS_MISMATCH');
  const ref = kind === 'create_payment' ? 'payment/' + string(operation.subject_id) : string(kind === 'payout' ? intent.merchant_payout_ref : intent.merchant_ref);
  return { operation_id: string(operation.operation_id), operation_kind: kind as ConnectorCommand['operation_kind'], subject_id: string(operation.subject_id), intent_digest: string(operation.intent_digest), intent: structuredClone(intent), send_fence: operation.remote_effect === 'not_sent' && operation.status === 'queued' ? (BigInt(string(operation.send_fence)) + 1n).toString() : string(operation.send_fence), merchant_ref: ref };
}
function binding(policy: ConnectorPolicy): DomainRecord { return { config_id: policy.config_id, version: policy.version, digest: connectorPolicyDigest(policy), environment: policy.environment, instance: policy.instance, epoch: policy.epoch, provider_id: policy.provider_id, merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, currency_code: policy.currency_code, currency_config_id: policy.currency_config_id, monetary_scale_version_id: policy.monetary_scale_version_id, request_key_id: policy.request_key_id }; }
function candidate(state: PlatformState): DomainRecord | undefined {
  return Object.values(state.operations).filter(operation => {
    if (!['create_payment', 'payout', 'refund'].includes(String(operation.kind))) return false;
    if (operation.kind === 'create_payment' && operation.status === 'succeeded') return state.payments[String(operation.subject_id)]?.receipt_status === 'awaiting_confirmation';
    return !['succeeded', 'definitively_not_applied', 'cancelled'].includes(String(operation.status));
  }).sort((a, b) => String(a.connector_last_started_at ?? '').localeCompare(String(b.connector_last_started_at ?? '')) || String(a.created_at).localeCompare(String(b.created_at)) || String(a.operation_id).localeCompare(String(b.operation_id)))[0];
}
/** Durable state claims precede network; unknown/404/invalid signature never gets a second cash POST. */
export async function runOnce(store: PlatformStore, deps: EngineDependencies, adapter: PaymentConnector | undefined, approvedPolicy: unknown, options: PaymentRunOptions = {}): Promise<PaymentRunResult> {
  if (!adapter || approvedPolicy === undefined || approvedPolicy === null) return { status: 'blocked', reason: 'PAYMENT_CONNECTOR_NOT_CONFIGURED' };
  let policy: ConnectorPolicy;
  try { policy = connectorPolicySchema.parse(approvedPolicy); } catch { return { status: 'blocked', reason: 'PAYMENT_CONNECTOR_POLICY_INVALID' }; }
  let claimed: Claimed | null;
  try {
    const snapshot=await store.read(),selected=candidate(snapshot);if(!selected)return {status:'idle'};const operationId=string(selected.operation_id),claimAt=deps.now();
    claimed=await withNormalizedProposalContext({kind:'payment_claim',subjectId:operationId,actorSessionId:null,operationId:null,input:{params:{},query:{},headers:{},body:{approvedConnectorPolicy:policy}},evidenceId:null,evidenceIds:[],generatedIds:[],occurredAt:claimAt},()=>store.transaction(state=>{
      assertPolicy(state,deps,adapter,policy);const operation=state.operations[operationId];assert(operation,'PAYMENT_OPERATION_NOT_FOUND');const prospective=makeCommand(state,deps,operation,policy);persistencePreflight(options,policy.environment,prospective.operation_kind);adapter.preflight(prospective);
      const transition=claimApprovedConnectorDispatch(state,{...deps,now:()=>claimAt,id:()=>captureNormalizedId(deps.id())},operationId,policy);const command=connectorCommandSchema.parse(transition.command);adapter.preflight(command);assert(transition.mode==='send_once'||transition.mode==='query_original','PAYMENT_CLAIM_INVALID');return {command,mode:transition.mode};
    }));
  } catch (error) { return { status: 'blocked', reason: reason(error) }; }
  if (!claimed) return { status: 'idle' };
  const { command, mode } = claimed;
  // No transaction is held across this await. A crash leaves may_have_sent and forces original lookup.
  let outcome;
  try { outcome = await adapter.execute(command, mode); } catch { outcome = { kind: 'unknown' as const, reason: 'PAYMENT_TRANSPORT_UNCONFIRMED' }; }
  if (outcome.kind !== 'receipt') {
    await store.transaction(state => { applyFinancialOutcome(state, deps, command.operation_id, { kind: 'unknown', send_fence: command.send_fence }); });
    return { status: 'unknown', operation_id: command.operation_id, action: mode, reason: outcome.reason };
  }
  const signed = outcome.receipt;
  let persistedEvidenceId: string | undefined;
  try {
    // Validate exact immutable command before sending original bytes to the independent persistence service.
    const checked = adapter.validateReceipt(signed, command), envelope = checked.envelope;
    persistencePreflight(options, policy.environment, command.operation_kind);
    if (envelope.kind !== 'connector_status' && options.evidencePersistence) {
      assert(options.evidencePersistence.capabilityKinds.includes(envelope.kind), 'PAYMENT_EVIDENCE_PERSISTENCE_KIND_UNAVAILABLE');
      const ack = await options.evidencePersistence.persistOriginalReceipt({ rawBody: Buffer.from(signed.raw_body_base64, 'base64'), signature: signed.signature });
      assert(ack.digest === connectorDigest(envelope.payload), 'PAYMENT_ORIGINAL_EVIDENCE_ACK_DIGEST_MISMATCH');
      const expectedId = signedReceiptEvidenceId(checked.authority_id,envelope.environment,envelope.event_id,envelope.kind,envelope.instance,envelope.epoch);
      assert(ack.evidenceId === expectedId, 'PAYMENT_ORIGINAL_EVIDENCE_ACK_ID_MISMATCH');
      persistedEvidenceId = ack.evidenceId;
    }
    if(persistedEvidenceId){
      const evidenceId=persistedEvidenceId;return withOriginalReceiptProposal({evidenceId,subjectId:envelope.subject_id},{eventId:envelope.event_id,rawDigest:checked.raw_digest,authorityId:checked.authority_id},deps,captured=>store.transaction(state=>{
        assertPolicy(state,deps,adapter,policy);const operation=state.operations[command.operation_id];assert(operation&&operation.intent_digest===command.intent_digest&&operation.send_fence===command.send_fence,'PAYMENT_RUNTIME_STALE_CLAIM');assert(connectorDigest(operation.connector_binding)===connectorDigest(binding(policy)),'PAYMENT_CONNECTOR_ORIGINAL_NAMESPACE_CHANGED');
        const {input}=receiptInput(adapter,signed,command),prior=state.serviceInbox[receiptInboxKey(checked.authority_id,envelope.environment,envelope.event_id,envelope.instance,envelope.epoch)];
        if(prior&&prior.raw_digest!==checked.raw_digest){financialCase(state,{...deps,...captured},string(operation.subject_type),command.subject_id,'RECEIPT_EVENT_CONFLICT');operation.manual_hold=true;return{status:'held',operation_id:command.operation_id,action:mode,reason:'RECEIPT_EVENT_CONFLICT'};}
        const result=applyTrustedReceiptTransition(state,{...deps,...captured},{evidence:{...input,evidence_id:evidenceId},authority:{authorityId:checked.authority_id,method:'provider_signature',environment:policy.environment,instance:policy.instance,epoch:policy.epoch,allowedKinds:[envelope.kind],verify:row=>adapter.verifyEvidence(signed,command,row)},eventId:envelope.event_id,rawDigest:checked.raw_digest});
        return{status:result.status==='held'?'held':'applied',operation_id:command.operation_id,action:mode,evidence_id:evidenceId};
      }));
    }
    return await store.transaction(state => {
      assertPolicy(state, deps, adapter, policy);
      const operation = state.operations[command.operation_id]; assert(operation && operation.intent_digest === command.intent_digest && operation.send_fence === command.send_fence, 'PAYMENT_RUNTIME_STALE_CLAIM');
      assert(connectorDigest(operation.connector_binding) === connectorDigest(binding(policy)), 'PAYMENT_CONNECTOR_ORIGINAL_NAMESPACE_CHANGED');
      const { checked, input } = receiptInput(adapter, signed, command), e = checked.envelope;
      const inboxKey = receiptInboxKey(checked.authority_id,e.environment,e.event_id,e.instance,e.epoch);
      const prior = state.serviceInbox[inboxKey];
      if (prior) {
        if (prior.raw_digest !== checked.raw_digest) { financialCase(state, deps, string(operation.subject_type), command.subject_id, 'RECEIPT_EVENT_CONFLICT'); operation.manual_hold = true; return { status: 'held', operation_id: command.operation_id, action: mode, reason: 'RECEIPT_EVENT_CONFLICT' }; }
        // If the trusted webhook beat the query, apply its existing evidence idempotently.
        const evidenceId = string(prior.receipt_id);
        if (persistedEvidenceId) assert(evidenceId === persistedEvidenceId, 'PAYMENT_ORIGINAL_EVIDENCE_EXISTING_ID_CONFLICT');
        if (e.kind !== 'connector_status') {
          try { applyReceiptAtomically(state, deps, command, evidenceId); }
          catch (error) { financialCase(state, deps, string(operation.subject_type), command.subject_id, reason(error), [evidenceId]); state.operations[command.operation_id]!.manual_hold = true; return { status: 'held', operation_id: command.operation_id, action: mode, evidence_id: evidenceId, reason: reason(error) }; }
        }
        const current = state.operations[command.operation_id];
        return { status: e.kind === 'connector_status' ? 'unknown' : prior.status === 'held' || current?.manual_hold === true || current?.status === 'result_unknown' ? 'held' : 'applied', operation_id: command.operation_id, action: mode, evidence_id: evidenceId };
      }
      const evidence = registerEvidence(state, { ...input, ...(persistedEvidenceId ? { evidence_id: persistedEvidenceId } : {}) }, deps, { authorityId: checked.authority_id, method: 'provider_signature', environment: policy.environment, instance: policy.instance, epoch: policy.epoch, allowedKinds: [e.kind], verify: row => adapter.verifyEvidence(signed, command, row) });
      const evidenceId = string(evidence.evidence_id); let status: PaymentRunResult['status'] = 'applied', effect = 'financial_receipt_applied';
      if (e.kind === 'connector_status') {
        applyFinancialOutcome(state, deps, command.operation_id, { kind: e.payload.status === 'not_found' ? 'not_found' : 'unknown', send_fence: command.send_fence });
        status = 'unknown'; effect = 'original_query_nonfinal';
      } else {
        try { applyReceiptAtomically(state, deps, command, evidenceId); const current = state.operations[command.operation_id]; if (current?.manual_hold === true || current?.status === 'result_unknown') { status = 'held'; effect = 'evidence_registered_business_review_required'; } }
        catch (error) { financialCase(state, deps, string(operation.subject_type), command.subject_id, reason(error), [evidenceId]); state.operations[command.operation_id]!.manual_hold = true; status = 'held'; effect = 'evidence_registered_business_review_required'; }
      }
      state.serviceInbox[inboxKey] = { inbox_id: inboxKey, receipt_id: evidenceId, event_id: e.event_id, authority_id: checked.authority_id, raw_digest: checked.raw_digest, status: status === 'held' ? 'held' : 'accepted', business_effect: effect, created_at: deps.now(), simulation: false };
      return { status, operation_id: command.operation_id, action: mode, evidence_id: evidenceId };
    });
  } catch (error) {
    // A valid receipt is never converted to an invented failure. The same operation remains recoverable.
    await store.transaction(state => { applyFinancialOutcome(state, deps, command.operation_id, { kind: 'unknown', send_fence: command.send_fence }); });
    return { status: 'unknown', operation_id: command.operation_id, action: mode, reason: reason(error) };
  }
}
