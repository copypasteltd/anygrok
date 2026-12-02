/** Generated from the reviewed executable SQL column inventory, not from runtime JSON. */
export interface NormalizedRows {
  integration_instances: {
    id: string;
    environment: string;
    kind: string;
    instance_key: string;
    generation: string;
    contract_digest: string;
    actor_scope_ref: string | null;
    credential_version_ref: string | null;
    status: string;
    created_at: string;
  };
  policy_versions: {
    id: string;
    kind: string;
    scope_key: string;
    version: number;
    status: string;
    payload: import('@anygrok/domain').JsonValue;
    payload_digest: string;
    approved_by: string | null;
    approved_at: string | null;
    valid_from: string;
    valid_to: string | null;
  };
  currency_policies: {
    id: string;
    currency: string;
    native_unit: string;
    ledger_scale: number;
    native_scale: number;
    channel_scale: number;
    calculation_scale: number;
    rounding_mode: string;
    native_to_money: string;
  };
  platform_users: {
    id: string;
    status: string;
    display_name: string | null;
    revision: string;
    created_at: string;
    closed_at: string | null;
  };
  external_identities: {
    id: string;
    user_id: string;
    environment: string;
    provider: string;
    stable_subject: string;
    verified_at: string;
    disabled_at: string | null;
  };
  secret_refs: {
    id: string;
    store: string;
    locator: string;
    version: string;
    purpose: string;
    access_domain: string;
    fingerprint: string | null;
    created_at: string;
    revoked_at: string | null;
  };
  auth_sessions: {
    id: string;
    user_id: string;
    token_hash: string;
    audience: string;
    auth_strength: string;
    expires_at: string;
    revoked_at: string | null;
    created_at: string;
  };
  step_up_evidence: {
    id: string;
    session_id: string;
    user_id: string;
    purpose: string;
    action_digest: string;
    challenge_hash: string;
    verified_at: string;
    expires_at: string;
    consumed_at: string | null;
  };
  consumer_accounts: {
    id: string;
    user_id: string;
    currency_policy_id: string;
    status: string;
    consumption_gate: string;
    allocation_state: string;
    revision: string;
    created_at: string;
  };
  supplier_profiles: {
    id: string;
    user_id: string;
    beneficiary_ref: string | null;
    beneficiary_fingerprint: string | null;
    contract_policy_id: string | null;
    status: string;
    verification_evidence_ref: string | null;
    revision: string;
    created_at: string;
  };
  related_beneficiary_links: {
    id: string;
    consumer_id: string;
    supplier_id: string;
    policy_id: string;
    evidence_ref: string;
    status: string;
    valid_from: string;
    valid_to: string | null;
  };
  feature_gates: {
    gate_key: string;
    scope_key: string;
    enabled: boolean;
    policy_id: string | null;
    evidence_ref: string | null;
    revision: string;
    approved_by: string | null;
    approved_at: string | null;
  };
  supply_resources: {
    id: string;
    provider: string;
    economic_subject_ref: string;
    team_ref: string;
    product_ref: string;
    current_epoch: string;
    lifecycle: string;
    sharing_state: string;
    health: string;
    risk_state: string;
    schedulability: string;
    revision: string;
    created_at: string;
  };
  binding_epochs: {
    resource_id: string;
    epoch: string;
    supplier_id: string;
    ownership_version_id: string;
    share_rule_id: string;
    share_policy_id: string;
    consent_policy_id: string;
    consent_evidence_ref: string;
    paid_isolation: string;
    effective_from: string;
    approved_by: string | null;
    approval_ref: string | null;
    snapshot_digest: string;
  };
  epoch_lifecycles: {
    resource_id: string;
    epoch: string;
    started_at: string;
    ended_at: string | null;
    stop_confirmed_at: string | null;
    drain_evidence_ref: string | null;
    closed_by: string | null;
  };
  gateway_mappings: {
    id: string;
    instance_id: string;
    object_type: string;
    external_id: string;
    consumer_id: string | null;
    resource_id: string | null;
    binding_epoch: string | null;
    active: boolean;
    created_at: string;
    retired_at: string | null;
  };
  api_key_refs: {
    id: string;
    consumer_id: string;
    mapping_id: string;
    external_key_id: string | null;
    prefix: string | null;
    policy_id: string;
    secret_ref_id: string | null;
    state: string;
    native_group_ref: string | null;
    created_at: string;
    revoked_at: string | null;
    operation_id: string | null;
    revision: string;
    policy_evidence_ref: string | null;
    binding_evidence_ref: string | null;
  };
  supply_authorization_sessions: {
    id: string;
    user_id: string;
    resource_id: string | null;
    state_hash: string;
    pkce_secret_ref: string | null;
    registered_client_ref: string;
    redirect_ref: string;
    requested_scope_digest: string;
    expires_at: string;
    state: string;
    claimed_at: string | null;
    consumed_at: string | null;
    created_at: string;
  };
  resource_credentials: {
    id: string;
    resource_id: string;
    binding_epoch: string;
    version: number;
    secret_ref_id: string;
    issuer_ref: string;
    audience_ref: string | null;
    scope_digest: string;
    expires_at: string | null;
    revoked_at: string | null;
    created_at: string;
  };
  capacity_observations: {
    id: string;
    resource_id: string;
    source_key: string;
    classification: string;
    measurement_kind: string;
    quantity: string | null;
    unit: string | null;
    observed_at: string;
    fetched_at: string;
    coverage: import('@anygrok/domain').JsonValue;
    evidence_ref: string;
  };
  api_idempotency: {
    id: string;
    scope: string;
    actor_user_id: string;
    subject_key: string;
    idempotency_key: string;
    payload_digest: string;
    state: string;
    response_code: number | null;
    response_redacted: import('@anygrok/domain').JsonValue | null;
    resource_type: string | null;
    resource_id: string | null;
    lease_token: string | null;
    lease_until: string | null;
    created_at: string;
    response_expires_at: string | null;
  };
  financial_quotes: {
    id: string;
    version: number;
    purpose: string;
    consumer_id: string | null;
    supplier_id: string | null;
    currency_policy_id: string;
    currency: string;
    gross: string;
    fee: string;
    tax: string;
    net: string;
    execution_amount: string;
    destination_version_id: string | null;
    policy_id: string;
    payload: import('@anygrok/domain').JsonValue;
    payload_digest: string;
    issued_at: string;
    expires_at: string;
  };
  payment_orders: {
    id: string;
    consumer_id: string;
    quote_id: string;
    idempotency_id: string;
    merchant_order_ref: string;
    receipt_status: string;
    fulfillment_status: string;
    revision: string;
    created_at: string;
  };
  payment_attempts: {
    id: string;
    order_id: string;
    instance_id: string;
    ordinal: number;
    merchant_ref: string;
    provider_order_ref: string | null;
    payload_digest: string;
    state: string;
    remote_effect: string;
    submitted_at: string | null;
    resolved_at: string | null;
    evidence_ref: string | null;
  };
  payment_receipts: {
    id: string;
    attempt_id: string;
    instance_id: string;
    merchant_ref: string;
    provider_transaction_ref: string;
    currency: string;
    gross: string;
    confirmed_at: string;
    evidence_ref: string;
    journal_id: string | null;
    classification: string;
  };
  native_operations: {
    id: string;
    instance_id: string;
    consumer_id: string | null;
    resource_id: string | null;
    kind: string;
    business_key: string;
    actor_scope_ref: string;
    credential_version_ref: string;
    native_idempotency_key: string;
    route_contract_ref: string;
    payload_redacted: import('@anygrok/domain').JsonValue;
    payload_digest: string;
    state: string;
    processing_disposition: string;
    remote_effect: string;
    query_intent_state: string;
    native_ttl_seconds: number | null;
    first_send_at: string | null;
    replay_deadline: string | null;
    lease_token: string | null;
    lease_until: string | null;
    result_evidence_ref: string | null;
    revision: string;
    created_at: string;
  };
  credit_operations: {
    id: string;
    consumer_id: string;
    payment_receipt_id: string | null;
    refund_case_id: string | null;
    adjustment_id: string | null;
    direction: string;
    currency_policy_id: string;
    currency: string;
    amount: string;
    native_amount_raw: string;
    verified_at: string | null;
    applied_evidence_ref: string | null;
  };
  funding_lots: {
    id: string;
    consumer_id: string;
    source_kind: string;
    source_ref: string;
    credit_operation_id: string | null;
    parent_lot_id: string | null;
    currency_policy_id: string;
    currency: string;
    funding_rule_id: string;
    initial_amount: string;
    consumed_amount: string;
    refund_reserved: string;
    refunded_amount: string;
    expired_amount: string;
    remaining_amount: string;
    refundable: boolean;
    earning_eligible: boolean;
    state: string;
    available_from: string | null;
    expires_at: string | null;
    revision: string;
  };
  ingestion_cursors: {
    id: string;
    instance_id: string;
    stream: string;
    partition_key: string;
    last_observed_position: import('@anygrok/domain').JsonValue;
    safe_position: import('@anygrok/domain').JsonValue | null;
    scan_upper_bound: import('@anygrok/domain').JsonValue | null;
    continuation: import('@anygrok/domain').JsonValue | null;
    source_retention_from: string | null;
    coverage_state: string;
    overlap_seconds: number;
    lease_token: string | null;
    lease_until: string | null;
    last_success_at: string | null;
    revision: string;
  };
  native_usage_sources: {
    id: string;
    instance_id: string;
    source_row_key: string;
    payload_digest: string;
    evidence_ref: string;
    native_request_id: string | null;
    native_api_key_id: string | null;
    native_user_id: string | null;
    native_account_id: string | null;
    raw_actual_cost: string | null;
    raw_total_cost: string | null;
    raw_metering: import('@anygrok/domain').JsonValue;
    occurred_at: string | null;
    fetched_at: string;
    source_contract_digest: string;
    observation_level: string;
  };
  logical_requests: {
    id: string;
    consumer_id: string;
    instance_id: string;
    native_request_id: string;
    native_api_key_id: string;
    price_policy_id: string | null;
    requested_model: string | null;
    execution_status: string;
    billing_status: string;
    metering_status: string;
    earning_eligibility: string;
    occurred_at: string | null;
  };
  request_attempt_evidence: {
    id: string;
    logical_request_id: string;
    instance_id: string;
    native_attempt_key: string;
    resource_id: string | null;
    binding_epoch: string | null;
    started_at: string | null;
    completed_at: string | null;
    outcome: string;
    evidence_ref: string;
  };
  debit_verifications: {
    id: string;
    consumer_id: string;
    instance_id: string;
    economic_debit_key: string;
    logical_request_id: string | null;
    source_id: string | null;
    decision: string;
    authority: string;
    native_debit_amount: string | null;
    currency_policy_id: string | null;
    raw_amount: string | null;
    proof_complete: boolean;
    source_to_debit_mapping_proof_ref: string | null;
    counter_proof_ref: string | null;
    coverage_proof_ref: string | null;
    evidence_ref: string;
    approved_by: string | null;
    verified_at: string | null;
  };
  billing_mirrors: {
    id: string;
    consumer_id: string;
    instance_id: string;
    economic_debit_key: string;
    logical_request_id: string | null;
    verification_id: string;
    currency_policy_id: string;
    currency: string;
    amount: string;
    raw_native_amount: string;
    state: string;
    allocation_state: string;
    debit_order_key: string | null;
    occurred_at: string | null;
    journal_id: string | null;
  };
  funding_allocations: {
    id: string;
    mirror_id: string;
    lot_id: string;
    allocation_rule_id: string;
    amount: string;
    allocation_version: number;
    order_key: string;
    created_at: string;
  };
  funding_allocation_adjustments: {
    id: string;
    original_allocation_id: string | null;
    mirror_id: string;
    lot_id: string;
    proposal_ref: string;
    correction_key: string;
    delta: string;
    approval_ref: string;
    evidence_ref: string;
    created_at: string;
  };
  ledger_accounts: {
    id: string;
    owner_kind: string;
    consumer_id: string | null;
    supplier_id: string | null;
    currency_policy_id: string;
    currency: string;
    code: string;
    normal_side: string;
    nonnegative_required: boolean;
    state: string;
  };
  ledger_balances: {
    account_id: string;
    balance: string;
    revision: string;
    updated_at: string;
  };
  journals: {
    id: string;
    business_key: string;
    payload_digest: string;
    kind: string;
    currency_policy_id: string;
    currency: string;
    state: string;
    source_type: string;
    source_id: string;
    verification_id: string | null;
    reverses_journal_id: string | null;
    evidence_ref: string;
    created_at: string;
    posted_at: string | null;
  };
  journal_lines: {
    journal_id: string;
    line_no: number;
    account_id: string;
    currency: string;
    side: string;
    amount: string;
    memo_code: string;
  };
  attributions: {
    id: string;
    mirror_id: string;
    contribution_key: string;
    attempt_evidence_id: string | null;
    resource_id: string;
    binding_epoch: string;
    supplier_id: string;
    weight: string;
    source_level: string;
    evidence_ref: string;
    state: string;
  };
  earning_lines: {
    id: string;
    attribution_id: string;
    mirror_id: string;
    contribution_key: string;
    supplier_id: string;
    currency_policy_id: string;
    currency: string;
    rule_id: string;
    paid_base: string;
    deductions: string;
    eligible_net: string;
    share_ratio: string;
    weight: string;
    amount: string;
    raw_calculation: string;
    eligibility: string;
    occurred_at: string | null;
    evidence_ref: string;
    accrual_journal_id: string | null;
  };
  financial_adjustments: {
    id: string;
    correction_key: string;
    reason_code: string;
    reason_evidence_ref: string;
    original_journal_id: string | null;
    original_earning_id: string | null;
    original_statement_id: string | null;
    original_payment_id: string | null;
    supplier_id: string | null;
    consumer_id: string | null;
    currency: string;
    delta: string;
    approval_ref: string | null;
    state: string;
    journal_id: string | null;
    created_at: string;
  };
  settlement_batches: {
    id: string;
    period_from: string;
    period_to: string;
    timezone: string;
    currency: string;
    policy_id: string;
    revision: number;
    state: string;
    watermark_snapshot: import('@anygrok/domain').JsonValue;
    coverage_digest: string;
    approved_by: string | null;
    approved_at: string | null;
  };
  settlement_statements: {
    id: string;
    batch_id: string;
    supplier_id: string;
    currency: string;
    gross: string;
    held: string;
    releasable: string;
    state: string;
    payload_digest: string;
    published_at: string | null;
  };
  settlement_lines: {
    id: string;
    statement_id: string;
    earning_id: string | null;
    adjustment_id: string | null;
    signed_amount: string;
    original_period_from: string;
    journal_id: string | null;
  };
  reserve_holds: {
    id: string;
    supplier_id: string;
    statement_id: string | null;
    currency: string;
    reason_key: string;
    policy_id: string;
    initial_amount: string;
    released_amount: string;
    earliest_review_at: string | null;
    conditions: import('@anygrok/domain').JsonValue;
    evidence_ref: string;
    journal_id: string;
  };
  reserve_releases: {
    id: string;
    hold_id: string;
    business_key: string;
    amount: string;
    approval_ref: string;
    journal_id: string;
    released_at: string;
  };
  payout_destination_versions: {
    id: string;
    supplier_id: string;
    version: number;
    instance_id: string;
    secret_ref_id: string;
    masked_label: string;
    beneficiary_digest: string;
    verification_evidence_ref: string;
    valid_from: string;
    retired_at: string | null;
  };
  withdrawal_orders: {
    id: string;
    supplier_id: string;
    quote_id: string;
    destination_version_id: string;
    idempotency_id: string;
    step_up_id: string;
    state: string;
    reserve_journal_id: string;
    resolution_journal_id: string | null;
    send_fence: string;
    revision: string;
    created_at: string;
  };
  withdrawal_approvals: {
    id: string;
    withdrawal_id: string;
    reviewer_id: string;
    approval_stage: string;
    decision: string;
    snapshot_digest: string;
    evidence_ref: string;
    reviewed_at: string;
  };
  payout_attempts: {
    id: string;
    withdrawal_id: string;
    instance_id: string;
    ordinal: number;
    merchant_payout_ref: string;
    payload_digest: string;
    send_fence: string;
    state: string;
    remote_effect: string;
    first_send_at: string | null;
    replay_deadline: string | null;
    lease_token: string | null;
    lease_until: string | null;
    evidence_ref: string | null;
    definitive_no_pay_evidence_ref: string | null;
  };
  payout_results: {
    id: string;
    attempt_id: string;
    instance_id: string;
    merchant_ref: string;
    provider_transaction_ref: string;
    result_kind: string;
    currency: string;
    net: string;
    confirmed_at: string;
    evidence_ref: string;
    journal_id: string | null;
  };
  refund_cases: {
    id: string;
    payment_order_id: string;
    consumer_id: string;
    business_key: string;
    kind: string;
    currency: string;
    amount: string;
    policy_id: string;
    state: string;
    drain_evidence_ref: string | null;
    reclaim_operation_id: string | null;
    reserve_journal_id: string | null;
    final_journal_id: string | null;
    revision: string;
    created_at: string;
  };
  refund_lot_reservations: {
    id: string;
    refund_case_id: string;
    lot_id: string;
    amount: string;
    state: string;
  };
  refund_attempts: {
    id: string;
    refund_case_id: string;
    instance_id: string;
    merchant_ref: string;
    provider_refund_ref: string | null;
    payload_digest: string;
    state: string;
    remote_effect: string;
    evidence_ref: string | null;
  };
  provider_disputes: {
    id: string;
    payment_order_id: string;
    instance_id: string;
    provider_dispute_ref: string;
    state: string;
    currency: string;
    amount: string;
    evidence_ref: string;
    adjustment_id: string | null;
  };
  inbox_events: {
    id: string;
    instance_id: string;
    source_event_key: string;
    payload_digest: string;
    topic: string;
    evidence_ref: string;
    state: string;
    received_at: string;
    processed_at: string | null;
  };
  outbox_events: {
    id: string;
    business_key: string;
    topic: string;
    aggregate_type: string;
    aggregate_id: string;
    aggregate_revision: string;
    payload: import('@anygrok/domain').JsonValue;
    payload_digest: string;
    state: string;
    available_at: string;
    lease_token: string | null;
    lease_until: string | null;
    deliveries: number;
    last_error_code: string | null;
    created_at: string;
    completed_at: string | null;
  };
  audit_events: {
    id: string;
    actor_user_id: string | null;
    actor_service_ref: string | null;
    action: string;
    subject_type: string;
    subject_id: string | null;
    correlation_id: string;
    reason_code: string | null;
    evidence_ref: string | null;
    payload_redacted: import('@anygrok/domain').JsonValue;
    previous_digest: string | null;
    event_digest: string;
    occurred_at: string;
  };
  risk_cases: {
    id: string;
    case_key: string;
    consumer_id: string | null;
    supplier_id: string | null;
    resource_id: string | null;
    mirror_id: string | null;
    reason_code: string;
    policy_id: string | null;
    state: string;
    affected_amount: string | null;
    currency: string | null;
    evidence_ref: string;
    assigned_to: string | null;
    created_at: string;
    resolved_at: string | null;
  };
  native_balance_snapshots: {
    id: string;
    instance_id: string;
    consumer_id: string;
    raw_balance: string;
    normalized_balance: string | null;
    raw_counters: import('@anygrok/domain').JsonValue;
    observed_at: string;
    fetched_at: string;
    evidence_ref: string;
    boundary_kind: string;
    drain_evidence_ref: string | null;
  };
  reconciliation_runs: {
    id: string;
    scope_key: string;
    from_at: string;
    to_at: string;
    state: string;
    source_watermarks: import('@anygrok/domain').JsonValue;
    coverage: import('@anygrok/domain').JsonValue;
    evidence_digest: string;
    started_at: string;
    finished_at: string | null;
  };
  reconciliation_differences: {
    id: string;
    run_id: string;
    difference_key: string;
    consumer_id: string | null;
    supplier_id: string | null;
    currency: string | null;
    expected: string | null;
    observed: string | null;
    delta: string | null;
    reason_code: string;
    state: string;
    evidence_ref: string;
    remediation_journal_id: string | null;
    resolution_evidence_ref: string | null;
  };
  source_scan_runs: {
    id: string;
    cursor_id: string;
    started_at: string;
    finished_at: string | null;
    requested_range: import('@anygrok/domain').JsonValue;
    page_count: number;
    row_count: string;
    continuation: import('@anygrok/domain').JsonValue | null;
    coverage: string;
    source_snapshot_ref: string | null;
    evidence_ref: string | null;
  };
  control_barriers: {
    id: string;
    business_key: string;
    consumer_id: string | null;
    resource_id: string | null;
    kind: string;
    state: string;
    native_operation_id: string | null;
    start_watermark: import('@anygrok/domain').JsonValue;
    final_watermark: import('@anygrok/domain').JsonValue | null;
    proof_ref: string | null;
    created_at: string;
    drained_at: string | null;
  };
}
export type NormalizedTable=keyof NormalizedRows;
export const normalizedColumns = {
  "integration_instances": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "environment",
        "type": "text",
        "required": true
      },
      {
        "name": "kind",
        "type": "text",
        "required": true
      },
      {
        "name": "instance_key",
        "type": "text",
        "required": true
      },
      {
        "name": "generation",
        "type": "bigint",
        "required": true
      },
      {
        "name": "contract_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "actor_scope_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "credential_version_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "status",
        "type": "text",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "policy_versions": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "kind",
        "type": "text",
        "required": true
      },
      {
        "name": "scope_key",
        "type": "text",
        "required": true
      },
      {
        "name": "version",
        "type": "integer",
        "required": true
      },
      {
        "name": "status",
        "type": "text",
        "required": true
      },
      {
        "name": "payload",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "approved_by",
        "type": "uuid",
        "required": false
      },
      {
        "name": "approved_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "valid_from",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "valid_to",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "currency_policies": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "native_unit",
        "type": "text",
        "required": true
      },
      {
        "name": "ledger_scale",
        "type": "smallint",
        "required": true
      },
      {
        "name": "native_scale",
        "type": "smallint",
        "required": true
      },
      {
        "name": "channel_scale",
        "type": "smallint",
        "required": true
      },
      {
        "name": "calculation_scale",
        "type": "smallint",
        "required": true
      },
      {
        "name": "rounding_mode",
        "type": "text",
        "required": true
      },
      {
        "name": "native_to_money",
        "type": "unit_rate",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "platform_users": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "status",
        "type": "text",
        "required": true
      },
      {
        "name": "display_name",
        "type": "text",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "closed_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "external_identities": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "environment",
        "type": "text",
        "required": true
      },
      {
        "name": "provider",
        "type": "text",
        "required": true
      },
      {
        "name": "stable_subject",
        "type": "text",
        "required": true
      },
      {
        "name": "verified_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "disabled_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "secret_refs": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "store",
        "type": "text",
        "required": true
      },
      {
        "name": "locator",
        "type": "text",
        "required": true
      },
      {
        "name": "version",
        "type": "text",
        "required": true
      },
      {
        "name": "purpose",
        "type": "text",
        "required": true
      },
      {
        "name": "access_domain",
        "type": "text",
        "required": true
      },
      {
        "name": "fingerprint",
        "type": "digest256",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "revoked_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "auth_sessions": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "token_hash",
        "type": "digest256",
        "required": true
      },
      {
        "name": "audience",
        "type": "text",
        "required": true
      },
      {
        "name": "auth_strength",
        "type": "text",
        "required": true
      },
      {
        "name": "expires_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "revoked_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "step_up_evidence": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "session_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "purpose",
        "type": "text",
        "required": true
      },
      {
        "name": "action_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "challenge_hash",
        "type": "digest256",
        "required": true
      },
      {
        "name": "verified_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "expires_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "consumed_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "consumer_accounts": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "status",
        "type": "text",
        "required": true
      },
      {
        "name": "consumption_gate",
        "type": "text",
        "required": true
      },
      {
        "name": "allocation_state",
        "type": "text",
        "required": true
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "supplier_profiles": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "beneficiary_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "beneficiary_fingerprint",
        "type": "digest256",
        "required": false
      },
      {
        "name": "contract_policy_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "status",
        "type": "text",
        "required": true
      },
      {
        "name": "verification_evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "related_beneficiary_links": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "status",
        "type": "text",
        "required": true
      },
      {
        "name": "valid_from",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "valid_to",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "feature_gates": {
    "cols": [
      {
        "name": "gate_key",
        "type": "text",
        "required": true
      },
      {
        "name": "scope_key",
        "type": "text",
        "required": true
      },
      {
        "name": "enabled",
        "type": "boolean",
        "required": true
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "approved_by",
        "type": "uuid",
        "required": false
      },
      {
        "name": "approved_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "gate_key",
      "scope_key"
    ]
  },
  "supply_resources": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "provider",
        "type": "text",
        "required": true
      },
      {
        "name": "economic_subject_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "team_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "product_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "current_epoch",
        "type": "bigint",
        "required": true
      },
      {
        "name": "lifecycle",
        "type": "text",
        "required": true
      },
      {
        "name": "sharing_state",
        "type": "text",
        "required": true
      },
      {
        "name": "health",
        "type": "text",
        "required": true
      },
      {
        "name": "risk_state",
        "type": "text",
        "required": true
      },
      {
        "name": "schedulability",
        "type": "text",
        "required": true
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "binding_epochs": {
    "cols": [
      {
        "name": "resource_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "epoch",
        "type": "bigint",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "ownership_version_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "share_rule_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "share_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consent_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consent_evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "paid_isolation",
        "type": "text",
        "required": true
      },
      {
        "name": "effective_from",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "approved_by",
        "type": "uuid",
        "required": false
      },
      {
        "name": "approval_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "snapshot_digest",
        "type": "digest256",
        "required": true
      }
    ],
    "keys": [
      "resource_id",
      "epoch"
    ]
  },
  "epoch_lifecycles": {
    "cols": [
      {
        "name": "resource_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "epoch",
        "type": "bigint",
        "required": true
      },
      {
        "name": "started_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "ended_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "stop_confirmed_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "drain_evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "closed_by",
        "type": "uuid",
        "required": false
      }
    ],
    "keys": [
      "resource_id",
      "epoch"
    ]
  },
  "gateway_mappings": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "object_type",
        "type": "text",
        "required": true
      },
      {
        "name": "external_id",
        "type": "text",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "binding_epoch",
        "type": "bigint",
        "required": false
      },
      {
        "name": "active",
        "type": "boolean",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "retired_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "api_key_refs": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "mapping_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "external_key_id",
        "type": "text",
        "required": false
      },
      {
        "name": "prefix",
        "type": "text",
        "required": false
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "secret_ref_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "native_group_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "revoked_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "operation_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "policy_evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "binding_evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "supply_authorization_sessions": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "state_hash",
        "type": "digest256",
        "required": true
      },
      {
        "name": "pkce_secret_ref",
        "type": "uuid",
        "required": false
      },
      {
        "name": "registered_client_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "redirect_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "requested_scope_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "expires_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "claimed_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "consumed_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "resource_credentials": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "binding_epoch",
        "type": "bigint",
        "required": true
      },
      {
        "name": "version",
        "type": "integer",
        "required": true
      },
      {
        "name": "secret_ref_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "issuer_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "audience_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "scope_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "expires_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "revoked_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "capacity_observations": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "source_key",
        "type": "text",
        "required": true
      },
      {
        "name": "classification",
        "type": "text",
        "required": true
      },
      {
        "name": "measurement_kind",
        "type": "text",
        "required": true
      },
      {
        "name": "quantity",
        "type": "numeric",
        "required": false
      },
      {
        "name": "unit",
        "type": "text",
        "required": false
      },
      {
        "name": "observed_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "fetched_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "coverage",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "api_idempotency": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "scope",
        "type": "text",
        "required": true
      },
      {
        "name": "actor_user_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "subject_key",
        "type": "text",
        "required": true
      },
      {
        "name": "idempotency_key",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "response_code",
        "type": "integer",
        "required": false
      },
      {
        "name": "response_redacted",
        "type": "jsonb",
        "required": false
      },
      {
        "name": "resource_type",
        "type": "text",
        "required": false
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "lease_token",
        "type": "uuid",
        "required": false
      },
      {
        "name": "lease_until",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "response_expires_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "financial_quotes": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "version",
        "type": "integer",
        "required": true
      },
      {
        "name": "purpose",
        "type": "text",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "gross",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "fee",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "tax",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "net",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "execution_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "destination_version_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "payload",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "issued_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "expires_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "payment_orders": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "quote_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "idempotency_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "merchant_order_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "receipt_status",
        "type": "text",
        "required": true
      },
      {
        "name": "fulfillment_status",
        "type": "text",
        "required": true
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "payment_attempts": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "order_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "ordinal",
        "type": "integer",
        "required": true
      },
      {
        "name": "merchant_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "provider_order_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "remote_effect",
        "type": "text",
        "required": true
      },
      {
        "name": "submitted_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "resolved_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "payment_receipts": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "attempt_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "merchant_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "provider_transaction_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "gross",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "confirmed_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "classification",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "native_operations": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "kind",
        "type": "text",
        "required": true
      },
      {
        "name": "business_key",
        "type": "text",
        "required": true
      },
      {
        "name": "actor_scope_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "credential_version_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "native_idempotency_key",
        "type": "text",
        "required": true
      },
      {
        "name": "route_contract_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_redacted",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "processing_disposition",
        "type": "text",
        "required": true
      },
      {
        "name": "remote_effect",
        "type": "text",
        "required": true
      },
      {
        "name": "query_intent_state",
        "type": "text",
        "required": true
      },
      {
        "name": "native_ttl_seconds",
        "type": "integer",
        "required": false
      },
      {
        "name": "first_send_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "replay_deadline",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "lease_token",
        "type": "uuid",
        "required": false
      },
      {
        "name": "lease_until",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "result_evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "credit_operations": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "payment_receipt_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "refund_case_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "adjustment_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "direction",
        "type": "text",
        "required": true
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "native_amount_raw",
        "type": "text",
        "required": true
      },
      {
        "name": "verified_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "applied_evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "funding_lots": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "source_kind",
        "type": "text",
        "required": true
      },
      {
        "name": "source_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "credit_operation_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "parent_lot_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "funding_rule_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "initial_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "consumed_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "refund_reserved",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "refunded_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "expired_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "remaining_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "refundable",
        "type": "boolean",
        "required": true
      },
      {
        "name": "earning_eligible",
        "type": "boolean",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "available_from",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "expires_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "ingestion_cursors": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "stream",
        "type": "text",
        "required": true
      },
      {
        "name": "partition_key",
        "type": "text",
        "required": true
      },
      {
        "name": "last_observed_position",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "safe_position",
        "type": "jsonb",
        "required": false
      },
      {
        "name": "scan_upper_bound",
        "type": "jsonb",
        "required": false
      },
      {
        "name": "continuation",
        "type": "jsonb",
        "required": false
      },
      {
        "name": "source_retention_from",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "coverage_state",
        "type": "text",
        "required": true
      },
      {
        "name": "overlap_seconds",
        "type": "integer",
        "required": true
      },
      {
        "name": "lease_token",
        "type": "uuid",
        "required": false
      },
      {
        "name": "lease_until",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "last_success_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "native_usage_sources": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "source_row_key",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "native_request_id",
        "type": "text",
        "required": false
      },
      {
        "name": "native_api_key_id",
        "type": "text",
        "required": false
      },
      {
        "name": "native_user_id",
        "type": "text",
        "required": false
      },
      {
        "name": "native_account_id",
        "type": "text",
        "required": false
      },
      {
        "name": "raw_actual_cost",
        "type": "text",
        "required": false
      },
      {
        "name": "raw_total_cost",
        "type": "text",
        "required": false
      },
      {
        "name": "raw_metering",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "occurred_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "fetched_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "source_contract_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "observation_level",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "logical_requests": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "native_request_id",
        "type": "text",
        "required": true
      },
      {
        "name": "native_api_key_id",
        "type": "text",
        "required": true
      },
      {
        "name": "price_policy_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "requested_model",
        "type": "text",
        "required": false
      },
      {
        "name": "execution_status",
        "type": "text",
        "required": true
      },
      {
        "name": "billing_status",
        "type": "text",
        "required": true
      },
      {
        "name": "metering_status",
        "type": "text",
        "required": true
      },
      {
        "name": "earning_eligibility",
        "type": "text",
        "required": true
      },
      {
        "name": "occurred_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "request_attempt_evidence": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "logical_request_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "native_attempt_key",
        "type": "text",
        "required": true
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "binding_epoch",
        "type": "bigint",
        "required": false
      },
      {
        "name": "started_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "completed_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "outcome",
        "type": "text",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "debit_verifications": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "economic_debit_key",
        "type": "text",
        "required": true
      },
      {
        "name": "logical_request_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "source_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "decision",
        "type": "text",
        "required": true
      },
      {
        "name": "authority",
        "type": "text",
        "required": true
      },
      {
        "name": "native_debit_amount",
        "type": "nonnegative_amount",
        "required": false
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "raw_amount",
        "type": "text",
        "required": false
      },
      {
        "name": "proof_complete",
        "type": "boolean",
        "required": true
      },
      {
        "name": "source_to_debit_mapping_proof_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "counter_proof_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "coverage_proof_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "approved_by",
        "type": "uuid",
        "required": false
      },
      {
        "name": "verified_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "billing_mirrors": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "economic_debit_key",
        "type": "text",
        "required": true
      },
      {
        "name": "logical_request_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "verification_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "raw_native_amount",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "allocation_state",
        "type": "text",
        "required": true
      },
      {
        "name": "debit_order_key",
        "type": "text",
        "required": false
      },
      {
        "name": "occurred_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "funding_allocations": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "mirror_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "lot_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "allocation_rule_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "allocation_version",
        "type": "integer",
        "required": true
      },
      {
        "name": "order_key",
        "type": "text",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "funding_allocation_adjustments": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "original_allocation_id",
        "type": "uuid",
        "required": false
      },
      {"name":"mirror_id","type":"uuid","required":true},
      {"name":"lot_id","type":"uuid","required":true},
      {"name":"proposal_ref","type":"text","required":true
      },
      {
        "name": "correction_key",
        "type": "text",
        "required": true
      },
      {
        "name": "delta",
        "type": "amount",
        "required": true
      },
      {
        "name": "approval_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "ledger_accounts": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "owner_kind",
        "type": "text",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "code",
        "type": "text",
        "required": true
      },
      {
        "name": "normal_side",
        "type": "text",
        "required": true
      },
      {
        "name": "nonnegative_required",
        "type": "boolean",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "ledger_balances": {
    "cols": [
      {
        "name": "account_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "balance",
        "type": "amount",
        "required": true
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "updated_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "account_id"
    ]
  },
  "journals": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "business_key",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "kind",
        "type": "text",
        "required": true
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "source_type",
        "type": "text",
        "required": true
      },
      {
        "name": "source_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "verification_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "reverses_journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "posted_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "journal_lines": {
    "cols": [
      {
        "name": "journal_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "line_no",
        "type": "integer",
        "required": true
      },
      {
        "name": "account_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "side",
        "type": "text",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "memo_code",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "journal_id",
      "line_no"
    ]
  },
  "attributions": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "mirror_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "contribution_key",
        "type": "text",
        "required": true
      },
      {
        "name": "attempt_evidence_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "binding_epoch",
        "type": "bigint",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "weight",
        "type": "fraction",
        "required": true
      },
      {
        "name": "source_level",
        "type": "text",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "earning_lines": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "attribution_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "mirror_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "contribution_key",
        "type": "text",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency_policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "rule_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "paid_base",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "deductions",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "eligible_net",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "share_ratio",
        "type": "fraction",
        "required": true
      },
      {
        "name": "weight",
        "type": "fraction",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "raw_calculation",
        "type": "numeric",
        "required": true
      },
      {
        "name": "eligibility",
        "type": "text",
        "required": true
      },
      {
        "name": "occurred_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "accrual_journal_id",
        "type": "uuid",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "financial_adjustments": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "correction_key",
        "type": "text",
        "required": true
      },
      {
        "name": "reason_code",
        "type": "text",
        "required": true
      },
      {
        "name": "reason_evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "original_journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "original_earning_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "original_statement_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "original_payment_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "delta",
        "type": "amount",
        "required": true
      },
      {
        "name": "approval_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "settlement_batches": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "period_from",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "period_to",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "timezone",
        "type": "text",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "revision",
        "type": "integer",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "watermark_snapshot",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "coverage_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "approved_by",
        "type": "uuid",
        "required": false
      },
      {
        "name": "approved_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "settlement_statements": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "batch_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "gross",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "held",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "releasable",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "published_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "settlement_lines": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "statement_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "earning_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "adjustment_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "signed_amount",
        "type": "amount",
        "required": true
      },
      {
        "name": "original_period_from",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "reserve_holds": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "statement_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "reason_key",
        "type": "text",
        "required": true
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "initial_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "released_amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "earliest_review_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "conditions",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "reserve_releases": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "hold_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "business_key",
        "type": "text",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "approval_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "released_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "payout_destination_versions": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "version",
        "type": "integer",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "secret_ref_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "masked_label",
        "type": "text",
        "required": true
      },
      {
        "name": "beneficiary_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "verification_evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "valid_from",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "retired_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "withdrawal_orders": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "quote_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "destination_version_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "idempotency_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "step_up_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "reserve_journal_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "resolution_journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "send_fence",
        "type": "bigint",
        "required": true
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "withdrawal_approvals": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "withdrawal_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "reviewer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "approval_stage",
        "type": "text",
        "required": true
      },
      {
        "name": "decision",
        "type": "text",
        "required": true
      },
      {
        "name": "snapshot_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "reviewed_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "payout_attempts": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "withdrawal_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "ordinal",
        "type": "integer",
        "required": true
      },
      {
        "name": "merchant_payout_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "send_fence",
        "type": "bigint",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "remote_effect",
        "type": "text",
        "required": true
      },
      {
        "name": "first_send_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "replay_deadline",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "lease_token",
        "type": "uuid",
        "required": false
      },
      {
        "name": "lease_until",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "definitive_no_pay_evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "payout_results": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "attempt_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "merchant_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "provider_transaction_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "result_kind",
        "type": "text",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "net",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "confirmed_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "journal_id",
        "type": "uuid",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "refund_cases": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "payment_order_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "business_key",
        "type": "text",
        "required": true
      },
      {
        "name": "kind",
        "type": "text",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "drain_evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "reclaim_operation_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "reserve_journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "final_journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "refund_lot_reservations": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "refund_case_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "lot_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "refund_attempts": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "refund_case_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "merchant_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "provider_refund_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "remote_effect",
        "type": "text",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "provider_disputes": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "payment_order_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "provider_dispute_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "currency",
        "type": "text",
        "required": true
      },
      {
        "name": "amount",
        "type": "nonnegative_amount",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "adjustment_id",
        "type": "uuid",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "inbox_events": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "source_event_key",
        "type": "text",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "topic",
        "type": "text",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "received_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "processed_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "outbox_events": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "business_key",
        "type": "text",
        "required": true
      },
      {
        "name": "topic",
        "type": "text",
        "required": true
      },
      {
        "name": "aggregate_type",
        "type": "text",
        "required": true
      },
      {
        "name": "aggregate_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "aggregate_revision",
        "type": "bigint",
        "required": true
      },
      {
        "name": "payload",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "payload_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "available_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "lease_token",
        "type": "uuid",
        "required": false
      },
      {
        "name": "lease_until",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "deliveries",
        "type": "integer",
        "required": true
      },
      {
        "name": "last_error_code",
        "type": "text",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "completed_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "audit_events": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "actor_user_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "actor_service_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "action",
        "type": "text",
        "required": true
      },
      {
        "name": "subject_type",
        "type": "text",
        "required": true
      },
      {
        "name": "subject_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "correlation_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "reason_code",
        "type": "text",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "payload_redacted",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "previous_digest",
        "type": "digest256",
        "required": false
      },
      {
        "name": "event_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "occurred_at",
        "type": "timestamptz",
        "required": true
      }
    ],
    "keys": [
      "id"
    ]
  },
  "risk_cases": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "case_key",
        "type": "text",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "mirror_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "reason_code",
        "type": "text",
        "required": true
      },
      {
        "name": "policy_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "affected_amount",
        "type": "nonnegative_amount",
        "required": false
      },
      {
        "name": "currency",
        "type": "text",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "assigned_to",
        "type": "uuid",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "resolved_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "native_balance_snapshots": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "instance_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "raw_balance",
        "type": "text",
        "required": true
      },
      {
        "name": "normalized_balance",
        "type": "amount",
        "required": false
      },
      {
        "name": "raw_counters",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "observed_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "fetched_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "boundary_kind",
        "type": "text",
        "required": true
      },
      {
        "name": "drain_evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "reconciliation_runs": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "scope_key",
        "type": "text",
        "required": true
      },
      {
        "name": "from_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "to_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "source_watermarks",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "coverage",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "evidence_digest",
        "type": "digest256",
        "required": true
      },
      {
        "name": "started_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "finished_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "reconciliation_differences": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "run_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "difference_key",
        "type": "text",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "supplier_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "currency",
        "type": "text",
        "required": false
      },
      {
        "name": "expected",
        "type": "amount",
        "required": false
      },
      {
        "name": "observed",
        "type": "amount",
        "required": false
      },
      {
        "name": "delta",
        "type": "amount",
        "required": false
      },
      {
        "name": "reason_code",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": true
      },
      {
        "name": "remediation_journal_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "resolution_evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "source_scan_runs": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "cursor_id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "started_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "finished_at",
        "type": "timestamptz",
        "required": false
      },
      {
        "name": "requested_range",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "page_count",
        "type": "integer",
        "required": true
      },
      {
        "name": "row_count",
        "type": "bigint",
        "required": true
      },
      {
        "name": "continuation",
        "type": "jsonb",
        "required": false
      },
      {
        "name": "coverage",
        "type": "text",
        "required": true
      },
      {
        "name": "source_snapshot_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "evidence_ref",
        "type": "text",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  },
  "control_barriers": {
    "cols": [
      {
        "name": "id",
        "type": "uuid",
        "required": true
      },
      {
        "name": "business_key",
        "type": "text",
        "required": true
      },
      {
        "name": "consumer_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "resource_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "kind",
        "type": "text",
        "required": true
      },
      {
        "name": "state",
        "type": "text",
        "required": true
      },
      {
        "name": "native_operation_id",
        "type": "uuid",
        "required": false
      },
      {
        "name": "start_watermark",
        "type": "jsonb",
        "required": true
      },
      {
        "name": "final_watermark",
        "type": "jsonb",
        "required": false
      },
      {
        "name": "proof_ref",
        "type": "text",
        "required": false
      },
      {
        "name": "created_at",
        "type": "timestamptz",
        "required": true
      },
      {
        "name": "drained_at",
        "type": "timestamptz",
        "required": false
      }
    ],
    "keys": [
      "id"
    ]
  }
} as const;
export type NormalizedChange = { [T in NormalizedTable]: {table:T;row:NormalizedRows[T];sourceEvidenceIds:string[]} }[NormalizedTable];
