import type { RelationalTransaction } from './relational.js';
import type { DomainRecord } from '@anygrok/domain';
import { canonicalJson } from './json.js';
import { exactAmount } from './invariants.js';
import { StoreError } from './errors.js';
function id(value:string):string{if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value))throw new StoreError('INVALID_STATE','Financial reference requires UUID.');return value;}
function hash(value:string):string{const raw=value.startsWith('sha256:')?value.slice(7):value;if(!/^[a-f0-9]{64}$/.test(raw))throw new StoreError('INVALID_STATE','Immutable payload digest required.');return raw;}
function ref(value:string):string{if(!value||value.length>1024)throw new StoreError('INVALID_STATE','Evidence reference required.');return value;}
function amount(value:string,positive=true):string{if(positive&&exactAmount(value)<=0n)throw new StoreError('INVALID_STATE','Positive amount required.');else exactAmount(value);return value;}
/** Strict input DTOs correspond to real typed columns, not the current aggregate's permissive JSON.
 * Fact absence is an error, never a placeholder policy/native/merchant identity. */
export interface ApprovedPolicy {id:string;kind:string;scope:string;version:number;payload:DomainRecord;digest:string;approvedBy:string;approvedAt:string;validFrom:string;validTo:string|null;}
export interface CurrencyPolicy {id:string;currency:string;nativeUnit:string;ledgerScale:number;nativeScale:number;channelScale:number;calculationScale:number;roundingMode:string;nativeToMoney:string;}
export interface ConsumerAccount {id:string;userId:string;currencyPolicyId:string;status:'provisioning'|'ready'|'sync_failed'|'result_unknown'|'restricted'|'closed_for_new_business';gate:'open'|'stop_requested'|'stopped'|'draining'|'manual_hold';}
export interface LedgerAccount {id:string;ownerKind:'platform'|'consumer'|'supplier';consumerId:string|null;supplierId:string|null;currencyPolicyId:string;currency:string;code:string;normal:'debit'|'credit';nonnegative:boolean;}
export interface FinancialQuote {id:string;version:number;purpose:'payment'|'withdrawal'|'refund';consumerId:string|null;supplierId:string|null;currencyPolicyId:string;currency:string;gross:string;fee:string;tax:string;net:string;execution:string;destinationVersionId:string|null;policyId:string;payload:DomainRecord;digest:string;issuedAt:string;expiresAt:string;}
export interface IdempotencyRecord {id:string;scope:string;actorUserId:string;subject:string;key:string;digest:string;}
export interface PaymentOrder {id:string;consumerId:string;quoteId:string;idempotencyId:string;merchantOrderRef:string;}
export interface PaymentAttempt {id:string;orderId:string;instanceId:string;ordinal:number;merchantRef:string;providerOrderRef:string;digest:string;state:'prepared'|'submitting'|'result_unknown'|'confirmed'|'definitively_failed';remoteEffect:'not_sent'|'may_have_sent'|'verified';evidenceRef:string|null;}
export interface PaymentReceipt {id:string;attemptId:string;instanceId:string;merchantRef:string;providerTransactionRef:string;currency:string;gross:string;confirmedAt:string;evidenceRef:string;classification:'expected'|'duplicate_payment'|'late_payment'|'conflict';}
export interface NativeDebitVerification {id:string;consumerId:string;instanceId:string;economicKey:string;logicalRequestId:string|null;sourceId:string|null;authority:'verified_native_receipt'|'approved_evidence_bundle';amount:string;currencyPolicyId:string;rawAmount:string;mappingProof:string;counterProof:string;coverageProof:string;evidenceRef:string;approvedBy:string|null;verifiedAt:string;}
export interface BillingMirror {id:string;consumerId:string;instanceId:string;economicKey:string;logicalRequestId:string|null;verificationId:string;currencyPolicyId:string;currency:string;amount:string;rawAmount:string;orderKey:string;occurredAt:string;}

/** Provisioning/policy role is NEVER the HTTP runtime or external receipt verifier role. */
export class FinancialProvisioningRepository {
 constructor(private readonly tx:RelationalTransaction){}
 async insertApprovedPolicy(p:ApprovedPolicy):Promise<void>{
  if(!Number.isSafeInteger(p.version)||p.version<1)throw new StoreError('INVALID_STATE','Positive policy version required.');
  await this.tx.$executeRaw`INSERT INTO anygrok_business.policy_versions(id,kind,scope_key,version,status,payload,payload_digest,approved_by,approved_at,valid_from,valid_to) VALUES(${id(p.id)}::uuid,${ref(p.kind)},${ref(p.scope)},${p.version},'approved',${canonicalJson(p.payload)}::jsonb,${hash(p.digest)}::anygrok_business.digest256,${id(p.approvedBy)}::uuid,${p.approvedAt}::timestamptz,${p.validFrom}::timestamptz,${p.validTo}::timestamptz)`;
 }
 async insertCurrencyPolicy(p:CurrencyPolicy):Promise<void>{
  if(!/^(0|[1-9][0-9]*)([.][0-9]{1,18})?$/.test(p.nativeToMoney)||!/[1-9]/.test(p.nativeToMoney))throw new StoreError('INVALID_STATE','A positive explicitly approved conversion ratio is required.');
  await this.tx.$executeRaw`INSERT INTO anygrok_business.currency_policies(id,currency,native_unit,ledger_scale,native_scale,channel_scale,calculation_scale,rounding_mode,native_to_money) VALUES(${id(p.id)}::uuid,${ref(p.currency)},${ref(p.nativeUnit)},${p.ledgerScale},${p.nativeScale},${p.channelScale},${p.calculationScale},${ref(p.roundingMode)},${p.nativeToMoney}::anygrok_business.unit_rate)`;
 }
 async insertConsumer(p:ConsumerAccount):Promise<void>{
  await this.tx.$executeRaw`INSERT INTO anygrok_business.consumer_accounts(id,user_id,currency_policy_id,status,consumption_gate,allocation_state) VALUES(${id(p.id)}::uuid,${id(p.userId)}::uuid,${id(p.currencyPolicyId)}::uuid,${p.status},${p.gate},'held')`;
 }
 async insertLedgerAccount(p:LedgerAccount):Promise<void>{
  await this.tx.$executeRaw`INSERT INTO anygrok_business.ledger_accounts(id,owner_kind,consumer_id,supplier_id,currency_policy_id,currency,code,normal_side,nonnegative_required,state) VALUES(${id(p.id)}::uuid,${p.ownerKind},${p.consumerId===null?null:id(p.consumerId)}::uuid,${p.supplierId===null?null:id(p.supplierId)}::uuid,${id(p.currencyPolicyId)}::uuid,${ref(p.currency)},${ref(p.code)},${p.normal},${p.nonnegative},'open')`;
 }
}
/** Financial command service role; exposes typed inserts only, no journal or arbitrary-line DML. */
export class PaymentCommandRepository {
 constructor(private readonly tx:RelationalTransaction){}
 async insertIdempotency(p:IdempotencyRecord):Promise<void>{
  if(p.key.length<16||p.key.length>200)throw new StoreError('INVALID_STATE','Financial idempotency key length invalid.');
  await this.tx.$executeRaw`INSERT INTO anygrok_business.api_idempotency(id,scope,actor_user_id,subject_key,idempotency_key,payload_digest,state) VALUES(${id(p.id)}::uuid,${ref(p.scope)},${id(p.actorUserId)}::uuid,${ref(p.subject)},${p.key},${hash(p.digest)}::anygrok_business.digest256,'in_progress')`;
 }
 async insertQuote(p:FinancialQuote):Promise<void>{
  if(exactAmount(p.gross)!==exactAmount(p.fee)+exactAmount(p.tax)+exactAmount(p.net))throw new StoreError('INVALID_STATE','Quote partitions must conserve gross.');
  await this.tx.$executeRaw`INSERT INTO anygrok_business.financial_quotes(id,version,purpose,consumer_id,supplier_id,currency_policy_id,currency,gross,fee,tax,net,execution_amount,destination_version_id,policy_id,payload,payload_digest,issued_at,expires_at) VALUES(${id(p.id)}::uuid,${p.version},${p.purpose},${p.consumerId===null?null:id(p.consumerId)}::uuid,${p.supplierId===null?null:id(p.supplierId)}::uuid,${id(p.currencyPolicyId)}::uuid,${ref(p.currency)},${amount(p.gross)}::anygrok_business.nonnegative_amount,${amount(p.fee,false)}::anygrok_business.nonnegative_amount,${amount(p.tax,false)}::anygrok_business.nonnegative_amount,${amount(p.net,false)}::anygrok_business.nonnegative_amount,${amount(p.execution,false)}::anygrok_business.nonnegative_amount,${p.destinationVersionId===null?null:id(p.destinationVersionId)}::uuid,${id(p.policyId)}::uuid,${canonicalJson(p.payload)}::jsonb,${hash(p.digest)}::anygrok_business.digest256,${p.issuedAt}::timestamptz,${p.expiresAt}::timestamptz)`;
 }
 async insertOrder(p:PaymentOrder):Promise<void>{await this.tx.$executeRaw`INSERT INTO anygrok_business.payment_orders(id,consumer_id,quote_id,idempotency_id,merchant_order_ref,receipt_status,fulfillment_status) VALUES(${id(p.id)}::uuid,${id(p.consumerId)}::uuid,${id(p.quoteId)}::uuid,${id(p.idempotencyId)}::uuid,${ref(p.merchantOrderRef)},'created','not_started')`;}
 async insertAttempt(p:PaymentAttempt):Promise<void>{await this.tx.$executeRaw`INSERT INTO anygrok_business.payment_attempts(id,order_id,instance_id,ordinal,merchant_ref,provider_order_ref,payload_digest,state,remote_effect,evidence_ref) VALUES(${id(p.id)}::uuid,${id(p.orderId)}::uuid,${id(p.instanceId)}::uuid,${p.ordinal},${ref(p.merchantRef)},${ref(p.providerOrderRef)},${hash(p.digest)}::anygrok_business.digest256,${p.state},${p.remoteEffect},${p.evidenceRef})`;}
}
/** Only a separately authenticated verifier may construct these facts after actual protocol verification.
 * Methods require exact source/evidence references; source-only usage and generic approval are not inputs. */
export class VerifiedFinancialFactRepository {
 constructor(private readonly tx:RelationalTransaction){}
 async insertPaymentReceipt(p:PaymentReceipt):Promise<void>{await this.tx.$executeRaw`INSERT INTO anygrok_business.payment_receipts(id,attempt_id,instance_id,merchant_ref,provider_transaction_ref,currency,gross,confirmed_at,evidence_ref,classification) VALUES(${id(p.id)}::uuid,${id(p.attemptId)}::uuid,${id(p.instanceId)}::uuid,${ref(p.merchantRef)},${ref(p.providerTransactionRef)},${ref(p.currency)},${amount(p.gross)}::anygrok_business.nonnegative_amount,${p.confirmedAt}::timestamptz,${ref(p.evidenceRef)},${p.classification})`;}
 async insertDebitVerification(p:NativeDebitVerification):Promise<void>{
  if(!['verified_native_receipt','approved_evidence_bundle'].includes(p.authority))throw new StoreError('INVALID_STATE','Usage-only or aggregate evidence cannot verify a debit.');
  await this.tx.$executeRaw`INSERT INTO anygrok_business.debit_verifications(id,consumer_id,instance_id,economic_debit_key,logical_request_id,source_id,decision,authority,native_debit_amount,currency_policy_id,raw_amount,proof_complete,source_to_debit_mapping_proof_ref,counter_proof_ref,coverage_proof_ref,evidence_ref,approved_by,verified_at) VALUES(${id(p.id)}::uuid,${id(p.consumerId)}::uuid,${id(p.instanceId)}::uuid,${ref(p.economicKey)},${p.logicalRequestId===null?null:id(p.logicalRequestId)}::uuid,${p.sourceId===null?null:id(p.sourceId)}::uuid,'verified',${p.authority},${amount(p.amount)}::anygrok_business.nonnegative_amount,${id(p.currencyPolicyId)}::uuid,${ref(p.rawAmount)},true,${ref(p.mappingProof)},${ref(p.counterProof)},${ref(p.coverageProof)},${ref(p.evidenceRef)},${p.approvedBy===null?null:id(p.approvedBy)}::uuid,${p.verifiedAt}::timestamptz)`;
 }
 async insertBillingMirror(p:BillingMirror):Promise<void>{await this.tx.$executeRaw`INSERT INTO anygrok_business.billing_mirrors(id,consumer_id,instance_id,economic_debit_key,logical_request_id,verification_id,currency_policy_id,currency,amount,raw_native_amount,state,allocation_state,debit_order_key,occurred_at) VALUES(${id(p.id)}::uuid,${id(p.consumerId)}::uuid,${id(p.instanceId)}::uuid,${ref(p.economicKey)},${p.logicalRequestId===null?null:id(p.logicalRequestId)}::uuid,${id(p.verificationId)}::uuid,${id(p.currencyPolicyId)}::uuid,${ref(p.currency)},${amount(p.amount)}::anygrok_business.nonnegative_amount,${ref(p.rawAmount)},'verified','held',${ref(p.orderKey)},${p.occurredAt}::timestamptz)`;}
}
