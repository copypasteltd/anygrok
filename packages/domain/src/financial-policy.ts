import type { DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { D, decimal, fraction } from './money.js';
import { assert, digest, object, required, str } from './utils.js';
import { assertApprovalRecords } from './evidence-registry.js';

/** Policies are installed by governance, never inferred from demo IDs or a quote request. */
export interface FinancialPolicy {
    id: string; version: string; digest: string; payload: DomainRecord;
    currency: string; scaleVersion: string; ledgerScale: number; nativeScale: number; channelScale: number; calculationScale: number;
    nativeUnit: string; nativeToMoney: string; rounding: 'down' | 'half_even';
}
export function financialPolicy(state: PlatformState, deps: EngineDependencies, id: string, at = deps.now()): FinancialPolicy {
    const row = required(state.financialPolicies[id], 'FINANCIAL_POLICY_UNAPPROVED');
    const p = object(row.payload);
    assert(row.policy_id === id && ['active', 'retired'].includes(str(row, 'state')) && row.simulation === state.demo && state.demo === deps.demo, 'FINANCIAL_POLICY_UNAPPROVED', 503);
    assert(row.payload_digest === digest(p) && row.environment === deps.environment && str(row, 'effective_at') <= at && (row.expires_at === null || str(row, 'expires_at') > at) && row.revoked_at === null, 'FINANCIAL_POLICY_INVALID', 503);
    assertApprovalRecords(state, { ids: row.approval_ids as string[], action: 'financial_policy', subjectId: id, targetDigest: str(row, 'payload_digest'), now: deps.now() });
    const scale = (key: string, max: number): number => { const n = p[key]; assert(typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max, 'INVALID_MONETARY_SCALE', 422); return n; };
    const ledgerScale = scale('ledger_scale', 12), nativeScale = scale('native_scale', 12), channelScale = scale('channel_scale', 12), calculationScale = scale('calculation_scale', 18);
    assert(channelScale <= ledgerScale && ledgerScale <= calculationScale && nativeScale <= calculationScale && ['down', 'half_even'].includes(str(p, 'rounding_mode')), 'INVALID_MONETARY_SCALE', 422);
    assert(new D(decimal(p.native_to_money, 18)).gt(0), 'INVALID_UNIT_CONVERSION', 422);
    assert(typeof p.currency_code==='string'&&/^[A-Z][A-Z0-9_]{2,11}$/.test(p.currency_code),'CURRENCY_CODE_POLICY_REQUIRED',503);
    if(p.rounding_expense_account!==undefined)assert(p.rounding_expense_account==='supply_rounding_expense'&&p.rounding_liability_account==='payable_rounding_accrual','ROUNDING_ACCOUNT_POLICY_INVALID',422);
    if(p.adjustment_loss_account!==undefined)assert(p.adjustment_loss_account==='settled_adjustment_loss','ADJUSTMENT_ACCOUNT_POLICY_INVALID',422);
    for (const key of ['fee_fraction', 'tax_fraction', 'sharing_fraction', 'reserve_fraction']) fraction(p[key]);
    assert(new D(str(p, 'fee_fraction')).plus(str(p, 'tax_fraction')).lt(1) && p.allocation_order === 'fifo', 'FINANCIAL_POLICY_INVALID', 422);
    return { id, version: str(row, 'version'), digest: str(row, 'payload_digest'), payload: p, currency: str(p, 'currency_config_id'), scaleVersion: str(p, 'monetary_scale_version_id'), ledgerScale, nativeScale, channelScale, calculationScale, nativeUnit: str(p, 'native_unit'), nativeToMoney: str(p, 'native_to_money'), rounding: str(p, 'rounding_mode') as 'down' | 'half_even' };
}
export function policyForMoney(state: PlatformState, deps: EngineDependencies, value: unknown, policyId?: string): FinancialPolicy {
    const m = object(value);
    const id = policyId ?? Object.keys(state.financialPolicies).find(id => { const row = state.financialPolicies[id]!; const p = object(row.payload); return row.state === 'active' && p.currency_config_id === m.currency_config_id && p.monetary_scale_version_id === m.monetary_scale_version_id; });
    return financialPolicy(state, deps, required(id, 'FINANCIAL_POLICY_UNAPPROVED'));
}
export function policyMoney(p: FinancialPolicy, amount: string): DomainRecord { return { amount: decimal(amount, p.ledgerScale, true), currency_config_id: p.currency, monetary_scale_version_id: p.scaleVersion }; }
export function assertPolicyMoney(p: FinancialPolicy, value: unknown, positive = false): DomainRecord {
    const m = object(value), amount = decimal(m.amount, p.ledgerScale);
    assert(m.currency_config_id === p.currency && m.monetary_scale_version_id === p.scaleVersion && (!positive || new D(amount).gt(0)), 'MONEY_POLICY_MISMATCH', 422);
    return policyMoney(p, amount);
}
export function quantize(value: string, scale: number, rounding: 'down' | 'half_even'): { amount: string; remainder: string; raw: string } {
    const raw = decimal(value, 36, true), rounded = new D(raw).toDecimalPlaces(scale, rounding === 'down' ? D.ROUND_DOWN : D.ROUND_HALF_EVEN).toFixed();
    return { raw, amount: rounded, remainder: new D(raw).minus(rounded).toFixed() };
}
export function nativeToMoney(p: FinancialPolicy, raw: string): { amount: string; remainder: string; raw: string } {
    decimal(raw, p.nativeScale); return quantize(new D(raw).times(p.nativeToMoney).toFixed(), p.ledgerScale, p.rounding);
}
export function moneyToNative(p: FinancialPolicy, amount: string): DomainRecord {
    decimal(amount, p.ledgerScale); const q = quantize(new D(amount).div(p.nativeToMoney).toFixed(p.calculationScale), p.nativeScale, p.rounding);
    return { native_unit: p.nativeUnit, native_amount: q.amount, raw_native: q.raw, native_remainder: q.remainder, money_remainder: new D(amount).minus(new D(q.amount).times(p.nativeToMoney)).toFixed() };
}
export function quoteAmounts(p: FinancialPolicy, amount: unknown): DomainRecord {
    const gross = decimal(amount, p.channelScale); assert(new D(gross).gt(0), 'AMOUNT_MUST_BE_POSITIVE', 422);
    const fee = quantize(new D(gross).times(str(p.payload, 'fee_fraction')).toFixed(), p.channelScale, p.rounding);
    const tax = quantize(new D(gross).times(str(p.payload, 'tax_fraction')).toFixed(), p.channelScale, p.rounding);
    const net = new D(gross).minus(fee.amount).minus(tax.amount).toFixed();
    assert(new D(net).gte(0), 'NEGATIVE_NET', 422);
    return { gross: policyMoney(p, gross), fee: policyMoney(p, fee.amount), tax: policyMoney(p, tax.amount), net: policyMoney(p, net), raw_fee: fee.raw, raw_tax: tax.raw, rounding_remainder: new D(fee.remainder).plus(tax.remainder).toFixed() };
}
