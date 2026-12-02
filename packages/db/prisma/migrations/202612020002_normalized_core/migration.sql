BEGIN;
-- AnyGrok v0.5 executable normalized consistency schema. Business DB only.
-- Derived from v0.3 contract. Migrate after DBA review, never through runtime.
-- 仅设计工件；未部署、未执行、不是已运行 migration。禁止向 Sub2API 库执行。
-- 本稿 66 张业务核心表；只覆盖身份、供给、财务、证据与恢复，不覆盖每个页面。
-- Prisma 6 需显式保留 DOMAIN、partial index、EXCLUDE、权限与函数；不能 db push 抹掉。
-- 仅 AnyGrok schema；无 native DB 写/读依赖、CDC、trigger、hook、native outbox。
-- currency/scale/ratio/等待期等商业参数不含种子默认值；缺批准配置则 fail closed。
-- 金额 DOMAIN 故意不声明 NUMERIC(p,s)：PG typmod 会在 CHECK 前静默四舍五入。
-- 以无 typmod NUMERIC + precision/scale CHECK 拒绝超精度，相当于不自动舍入的 (38,12)。
CREATE SCHEMA IF NOT EXISTS anygrok_business;
SET search_path = anygrok_business, pg_catalog;
-- btree_gist 仅供本地所有权区间排斥；须获批安装，绝非要求更改内核数据库。
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='btree_gist' AND n.nspname='public') THEN RAISE EXCEPTION 'btree_gist in public must be provisioned by an explicitly authorized database administrator'; END IF; END $$;
CREATE DOMAIN amount AS numeric
  CHECK (VALUE::text NOT IN ('NaN','Infinity','-Infinity')
    AND scale(VALUE) <= 12 AND abs(VALUE) < 100000000000000000000000000);
CREATE DOMAIN nonnegative_amount AS amount CHECK (VALUE >= 0);
CREATE DOMAIN unit_rate AS numeric
  CHECK (VALUE::text NOT IN ('NaN','Infinity','-Infinity')
    AND scale(VALUE) <= 18 AND VALUE >= 0 AND VALUE < 1000000000000000000);
CREATE DOMAIN fraction AS unit_rate CHECK (VALUE <= 1);
CREATE DOMAIN digest256 AS text CHECK (VALUE ~ '^[a-f0-9]{64}$');

-- 01：实例世代必须重建时另建，外部数字 ID 一律 text，不经 JS Number。
CREATE TABLE integration_instances (
 id uuid PRIMARY KEY, environment text NOT NULL, kind text NOT NULL CHECK (kind IN ('native','payment','payout')),
 instance_key text NOT NULL, generation bigint NOT NULL CHECK (generation > 0),
 contract_digest digest256 NOT NULL, actor_scope_ref text, credential_version_ref text,
 status text NOT NULL CHECK (status IN ('disabled','verified','degraded')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(environment,kind,instance_key,generation)
);
-- 02：payload 经 JSON Schema 校验；approved 后不可变，修订新行。无自动 approved 默认。
CREATE TABLE policy_versions (
 id uuid PRIMARY KEY, kind text NOT NULL, scope_key text NOT NULL, version integer NOT NULL CHECK (version>0),
 status text NOT NULL CHECK (status IN ('draft','approved','retired')),
 payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'), payload_digest digest256 NOT NULL,
 approved_by uuid, approved_at timestamptz, valid_from timestamptz NOT NULL, valid_to timestamptz,
 CHECK (valid_to IS NULL OR valid_to>valid_from),
 CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
 UNIQUE(kind,scope_key,version)
);
-- 03：currency 为已批准平台收款符号，不默认 USD/CNY；native_unit遵循原生名义单位。
-- 1:1是获批商品报价到native服务购买力映射，不把原生钱包单位改成任意法币。
CREATE TABLE currency_policies (
 id uuid PRIMARY KEY REFERENCES policy_versions(id) ON DELETE RESTRICT,
 currency text NOT NULL CHECK (currency ~ '^[A-Z][A-Z0-9_]{2,15}$'),
 native_unit text NOT NULL, ledger_scale smallint NOT NULL CHECK (ledger_scale BETWEEN 0 AND 12),
 native_scale smallint NOT NULL CHECK (native_scale BETWEEN 0 AND 12),
 channel_scale smallint NOT NULL CHECK (channel_scale BETWEEN 0 AND 12),
 calculation_scale smallint NOT NULL CHECK (calculation_scale BETWEEN 0 AND 18),
 rounding_mode text NOT NULL, native_to_money unit_rate NOT NULL CHECK (native_to_money>0),
 CHECK (channel_scale<=ledger_scale), UNIQUE(id,currency)
);
-- 04
CREATE TABLE platform_users (
 id uuid PRIMARY KEY, status text NOT NULL CHECK (status IN ('active','restricted','closed')),
 display_name text, revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0),
 created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz
);
ALTER TABLE policy_versions ADD CONSTRAINT policy_approver_fk FOREIGN KEY(approved_by)
 REFERENCES platform_users(id) ON DELETE RESTRICT;
-- 05
CREATE TABLE external_identities (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
 environment text NOT NULL, provider text NOT NULL, stable_subject text NOT NULL,
 verified_at timestamptz NOT NULL, disabled_at timestamptz,
 UNIQUE(environment,provider,stable_subject)
);
CREATE INDEX identities_user_idx ON external_identities(user_id);
-- 06：无秘密正文，仅受限 secret-store/native 引用。locator 不允许包含 access token。
CREATE TABLE secret_refs (
 id uuid PRIMARY KEY, store text NOT NULL CHECK(store IN ('kms_store','native','provider_vault')),
 locator text NOT NULL, version text NOT NULL, purpose text NOT NULL, access_domain text NOT NULL,
 fingerprint digest256, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 UNIQUE(store,locator,version)
);
-- 07
CREATE TABLE auth_sessions (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
 token_hash digest256 NOT NULL UNIQUE, audience text NOT NULL CHECK(audience IN ('app','ops')),
 auth_strength text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(expires_at>created_at)
);
CREATE INDEX sessions_user_expiry_idx ON auth_sessions(user_id,expires_at);
-- 08：challenge 单次消费与敏感动作 digest 绑定。
CREATE TABLE step_up_evidence (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE RESTRICT,
 user_id uuid NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
 purpose text NOT NULL, action_digest digest256 NOT NULL, challenge_hash digest256 NOT NULL UNIQUE,
 verified_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, consumed_at timestamptz,
 CHECK(expires_at>verified_at)
);
-- 09：本稿只实现个人主体；消费锁根，不在模型请求热路径使用。
CREATE TABLE consumer_accounts (
 id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE REFERENCES platform_users(id) ON DELETE RESTRICT,
 currency_policy_id uuid NOT NULL REFERENCES currency_policies(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN ('provisioning','ready','sync_failed','result_unknown','restricted','closed_for_new_business')),
 consumption_gate text NOT NULL CHECK(consumption_gate IN ('open','stop_requested','stopped','draining','manual_hold')),
 allocation_state text NOT NULL CHECK(allocation_state IN ('ready','held','rebuilding')),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0), created_at timestamptz NOT NULL DEFAULT now()
);
-- 10
CREATE TABLE supplier_profiles (
 id uuid PRIMARY KEY, user_id uuid NOT NULL UNIQUE REFERENCES platform_users(id) ON DELETE RESTRICT,
 beneficiary_ref text, beneficiary_fingerprint digest256,
 contract_policy_id uuid REFERENCES policy_versions(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK(status IN ('pending','allowed','suspended','closed')),
 CHECK(status<>'allowed' OR (beneficiary_ref IS NOT NULL AND beneficiary_fingerprint IS NOT NULL AND verification_evidence_ref IS NOT NULL)),
 verification_evidence_ref text, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suppliers_beneficiary_idx ON supplier_profiles(beneficiary_fingerprint);
-- 11
CREATE TABLE related_beneficiary_links (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT, evidence_ref text NOT NULL,
 status text NOT NULL CHECK(status IN ('suspected','confirmed','cleared')), valid_from timestamptz NOT NULL,
 valid_to timestamptz, CHECK(valid_to IS NULL OR valid_to>valid_from)
);
CREATE UNIQUE INDEX related_current_uq ON related_beneficiary_links(consumer_id,supplier_id) WHERE valid_to IS NULL;
-- 12：平台 feature 证据快照，不是 native capability 的自动扩展。
CREATE TABLE feature_gates (
 gate_key text NOT NULL, scope_key text NOT NULL, enabled boolean NOT NULL DEFAULT false,
 policy_id uuid REFERENCES policy_versions(id) ON DELETE RESTRICT, evidence_ref text,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0), approved_by uuid REFERENCES platform_users(id) ON DELETE RESTRICT,
 approved_at timestamptz, PRIMARY KEY(gate_key,scope_key),
 CHECK(NOT enabled OR (policy_id IS NOT NULL AND evidence_ref IS NOT NULL AND approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
-- 13
CREATE TABLE supply_resources (
 id uuid PRIMARY KEY, provider text NOT NULL, economic_subject_ref text NOT NULL,
 team_ref text NOT NULL, product_ref text NOT NULL, current_epoch bigint NOT NULL CHECK(current_epoch>0),
 lifecycle text NOT NULL CHECK(lifecycle IN ('quarantined','pending_review','active','revoking','revoked','rejected')),
 sharing_state text NOT NULL CHECK(sharing_state IN ('enabled','pause_requested','paused','resume_requested')),
 health text NOT NULL CHECK(health IN ('unknown','healthy','rate_limited','quota_exhausted','reauth_required','upstream_error')),
 risk_state text NOT NULL CHECK(risk_state IN ('pending','allowed','suspended','rejected')),
 schedulability text NOT NULL CHECK(schedulability IN ('blocked','enabling','enabled','disabling')),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider,economic_subject_ref,team_ref,product_ref)
);
-- 14：快照仅 INSERT；同 epoch 不可改 owner/rule。区间结束由 epoch_lifecycles 单次关闭。
CREATE TABLE binding_epochs (
 resource_id uuid NOT NULL REFERENCES supply_resources(id) ON DELETE RESTRICT,
 epoch bigint NOT NULL CHECK(epoch>0), supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 ownership_version_id uuid NOT NULL UNIQUE, share_rule_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 share_policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 consent_policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT, consent_evidence_ref text NOT NULL,
 paid_isolation text NOT NULL CHECK(paid_isolation IN ('unverified','included_only_verified','failed')),
 effective_from timestamptz NOT NULL, approved_by uuid REFERENCES platform_users(id) ON DELETE RESTRICT,
 approval_ref text, snapshot_digest digest256 NOT NULL,
 PRIMARY KEY(resource_id,epoch), UNIQUE(resource_id,epoch,supplier_id)
);
ALTER TABLE supply_resources ADD CONSTRAINT resource_current_epoch_fk
 FOREIGN KEY(id,current_epoch) REFERENCES binding_epochs(resource_id,epoch) DEFERRABLE INITIALLY DEFERRED;
-- 15：半开区间；只有 stop+drain 证明后允许设置一次 ended_at，不改 binding 快照。
CREATE TABLE epoch_lifecycles (
 resource_id uuid NOT NULL, epoch bigint NOT NULL, started_at timestamptz NOT NULL, ended_at timestamptz,
 stop_confirmed_at timestamptz, drain_evidence_ref text, closed_by uuid REFERENCES platform_users(id) ON DELETE RESTRICT,
 PRIMARY KEY(resource_id,epoch), FOREIGN KEY(resource_id,epoch) REFERENCES binding_epochs(resource_id,epoch) ON DELETE RESTRICT,
 CHECK(ended_at IS NULL OR (ended_at>started_at AND stop_confirmed_at IS NOT NULL AND drain_evidence_ref IS NOT NULL AND closed_by IS NOT NULL)),
 EXCLUDE USING gist (resource_id public.gist_uuid_ops WITH =, tstzrange(started_at,ended_at,'[)') WITH &&)
);
-- 16：CHECK 明确映射对象类型；禁止跨实例、世代复用 native ID。
CREATE TABLE gateway_mappings (
 id uuid PRIMARY KEY, instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 object_type text NOT NULL CHECK(object_type IN ('user','account')),
 external_id text NOT NULL, consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 resource_id uuid, binding_epoch bigint, active boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), retired_at timestamptz,
 FOREIGN KEY(resource_id,binding_epoch) REFERENCES binding_epochs(resource_id,epoch) ON DELETE RESTRICT,
 CHECK((object_type='user' AND consumer_id IS NOT NULL AND resource_id IS NULL AND binding_epoch IS NULL)
    OR (object_type='account' AND consumer_id IS NULL AND resource_id IS NOT NULL AND binding_epoch IS NOT NULL)),
 CHECK(active=(retired_at IS NULL)), UNIQUE(instance_id,object_type,external_id), UNIQUE(id,consumer_id)
);
CREATE UNIQUE INDEX mapping_consumer_active_uq ON gateway_mappings(consumer_id) WHERE active AND object_type='user';
CREATE UNIQUE INDEX mapping_epoch_active_uq ON gateway_mappings(resource_id,binding_epoch) WHERE active AND object_type='account';
-- 17：明文 API Key 仅创建时必要响应；DB/队列只存 refs 与允许前缀。
CREATE TABLE api_key_refs (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 mapping_id uuid NOT NULL, external_key_id text NOT NULL, prefix text NOT NULL, policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 secret_ref_id uuid REFERENCES secret_refs(id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN ('requested','creating','active','disable_requested','disabled','expired','revoked','result_unknown','failed')),
 native_group_ref text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 FOREIGN KEY(mapping_id,consumer_id) REFERENCES gateway_mappings(id,consumer_id) ON DELETE RESTRICT,
 UNIQUE(mapping_id,external_key_id)
);
-- 18
CREATE TABLE supply_authorization_sessions (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
 resource_id uuid REFERENCES supply_resources(id) ON DELETE RESTRICT, state_hash digest256 NOT NULL UNIQUE,
 pkce_secret_ref uuid REFERENCES secret_refs(id) ON DELETE RESTRICT, registered_client_ref text NOT NULL,
 redirect_ref text NOT NULL, requested_scope_digest digest256 NOT NULL, expires_at timestamptz NOT NULL,
 state text NOT NULL CHECK(state IN ('requested','auth_url_ready','awaiting_authorization','exchanging','authorized_quarantined','consumed','denied','expired','cancelled','result_unknown')),
 claimed_at timestamptz, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), CHECK(expires_at>created_at)
);
-- 19
CREATE TABLE resource_credentials (
 id uuid PRIMARY KEY, resource_id uuid NOT NULL, binding_epoch bigint NOT NULL,
 version integer NOT NULL CHECK(version>0), secret_ref_id uuid NOT NULL REFERENCES secret_refs(id) ON DELETE RESTRICT,
 issuer_ref text NOT NULL, audience_ref text, scope_digest digest256 NOT NULL,
 expires_at timestamptz, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(resource_id,binding_epoch) REFERENCES binding_epochs(resource_id,epoch) ON DELETE RESTRICT,
 UNIQUE(resource_id,version)
);
-- 20：仅观测，不是资产/可提现余额。
CREATE TABLE capacity_observations (
 id uuid PRIMARY KEY, resource_id uuid NOT NULL REFERENCES supply_resources(id) ON DELETE RESTRICT,
 source_key text NOT NULL, classification text NOT NULL CHECK(classification IN ('included','paid','unknown')),
 measurement_kind text NOT NULL CHECK(measurement_kind IN ('authoritative','local_estimate','unknown')),
 quantity numeric, unit text, observed_at timestamptz NOT NULL, fetched_at timestamptz NOT NULL,
 coverage jsonb NOT NULL, evidence_ref text NOT NULL, UNIQUE(resource_id,source_key,observed_at),
 CHECK(quantity IS NULL OR (quantity>=0 AND quantity::text NOT IN ('NaN','Infinity','-Infinity')))
);
-- 21：金融 API 幂等永久保留；expiry 仅响应缓存，不释放 key 唯一性。
CREATE TABLE api_idempotency (
 id uuid PRIMARY KEY, scope text NOT NULL, actor_user_id uuid NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
 subject_key text NOT NULL, idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 200),
 payload_digest digest256 NOT NULL, state text NOT NULL CHECK(state IN ('in_progress','completed','manual_hold')),
 response_code integer CHECK(response_code BETWEEN 100 AND 599), response_redacted jsonb,
 resource_type text, resource_id uuid, lease_token uuid, lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), response_expires_at timestamptz,
 UNIQUE(scope,actor_user_id,subject_key,idempotency_key)
);
-- 22：step-up、身份、金额引用皆快照；issued 后 UPDATE 金额被权限禁止。
CREATE TABLE financial_quotes (
 id uuid PRIMARY KEY, version integer NOT NULL CHECK(version>0),
 purpose text NOT NULL CHECK(purpose IN ('payment','withdrawal','refund')),
 consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 supplier_id uuid REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 currency_policy_id uuid NOT NULL, currency text NOT NULL,
 gross nonnegative_amount NOT NULL, fee nonnegative_amount NOT NULL, tax nonnegative_amount NOT NULL,
 net nonnegative_amount NOT NULL, execution_amount nonnegative_amount NOT NULL,
 destination_version_id uuid, policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 payload jsonb NOT NULL, payload_digest digest256 NOT NULL, issued_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 CHECK(num_nonnulls(consumer_id,supplier_id)=1), CHECK(gross=fee+tax+net), CHECK(expires_at>issued_at),
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT
);
-- 23
CREATE TABLE payment_orders (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 quote_id uuid NOT NULL UNIQUE REFERENCES financial_quotes(id) ON DELETE RESTRICT,
 idempotency_id uuid NOT NULL UNIQUE REFERENCES api_idempotency(id) ON DELETE RESTRICT,
 merchant_order_ref text NOT NULL UNIQUE,
 receipt_status text NOT NULL CHECK(receipt_status IN ('created','awaiting_confirmation','result_unknown','confirmed','definitively_unpaid_closed','exception')),
 fulfillment_status text NOT NULL CHECK(fulfillment_status IN ('not_started','credit_queued','credit_submitting','credit_unknown','credited','blocked')),
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_consumer_time_idx ON payment_orders(consumer_id,created_at DESC);
-- 24
CREATE TABLE payment_attempts (
 id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES payment_orders(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 ordinal integer NOT NULL CHECK(ordinal>0), merchant_ref text NOT NULL, provider_order_ref text,
 payload_digest digest256 NOT NULL, state text NOT NULL,
 remote_effect text NOT NULL CHECK(remote_effect IN ('not_sent','may_have_sent','verified')),
 submitted_at timestamptz, resolved_at timestamptz, evidence_ref text,
 UNIQUE(order_id,ordinal), UNIQUE(instance_id,merchant_ref)
);
-- 25：与 provider event ID 两套去重；第二笔实收亦保留，异常现金不丢弃。
CREATE TABLE payment_receipts (
 id uuid PRIMARY KEY, attempt_id uuid NOT NULL REFERENCES payment_attempts(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 merchant_ref text NOT NULL, provider_transaction_ref text NOT NULL,
 currency text NOT NULL, gross nonnegative_amount NOT NULL, confirmed_at timestamptz NOT NULL,
 evidence_ref text NOT NULL, journal_id uuid UNIQUE, classification text NOT NULL CHECK(classification IN ('expected','duplicate_payment','late_payment','conflict')),
 UNIQUE(instance_id,merchant_ref,provider_transaction_ref)
);
-- 26：send 与 query intent 分开；不隐含存在 queryCreditOperation native endpoint。
CREATE TABLE native_operations (
 id uuid PRIMARY KEY, instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 resource_id uuid REFERENCES supply_resources(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('provision_user','create_key','create_account','disable_consumer','disable_resource','set_groups','credit_add','credit_subtract','read_evidence')),
 business_key text NOT NULL UNIQUE, actor_scope_ref text NOT NULL, credential_version_ref text NOT NULL,
 native_idempotency_key text NOT NULL, route_contract_ref text NOT NULL, payload_redacted jsonb NOT NULL,
 payload_digest digest256 NOT NULL,
 state text NOT NULL CHECK(state IN ('queued','submitting','applied','result_unknown','definitively_not_applied','conflict_quarantined')),
 processing_disposition text NOT NULL CHECK(processing_disposition IN ('normal','manual_hold','blocked')),
 remote_effect text NOT NULL CHECK(remote_effect IN ('not_sent','may_have_sent','verified')),
 query_intent_state text NOT NULL CHECK(query_intent_state IN ('not_needed','pending','supported','unsupported','resolved')),
 native_ttl_seconds integer CHECK(native_ttl_seconds>0), first_send_at timestamptz, replay_deadline timestamptz,
 lease_token uuid, lease_until timestamptz, result_evidence_ref text, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(replay_deadline IS NULL OR replay_deadline>first_send_at)
);
CREATE INDEX native_ops_recovery_idx ON native_operations(state,lease_until);
-- 27
CREATE TABLE credit_operations (
 id uuid PRIMARY KEY REFERENCES native_operations(id) ON DELETE RESTRICT,
 consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 payment_receipt_id uuid UNIQUE REFERENCES payment_receipts(id) ON DELETE RESTRICT,
 refund_case_id uuid, adjustment_id uuid, direction text NOT NULL CHECK(direction IN ('add','subtract')),
 currency_policy_id uuid NOT NULL, currency text NOT NULL, amount nonnegative_amount NOT NULL CHECK(amount>0),
 native_amount_raw text NOT NULL, verified_at timestamptz, applied_evidence_ref text,
 CHECK(num_nonnulls(payment_receipt_id,refund_case_id,adjustment_id)=1),
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT
);
-- 28：qty 是批准执行/币种 1:1 单位；尚未核实native add也先建 pending lot，不能分配。
CREATE TABLE funding_lots (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 source_kind text NOT NULL CHECK(source_kind IN ('paid','bonus','compensation','subsidy','conversion')),
 source_ref text NOT NULL, credit_operation_id uuid UNIQUE REFERENCES credit_operations(id) ON DELETE RESTRICT,
 parent_lot_id uuid REFERENCES funding_lots(id) ON DELETE RESTRICT,
 currency_policy_id uuid NOT NULL, currency text NOT NULL, funding_rule_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 initial_amount nonnegative_amount NOT NULL CHECK(initial_amount>0),
 consumed_amount nonnegative_amount NOT NULL DEFAULT 0, refund_reserved nonnegative_amount NOT NULL DEFAULT 0,
 refunded_amount nonnegative_amount NOT NULL DEFAULT 0, expired_amount nonnegative_amount NOT NULL DEFAULT 0,
 remaining_amount nonnegative_amount NOT NULL, refundable boolean NOT NULL, earning_eligible boolean NOT NULL,
 state text NOT NULL CHECK(state IN ('pending_credit','active','held','closed')),
 available_from timestamptz, expires_at timestamptz, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 UNIQUE(consumer_id,source_kind,source_ref),
 CHECK(initial_amount=consumed_amount+refund_reserved+refunded_amount+expired_amount+remaining_amount),
 CHECK(source_kind='paid' OR NOT refundable),
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT
);
CREATE INDEX lots_allocate_idx ON funding_lots(consumer_id,state,available_from,id) WHERE remaining_amount>0;
-- 29：只读HTTP分页位置；scan complete 不是 billing complete。
CREATE TABLE ingestion_cursors (
 id uuid PRIMARY KEY, instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 stream text NOT NULL, partition_key text NOT NULL, last_observed_position jsonb NOT NULL,
 safe_position jsonb, scan_upper_bound jsonb, continuation jsonb, source_retention_from timestamptz,
 coverage_state text NOT NULL CHECK(coverage_state IN ('partial','scan_complete','gap','unavailable')),
 overlap_seconds integer NOT NULL CHECK(overlap_seconds>=0), lease_token uuid, lease_until timestamptz,
 last_success_at timestamptz, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0), UNIQUE(instance_id,stream,partition_key)
);
-- 30：原始 row immutable；更新原行同key异digest开case，不覆盖旧证据。
CREATE TABLE native_usage_sources (
 id uuid PRIMARY KEY, instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 source_row_key text NOT NULL, payload_digest digest256 NOT NULL, evidence_ref text NOT NULL,
 native_request_id text, native_api_key_id text, native_user_id text, native_account_id text,
 raw_actual_cost text, raw_total_cost text, raw_metering jsonb NOT NULL,
 occurred_at timestamptz, fetched_at timestamptz NOT NULL, source_contract_digest digest256 NOT NULL,
 observation_level text NOT NULL CHECK(observation_level IN ('source_only','provisional','reconciled','held')),
 UNIQUE(instance_id,source_row_key,payload_digest)
);
CREATE INDEX usage_source_key_idx ON native_usage_sources(instance_id,source_row_key);
CREATE INDEX usage_consumer_time_idx ON native_usage_sources(instance_id,native_user_id,occurred_at);
-- 31：非gateway热路径对象，只有稳定native request关联才可创建；不能伪造 accepted/attempt。
CREATE TABLE logical_requests (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 native_request_id text NOT NULL, native_api_key_id text NOT NULL,
 price_policy_id uuid REFERENCES policy_versions(id) ON DELETE RESTRICT, requested_model text,
 execution_status text NOT NULL, billing_status text NOT NULL CHECK(billing_status IN ('awaiting_debit_evidence','verified','mirrored','disputed')),
 metering_status text NOT NULL CHECK(metering_status IN ('complete','partial','estimated','unknown','conflicting')),
 earning_eligibility text NOT NULL CHECK(earning_eligibility IN ('not_applicable','evidence_pending','eligible','risk_held','excluded')),
 occurred_at timestamptz, UNIQUE(instance_id,native_request_id,native_api_key_id)
);
-- 32：仅存在真实稳定attempt ID时 INSERT；native首版可能零行，这是coverage gap而非无失败。
CREATE TABLE request_attempt_evidence (
 id uuid PRIMARY KEY, logical_request_id uuid NOT NULL REFERENCES logical_requests(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 native_attempt_key text NOT NULL, resource_id uuid, binding_epoch bigint,
 started_at timestamptz, completed_at timestamptz, outcome text NOT NULL, evidence_ref text NOT NULL,
 FOREIGN KEY(resource_id,binding_epoch) REFERENCES binding_epochs(resource_id,epoch) ON DELETE RESTRICT,
 CHECK(completed_at IS NULL OR started_at IS NULL OR completed_at>=started_at), UNIQUE(instance_id,native_attempt_key)
);
-- 33：受控 verifier 新增不可变判定。aggregate必要非充分；不能把HTTP200/usage row升级成receipt。
CREATE TABLE debit_verifications (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 economic_debit_key text NOT NULL, logical_request_id uuid REFERENCES logical_requests(id) ON DELETE RESTRICT,
 source_id uuid REFERENCES native_usage_sources(id) ON DELETE RESTRICT,
 decision text NOT NULL CHECK(decision IN ('candidate','held','verified','rejected')),
 authority text NOT NULL CHECK(authority IN ('usage_only','aggregate_reconciliation','verified_native_receipt','approved_evidence_bundle')),
 native_debit_amount nonnegative_amount, currency_policy_id uuid REFERENCES currency_policies(id) ON DELETE RESTRICT,
 raw_amount text, proof_complete boolean NOT NULL DEFAULT false,
 source_to_debit_mapping_proof_ref text, counter_proof_ref text, coverage_proof_ref text, evidence_ref text NOT NULL,
 approved_by uuid REFERENCES platform_users(id) ON DELETE RESTRICT, verified_at timestamptz,
 CHECK(decision<>'verified' OR (authority IN ('verified_native_receipt','approved_evidence_bundle')
   AND proof_complete AND native_debit_amount IS NOT NULL AND source_to_debit_mapping_proof_ref IS NOT NULL
   AND counter_proof_ref IS NOT NULL AND coverage_proof_ref IS NOT NULL AND verified_at IS NOT NULL)),
 UNIQUE(id,consumer_id)
);
CREATE INDEX verification_economic_idx ON debit_verifications(instance_id,economic_debit_key);
-- 34：一份经济效果；候选去重键为native(request_id,api_key_id)，source row仅传输去重。
CREATE TABLE billing_mirrors (
 id uuid PRIMARY KEY, consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 economic_debit_key text NOT NULL, logical_request_id uuid REFERENCES logical_requests(id) ON DELETE RESTRICT,
 verification_id uuid NOT NULL, currency_policy_id uuid NOT NULL, currency text NOT NULL,
 amount nonnegative_amount NOT NULL, raw_native_amount text NOT NULL,
 state text NOT NULL CHECK(state IN ('candidate','verified','posted','held')),
 allocation_state text NOT NULL CHECK(allocation_state IN ('unallocated','allocated','held')),
 debit_order_key text, occurred_at timestamptz, journal_id uuid UNIQUE,
 FOREIGN KEY(verification_id,consumer_id) REFERENCES debit_verifications(id,consumer_id) ON DELETE RESTRICT,
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT,
 CHECK(state<>'posted' OR journal_id IS NOT NULL), UNIQUE(instance_id,economic_debit_key), UNIQUE(id,consumer_id,currency)
);
CREATE INDEX mirrors_allocate_idx ON billing_mirrors(consumer_id,allocation_state,debit_order_key);
-- 35：正向分配 immutable；差额另建有符号修正，不能删除历史重配。
CREATE TABLE funding_allocations (
 id uuid PRIMARY KEY, mirror_id uuid NOT NULL REFERENCES billing_mirrors(id) ON DELETE RESTRICT,
 lot_id uuid NOT NULL REFERENCES funding_lots(id) ON DELETE RESTRICT, allocation_rule_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 amount nonnegative_amount NOT NULL CHECK(amount>0), allocation_version integer NOT NULL CHECK(allocation_version>0),
 order_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(mirror_id,lot_id,allocation_version)
);
CREATE INDEX allocations_lot_idx ON funding_allocations(lot_id);
-- 36
CREATE TABLE funding_allocation_adjustments (
 id uuid PRIMARY KEY, original_allocation_id uuid REFERENCES funding_allocations(id) ON DELETE RESTRICT,
 mirror_id uuid NOT NULL REFERENCES billing_mirrors(id) ON DELETE RESTRICT, lot_id uuid NOT NULL REFERENCES funding_lots(id) ON DELETE RESTRICT, proposal_ref text NOT NULL,
 CHECK(original_allocation_id IS NOT NULL OR delta>0),
 correction_key text NOT NULL UNIQUE, delta amount NOT NULL CHECK(delta<>0),
 approval_ref text NOT NULL, evidence_ref text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
-- 37：同一币种，normal_side下余额；无UUID polymorphic owner，明确两个受益主体外键。
CREATE TABLE ledger_accounts (
 id uuid PRIMARY KEY, owner_kind text NOT NULL CHECK(owner_kind IN ('platform','consumer','supplier')),
 consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 supplier_id uuid REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 currency_policy_id uuid NOT NULL, currency text NOT NULL,
 code text NOT NULL, normal_side text NOT NULL CHECK(normal_side IN ('debit','credit')),
 nonnegative_required boolean NOT NULL, state text NOT NULL CHECK(state IN ('open','closed')),
 CHECK((owner_kind='platform' AND num_nonnulls(consumer_id,supplier_id)=0)
   OR (owner_kind='consumer' AND consumer_id IS NOT NULL AND supplier_id IS NULL)
   OR (owner_kind='supplier' AND supplier_id IS NOT NULL AND consumer_id IS NULL)),
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT,
 UNIQUE NULLS NOT DISTINCT(owner_kind,consumer_id,supplier_id,currency,code), UNIQUE(id,currency)
);
-- 38：与journal同一事务更新；可全量重建，禁止独立补余额。
CREATE TABLE ledger_balances (
 account_id uuid PRIMARY KEY REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
 balance amount NOT NULL DEFAULT 0, revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
-- 39：一个journal只有一个currency，draft不能被当作财务事实。
CREATE TABLE journals (
 id uuid PRIMARY KEY, business_key text NOT NULL UNIQUE, payload_digest digest256 NOT NULL,
 kind text NOT NULL CHECK(kind IN ('cash_receipt','unapplied_cash','consumption_mirror','earning_accrual','settlement_transfer','hold_release','withdrawal_reserve','payout_success','withdrawal_release','refund_reserve','refund_success','adjustment')),
 currency_policy_id uuid NOT NULL, currency text NOT NULL, state text NOT NULL CHECK(state IN ('draft','posted')),
 source_type text NOT NULL, source_id uuid NOT NULL,
 verification_id uuid REFERENCES debit_verifications(id) ON DELETE RESTRICT,
 reverses_journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 evidence_ref text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), posted_at timestamptz,
 CHECK((state='posted')=(posted_at IS NOT NULL)),
 CHECK(kind<>'consumption_mirror' OR verification_id IS NOT NULL),
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT,
 UNIQUE(id,currency)
);
CREATE UNIQUE INDEX consumption_source_once_uq ON journals(source_id) WHERE kind='consumption_mirror';
CREATE UNIQUE INDEX consumption_verification_once_uq ON journals(verification_id) WHERE kind='consumption_mirror';
-- 40：无 trigger；行不可UPDATE/DELETE，draft修正删除仅专用builder角色且未posted。
CREATE TABLE journal_lines (
 journal_id uuid NOT NULL, line_no integer NOT NULL CHECK(line_no>0), account_id uuid NOT NULL,
 currency text NOT NULL, side text NOT NULL CHECK(side IN ('debit','credit')),
 amount nonnegative_amount NOT NULL CHECK(amount>0), memo_code text NOT NULL,
 PRIMARY KEY(journal_id,line_no),
 FOREIGN KEY(journal_id,currency) REFERENCES journals(id,currency) ON DELETE RESTRICT,
 FOREIGN KEY(account_id,currency) REFERENCES ledger_accounts(id,currency) ON DELETE RESTRICT
);
CREATE INDEX journal_lines_account_idx ON journal_lines(account_id,journal_id);
ALTER TABLE payment_receipts ADD CONSTRAINT receipt_journal_fk FOREIGN KEY(journal_id) REFERENCES journals(id) ON DELETE RESTRICT;
ALTER TABLE billing_mirrors ADD CONSTRAINT mirror_journal_fk FOREIGN KEY(journal_id) REFERENCES journals(id) ON DELETE RESTRICT;
-- 41：只引用已证实native实际账号/epoch；无attempt时不伪造，可有限来源等级且仍held。
CREATE TABLE attributions (
 id uuid PRIMARY KEY, mirror_id uuid NOT NULL REFERENCES billing_mirrors(id) ON DELETE RESTRICT,
 contribution_key text NOT NULL, attempt_evidence_id uuid REFERENCES request_attempt_evidence(id) ON DELETE RESTRICT,
 resource_id uuid NOT NULL, binding_epoch bigint NOT NULL, supplier_id uuid NOT NULL,
 weight fraction NOT NULL, source_level text NOT NULL CHECK(source_level IN ('source_account_only','verified_contribution')),
 evidence_ref text NOT NULL, state text NOT NULL CHECK(state IN ('candidate','verified','held','excluded')),
 FOREIGN KEY(resource_id,binding_epoch,supplier_id) REFERENCES binding_epochs(resource_id,epoch,supplier_id) ON DELETE RESTRICT,
 UNIQUE(mirror_id,contribution_key)
);
-- 42：同贡献/受益人只生成一次；规则改变不换键重发，走adjustment。
CREATE TABLE earning_lines (
 id uuid PRIMARY KEY, attribution_id uuid NOT NULL REFERENCES attributions(id) ON DELETE RESTRICT,
 mirror_id uuid NOT NULL REFERENCES billing_mirrors(id) ON DELETE RESTRICT,
 contribution_key text NOT NULL, supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 currency_policy_id uuid NOT NULL, currency text NOT NULL, rule_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 paid_base nonnegative_amount NOT NULL, deductions nonnegative_amount NOT NULL, eligible_net nonnegative_amount NOT NULL,
 share_ratio fraction NOT NULL, weight fraction NOT NULL, amount nonnegative_amount NOT NULL, raw_calculation numeric NOT NULL,
 CHECK(raw_calculation::text NOT IN ('NaN','Infinity','-Infinity') AND raw_calculation>=0
   AND scale(raw_calculation)<=18 AND raw_calculation<100000000000000000000000000),
 eligibility text NOT NULL CHECK(eligibility IN ('estimated','evidence_pending','eligible','risk_held','excluded')),
 occurred_at timestamptz, evidence_ref text NOT NULL, accrual_journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 CHECK(paid_base=deductions+eligible_net), CHECK(amount<=eligible_net),
 CHECK(eligibility<>'eligible' OR amount=0 OR accrual_journal_id IS NOT NULL),
 FOREIGN KEY(currency_policy_id,currency) REFERENCES currency_policies(id,currency) ON DELETE RESTRICT,
 UNIQUE(mirror_id,contribution_key,supplier_id)
);
CREATE INDEX earnings_supplier_time_idx ON earning_lines(supplier_id,currency,occurred_at);
-- 43：金额是有符号差额；posted后不可变；不得无权扣无关资金。
CREATE TABLE financial_adjustments (
 id uuid PRIMARY KEY, correction_key text NOT NULL UNIQUE, reason_code text NOT NULL, reason_evidence_ref text NOT NULL,
 original_journal_id uuid REFERENCES journals(id) ON DELETE RESTRICT,
 original_earning_id uuid REFERENCES earning_lines(id) ON DELETE RESTRICT,
 original_statement_id uuid, original_payment_id uuid REFERENCES payment_orders(id) ON DELETE RESTRICT,
 supplier_id uuid REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 currency text NOT NULL, delta amount NOT NULL CHECK(delta<>0), approval_ref text,
 state text NOT NULL CHECK(state IN ('proposed','verifying','approved','posted','rejected')),
 journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(state<>'posted' OR (journal_id IS NOT NULL AND approval_ref IS NOT NULL))
);
ALTER TABLE credit_operations ADD CONSTRAINT credit_adjustment_fk FOREIGN KEY(adjustment_id) REFERENCES financial_adjustments(id) ON DELETE RESTRICT;
-- 44：freeze覆盖扫描水位与证据，不等于源永久完整。
CREATE TABLE settlement_batches (
 id uuid PRIMARY KEY, period_from timestamptz NOT NULL, period_to timestamptz NOT NULL, timezone text NOT NULL,
 currency text NOT NULL, policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0), state text NOT NULL CHECK(state IN ('draft','collecting','validating','blocked','ready_for_review','confirmed','closed')),
 watermark_snapshot jsonb NOT NULL, coverage_digest digest256 NOT NULL, approved_by uuid REFERENCES platform_users(id) ON DELETE RESTRICT,
 approved_at timestamptz, CHECK(period_to>period_from), UNIQUE(period_from,period_to,timezone,currency,revision)
);
-- 45
CREATE TABLE settlement_statements (
 id uuid PRIMARY KEY, batch_id uuid NOT NULL REFERENCES settlement_batches(id) ON DELETE RESTRICT,
 supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT, currency text NOT NULL,
 gross nonnegative_amount NOT NULL, held nonnegative_amount NOT NULL, releasable nonnegative_amount NOT NULL,
 state text NOT NULL CHECK(state IN ('preview','confirmed','closed')), payload_digest digest256 NOT NULL,
 published_at timestamptz, CHECK(gross=held+releasable), UNIQUE(batch_id,supplier_id)
);
ALTER TABLE financial_adjustments ADD CONSTRAINT adjustment_statement_fk FOREIGN KEY(original_statement_id) REFERENCES settlement_statements(id) ON DELETE RESTRICT;
-- 46：有效结算行只INSERT，预览在计算态不占唯一引用。
CREATE TABLE settlement_lines (
 id uuid PRIMARY KEY, statement_id uuid NOT NULL REFERENCES settlement_statements(id) ON DELETE RESTRICT,
 earning_id uuid UNIQUE REFERENCES earning_lines(id) ON DELETE RESTRICT,
 adjustment_id uuid UNIQUE REFERENCES financial_adjustments(id) ON DELETE RESTRICT,
 signed_amount amount NOT NULL, original_period_from timestamptz NOT NULL,
 journal_id uuid REFERENCES journals(id) ON DELETE RESTRICT, CHECK(signed_amount=0 OR journal_id IS NOT NULL),
 CHECK(num_nonnulls(earning_id,adjustment_id)=1)
);
-- 47：未有确认应付的证据挂起只入case，不借此伪造应付hold。
CREATE TABLE reserve_holds (
 id uuid PRIMARY KEY, supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 statement_id uuid REFERENCES settlement_statements(id) ON DELETE RESTRICT, currency text NOT NULL,
 reason_key text NOT NULL UNIQUE, policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 initial_amount nonnegative_amount NOT NULL CHECK(initial_amount>0), released_amount nonnegative_amount NOT NULL DEFAULT 0,
 earliest_review_at timestamptz, conditions jsonb NOT NULL, evidence_ref text NOT NULL,
 journal_id uuid NOT NULL REFERENCES journals(id) ON DELETE RESTRICT, CHECK(released_amount<=initial_amount)
);
-- 48
CREATE TABLE reserve_releases (
 id uuid PRIMARY KEY, hold_id uuid NOT NULL REFERENCES reserve_holds(id) ON DELETE RESTRICT,
 business_key text NOT NULL UNIQUE, amount nonnegative_amount NOT NULL CHECK(amount>0), approval_ref text NOT NULL,
 journal_id uuid NOT NULL UNIQUE REFERENCES journals(id) ON DELETE RESTRICT, released_at timestamptz NOT NULL
);
-- 49：收款资料本体在受保护store；引用版本只能新增。
CREATE TABLE payout_destination_versions (
 id uuid PRIMARY KEY, supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 version integer NOT NULL CHECK(version>0), instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 secret_ref_id uuid NOT NULL REFERENCES secret_refs(id) ON DELETE RESTRICT,
 masked_label text NOT NULL, beneficiary_digest digest256 NOT NULL, verification_evidence_ref text NOT NULL,
 valid_from timestamptz NOT NULL, retired_at timestamptz, UNIQUE(supplier_id,version)
);
ALTER TABLE financial_quotes ADD CONSTRAINT quote_destination_fk FOREIGN KEY(destination_version_id) REFERENCES payout_destination_versions(id) ON DELETE RESTRICT;
-- 50：gross/net等只在quote，不复制可漂移金额；order锁是cancel/send竞争点。
CREATE TABLE withdrawal_orders (
 id uuid PRIMARY KEY, supplier_id uuid NOT NULL REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 quote_id uuid NOT NULL UNIQUE REFERENCES financial_quotes(id) ON DELETE RESTRICT,
 destination_version_id uuid NOT NULL REFERENCES payout_destination_versions(id) ON DELETE RESTRICT,
 idempotency_id uuid NOT NULL UNIQUE REFERENCES api_idempotency(id) ON DELETE RESTRICT,
 step_up_id uuid NOT NULL UNIQUE REFERENCES step_up_evidence(id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN ('reserved','review_required','rejected','approved','queued','processing','result_unknown','manual_hold','paid','definitively_failed','cancel_requested','cancelled')),
 reserve_journal_id uuid NOT NULL UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 resolution_journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 send_fence bigint NOT NULL DEFAULT 0 CHECK(send_fence>=0), revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX withdrawal_supplier_time_idx ON withdrawal_orders(supplier_id,created_at DESC);
-- 51
CREATE TABLE withdrawal_approvals (
 id uuid PRIMARY KEY, withdrawal_id uuid NOT NULL REFERENCES withdrawal_orders(id) ON DELETE RESTRICT,
 reviewer_id uuid NOT NULL REFERENCES platform_users(id) ON DELETE RESTRICT,
 approval_stage text NOT NULL, decision text NOT NULL CHECK(decision IN ('approve','reject')),
 snapshot_digest digest256 NOT NULL, evidence_ref text NOT NULL, reviewed_at timestamptz NOT NULL,
 UNIQUE(withdrawal_id,approval_stage,reviewer_id)
);
-- 52：只有prepared/not_sent可本地撤销；may_have_sent不释放。
CREATE TABLE payout_attempts (
 id uuid PRIMARY KEY, withdrawal_id uuid NOT NULL REFERENCES withdrawal_orders(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT, ordinal integer NOT NULL CHECK(ordinal>0),
 merchant_payout_ref text NOT NULL, payload_digest digest256 NOT NULL, send_fence bigint NOT NULL,
 state text NOT NULL CHECK(state IN ('prepared','submitting','accepted','processing','result_unknown','succeeded','definitively_failed','cancelled','manual_hold')),
 remote_effect text NOT NULL CHECK(remote_effect IN ('not_sent','may_have_sent','verified')),
 first_send_at timestamptz, replay_deadline timestamptz, lease_token uuid, lease_until timestamptz,
 evidence_ref text, definitive_no_pay_evidence_ref text, UNIQUE(withdrawal_id,ordinal), UNIQUE(instance_id,merchant_payout_ref)
);
CREATE UNIQUE INDEX payout_one_unresolved_uq ON payout_attempts(withdrawal_id)
 WHERE state IN ('prepared','submitting','accepted','processing','result_unknown','manual_hold');
-- 53：实际成功现金事实去重，超额成功开case亦要记录事实，不能丢外部资金。
CREATE TABLE payout_results (
 id uuid PRIMARY KEY, attempt_id uuid NOT NULL REFERENCES payout_attempts(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 merchant_ref text NOT NULL, provider_transaction_ref text NOT NULL, result_kind text NOT NULL CHECK(result_kind IN ('paid','returned')),
 currency text NOT NULL, net nonnegative_amount NOT NULL, confirmed_at timestamptz NOT NULL,
 evidence_ref text NOT NULL, journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 UNIQUE(instance_id,merchant_ref,provider_transaction_ref,result_kind)
);
-- 54：退款/拒付不是withdrawal；未消费退款先freeze+drain+subtract再渠道退款。
CREATE TABLE refund_cases (
 id uuid PRIMARY KEY, payment_order_id uuid NOT NULL REFERENCES payment_orders(id) ON DELETE RESTRICT,
 consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 business_key text NOT NULL UNIQUE, kind text NOT NULL CHECK(kind IN ('unused_principal','service_refund','chargeback')),
 currency text NOT NULL, amount nonnegative_amount NOT NULL CHECK(amount>0), policy_id uuid NOT NULL REFERENCES policy_versions(id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN ('requested','verifying','funds_controlled','submitted','result_unknown','confirmed','definitively_not_refunded','manual_hold','rejected','cancelled')),
 drain_evidence_ref text, reclaim_operation_id uuid UNIQUE REFERENCES credit_operations(id) ON DELETE RESTRICT,
 reserve_journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 final_journal_id uuid UNIQUE REFERENCES journals(id) ON DELETE RESTRICT,
 revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE credit_operations ADD CONSTRAINT credit_refund_fk FOREIGN KEY(refund_case_id) REFERENCES refund_cases(id) ON DELETE RESTRICT;
-- 55
CREATE TABLE refund_lot_reservations (
 id uuid PRIMARY KEY, refund_case_id uuid NOT NULL REFERENCES refund_cases(id) ON DELETE RESTRICT,
 lot_id uuid NOT NULL REFERENCES funding_lots(id) ON DELETE RESTRICT, amount nonnegative_amount NOT NULL CHECK(amount>0),
 state text NOT NULL CHECK(state IN ('reserved','refunded','released')), UNIQUE(refund_case_id,lot_id)
);
-- 56
CREATE TABLE refund_attempts (
 id uuid PRIMARY KEY, refund_case_id uuid NOT NULL REFERENCES refund_cases(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 merchant_ref text NOT NULL, provider_refund_ref text, payload_digest digest256 NOT NULL,
 state text NOT NULL CHECK(state IN ('prepared','submitting','processing','result_unknown','confirmed','definitively_failed','manual_hold')),
 remote_effect text NOT NULL CHECK(remote_effect IN ('not_sent','may_have_sent','verified')),
 evidence_ref text, UNIQUE(instance_id,merchant_ref)
);
-- 57
CREATE TABLE provider_disputes (
 id uuid PRIMARY KEY, payment_order_id uuid NOT NULL REFERENCES payment_orders(id) ON DELETE RESTRICT,
 instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 provider_dispute_ref text NOT NULL, state text NOT NULL CHECK(state IN ('received','investigating','won','lost','adjusted')),
 currency text NOT NULL, amount nonnegative_amount NOT NULL, evidence_ref text NOT NULL,
 adjustment_id uuid REFERENCES financial_adjustments(id) ON DELETE RESTRICT,
 UNIQUE(instance_id,provider_dispute_ref)
);
-- 58：event级不是transaction级去重。payload正文经脱敏或密文store引用。
CREATE TABLE inbox_events (
 id uuid PRIMARY KEY, instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 source_event_key text NOT NULL, payload_digest digest256 NOT NULL, topic text NOT NULL,
 evidence_ref text NOT NULL, state text NOT NULL CHECK(state IN ('received','processed','conflict','manual_hold')),
 received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
 UNIQUE(instance_id,source_event_key)
);
-- 59：仅平台事务意图；不声称native outbox，no secrets，DB lease token防过期写回。
CREATE TABLE outbox_events (
 id uuid PRIMARY KEY, business_key text NOT NULL UNIQUE, topic text NOT NULL, aggregate_type text NOT NULL,
 aggregate_id uuid NOT NULL, aggregate_revision bigint NOT NULL, payload jsonb NOT NULL, payload_digest digest256 NOT NULL,
 state text NOT NULL CHECK(state IN ('pending','leased','notified','done','manual_hold')),
 available_at timestamptz NOT NULL DEFAULT now(), lease_token uuid, lease_until timestamptz,
 deliveries integer NOT NULL DEFAULT 0 CHECK(deliveries>=0), last_error_code text,
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX outbox_ready_idx ON outbox_events(available_at,id) WHERE state IN ('pending','leased','notified');
-- 60：追加审计，不含Prompt/完整Key/渠道资料；hash链仅防意外篡改，非独立不可抵赖。
CREATE TABLE audit_events (
 id uuid PRIMARY KEY, actor_user_id uuid REFERENCES platform_users(id) ON DELETE RESTRICT,
 actor_service_ref text, action text NOT NULL, subject_type text NOT NULL, subject_id uuid,
 correlation_id uuid NOT NULL, reason_code text, evidence_ref text, payload_redacted jsonb NOT NULL,
 previous_digest digest256, event_digest digest256 NOT NULL UNIQUE, occurred_at timestamptz NOT NULL,
 CHECK(num_nonnulls(actor_user_id,actor_service_ref)=1)
);
CREATE INDEX audit_subject_idx ON audit_events(subject_type,subject_id,occurred_at);
-- 61
CREATE TABLE risk_cases (
 id uuid PRIMARY KEY, case_key text NOT NULL UNIQUE, consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 supplier_id uuid REFERENCES supplier_profiles(id) ON DELETE RESTRICT,
 resource_id uuid REFERENCES supply_resources(id) ON DELETE RESTRICT, mirror_id uuid REFERENCES billing_mirrors(id) ON DELETE RESTRICT,
 reason_code text NOT NULL, policy_id uuid REFERENCES policy_versions(id) ON DELETE RESTRICT,
 state text NOT NULL CHECK(state IN ('open','investigating','release_review','resolved','rejected')),
 affected_amount nonnegative_amount, currency text, evidence_ref text NOT NULL,
 assigned_to uuid REFERENCES platform_users(id) ON DELETE RESTRICT, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE INDEX risks_scope_open_idx ON risk_cases(consumer_id,supplier_id,state);
-- 62：带负数余额的原生快照允许保存，不能捏造成0。
CREATE TABLE native_balance_snapshots (
 id uuid PRIMARY KEY, instance_id uuid NOT NULL REFERENCES integration_instances(id) ON DELETE RESTRICT,
 consumer_id uuid NOT NULL REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 raw_balance text NOT NULL, normalized_balance amount, raw_counters jsonb NOT NULL,
 observed_at timestamptz NOT NULL, fetched_at timestamptz NOT NULL, evidence_ref text NOT NULL,
 boundary_kind text NOT NULL CHECK(boundary_kind IN ('live','stopped_drained','unknown')),
 drain_evidence_ref text, CHECK(boundary_kind<>'stopped_drained' OR drain_evidence_ref IS NOT NULL)
);
CREATE INDEX native_snapshot_time_idx ON native_balance_snapshots(consumer_id,observed_at);
-- 63
CREATE TABLE reconciliation_runs (
 id uuid PRIMARY KEY, scope_key text NOT NULL, from_at timestamptz NOT NULL, to_at timestamptz NOT NULL,
 state text NOT NULL CHECK(state IN ('created','collecting','comparing','complete','partial','failed')),
 source_watermarks jsonb NOT NULL, coverage jsonb NOT NULL, evidence_digest digest256 NOT NULL,
 started_at timestamptz NOT NULL, finished_at timestamptz, CHECK(to_at>from_at)
);
-- 64
CREATE TABLE reconciliation_differences (
 id uuid PRIMARY KEY, run_id uuid NOT NULL REFERENCES reconciliation_runs(id) ON DELETE RESTRICT,
 difference_key text NOT NULL UNIQUE, consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 supplier_id uuid REFERENCES supplier_profiles(id) ON DELETE RESTRICT, currency text,
 expected amount, observed amount, delta amount, reason_code text NOT NULL,
 state text NOT NULL CHECK(state IN ('open','investigating','remediation_proposed','resolved')),
 evidence_ref text NOT NULL, remediation_journal_id uuid REFERENCES journals(id) ON DELETE RESTRICT,
 resolution_evidence_ref text, CHECK(delta IS NULL OR (expected IS NOT NULL AND observed IS NOT NULL AND delta=observed-expected))
);
-- 65：批次源覆盖补充；零记录需有明确source coverage而非查询空数组。
CREATE TABLE source_scan_runs (
 id uuid PRIMARY KEY, cursor_id uuid NOT NULL REFERENCES ingestion_cursors(id) ON DELETE RESTRICT,
 started_at timestamptz NOT NULL, finished_at timestamptz, requested_range jsonb NOT NULL,
 page_count integer NOT NULL DEFAULT 0 CHECK(page_count>=0), row_count bigint NOT NULL DEFAULT 0 CHECK(row_count>=0),
 continuation jsonb, coverage text NOT NULL CHECK(coverage IN ('partial','scan_complete','gap','unavailable')),
 source_snapshot_ref text, evidence_ref text NOT NULL
);
-- 66：发送前冻结排空维护流程的证据。time elapsed不是drain证明。
CREATE TABLE control_barriers (
 id uuid PRIMARY KEY, business_key text NOT NULL UNIQUE,
 consumer_id uuid REFERENCES consumer_accounts(id) ON DELETE RESTRICT,
 resource_id uuid REFERENCES supply_resources(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('refund','rebind','price_change','supplier_isolation','incident')),
 state text NOT NULL CHECK(state IN ('requested','native_stop_confirmed','draining','drained','manual_hold','released')),
 native_operation_id uuid REFERENCES native_operations(id) ON DELETE RESTRICT,
 start_watermark jsonb NOT NULL, final_watermark jsonb, proof_ref text,
 created_at timestamptz NOT NULL DEFAULT now(), drained_at timestamptz,
 CHECK(num_nonnulls(consumer_id,resource_id)>=1), CHECK(state<>'drained' OR (drained_at IS NOT NULL AND proof_ref IS NOT NULL))
);

-- 原子 post 核心（平台库专用，无 trigger）。调用者先按03的全局锁序锁业务根与来源/批次。
-- 运行角色权限模型是设计前提：runtime不能直写journal/lines/balance；专用ledger_api
-- SECURITY DEFINER builder先insert draft和lines，再调用本函数；同事务写本地业务状态+outbox。
-- builder必须检查scope/业务摘要/关联主体/来源资格；此函数负责币种/双边/金额/投影原子约束。
-- p_digest由受信任builder根据canonical lines重算，而非直接相信客户端。
-- builder任何追加line必须先锁同journal，posted后拒绝；无直表grant，防并发post后插行。
-- verifier、builder不可属于普通runtime，也不可向runtime授予任意SQL/通用SECURITY DEFINER。
CREATE FUNCTION post_journal(p_id uuid, p_digest digest256)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, anygrok_business AS $$
DECLARE
 j anygrok_business.journals%ROWTYPE;
 cp anygrok_business.currency_policies%ROWTYPE;
 a record; line_count integer; debit_total numeric; credit_total numeric;
 delta numeric; next_balance numeric;
BEGIN
 SELECT * INTO STRICT j FROM anygrok_business.journals WHERE id=p_id FOR UPDATE;
 IF j.payload_digest <> p_digest THEN RAISE EXCEPTION 'JOURNAL_PAYLOAD_CONFLICT'; END IF;
 IF j.state='posted' THEN RETURN j.id; END IF;
 SELECT * INTO STRICT cp FROM anygrok_business.currency_policies WHERE id=j.currency_policy_id;
 IF NOT EXISTS (SELECT 1 FROM anygrok_business.policy_versions WHERE id=cp.id AND status IN ('approved','retired') AND approved_at IS NOT NULL)
 THEN RAISE EXCEPTION 'CURRENCY_POLICY_NOT_APPROVED'; END IF;
 SELECT count(*),coalesce(sum(amount) FILTER(WHERE side='debit'),0),
   coalesce(sum(amount) FILTER(WHERE side='credit'),0)
 INTO line_count,debit_total,credit_total FROM anygrok_business.journal_lines WHERE journal_id=p_id;
 IF line_count<2 OR debit_total<=0 OR debit_total<>credit_total
 THEN RAISE EXCEPTION 'JOURNAL_NOT_BALANCED'; END IF;
 IF EXISTS (SELECT 1 FROM anygrok_business.journal_lines WHERE journal_id=p_id AND amount<>trunc(amount,cp.ledger_scale))
 THEN RAISE EXCEPTION 'AMOUNT_NOT_QUANTIZED'; END IF;
 IF j.kind='consumption_mirror' AND NOT EXISTS (
   SELECT 1 FROM anygrok_business.debit_verifications v
   JOIN anygrok_business.billing_mirrors m ON m.id=j.source_id AND m.verification_id=v.id
     AND m.consumer_id=v.consumer_id AND m.instance_id=v.instance_id
     AND m.economic_debit_key=v.economic_debit_key
   WHERE v.id=j.verification_id AND j.source_type IN ('billing_mirror','consumption_mirror')
   AND j.business_key IN ('consumption/'||m.instance_id::text||'/'||m.economic_debit_key,'debit/'||m.economic_debit_key)
   AND v.decision='verified' AND v.proof_complete
   AND v.authority IN ('verified_native_receipt','approved_evidence_bundle')
   AND v.native_debit_amount*cp.native_to_money=debit_total AND m.amount=debit_total
   AND v.currency_policy_id=j.currency_policy_id AND m.currency_policy_id=j.currency_policy_id AND m.currency=j.currency
   AND NOT EXISTS (SELECT 1 FROM anygrok_business.journal_lines l JOIN anygrok_business.ledger_accounts ac ON ac.id=l.account_id
     WHERE l.journal_id=j.id AND ((l.side='debit' AND (ac.owner_kind<>'consumer'
       OR ac.consumer_id IS DISTINCT FROM v.consumer_id OR ac.code<>'prepaid_paid'))
       OR (l.side='credit' AND ac.owner_kind<>'platform'))))
 THEN RAISE EXCEPTION 'DEBIT_EVIDENCE_OR_ECONOMIC_EFFECT_MISMATCH'; END IF;
 -- journal之后，全部account按UUID稳定顺序，禁止其他路径反向锁account→journal。
 FOR a IN SELECT DISTINCT ac.id,ac.normal_side,ac.nonnegative_required,ac.state,ac.currency_policy_id
   FROM anygrok_business.ledger_accounts ac JOIN anygrok_business.journal_lines l ON l.account_id=ac.id
   WHERE l.journal_id=p_id ORDER BY ac.id
 LOOP
   PERFORM 1 FROM anygrok_business.ledger_accounts WHERE id=a.id AND state='open'
     AND currency_policy_id=j.currency_policy_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'LEDGER_ACCOUNT_POLICY_MISMATCH'; END IF;
   INSERT INTO anygrok_business.ledger_balances(account_id) VALUES(a.id) ON CONFLICT DO NOTHING;
   SELECT sum(CASE WHEN side=a.normal_side THEN amount ELSE -amount END)
     INTO delta FROM anygrok_business.journal_lines WHERE journal_id=p_id AND account_id=a.id;
   SELECT balance+delta INTO STRICT next_balance FROM anygrok_business.ledger_balances WHERE account_id=a.id FOR UPDATE;
   IF a.nonnegative_required AND next_balance<0 THEN RAISE EXCEPTION 'INSUFFICIENT_FUNDS'; END IF;
   UPDATE anygrok_business.ledger_balances SET balance=next_balance,revision=revision+1,updated_at=transaction_timestamp() WHERE account_id=a.id;
 END LOOP;
 UPDATE anygrok_business.journals SET state='posted',posted_at=transaction_timestamp() WHERE id=p_id;
 RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION post_journal(uuid,digest256) FROM PUBLIC;
-- 部署migration评审后必须创建独立owner/runtime/ledger_builder/verifier角色和最小列级GRANT；
-- 此建议稿不创建用户、不包含密码、不执行GRANT到不存在角色。PUBLIC默认无表权限；明确收紧：
REVOKE ALL ON ALL TABLES IN SCHEMA anygrok_business FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA anygrok_business FROM PUBLIC;
-- 不允许runtime UPDATE/DELETE: binding_epochs, financial_quotes, native_usage_sources,
-- debit_verifications, funding_allocations, journal_lines, posted journals, confirmed statements,
-- settlement_lines, approvals, payout_results, audit_events。immutable由权限+唯一入口保证，无trigger。
-- 必须由事务builder检查的跨行约束：详情见03/05，不可声称CHECK已覆盖聚合和跨系统原子。
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anygrok_business FROM PUBLIC;
REVOKE CREATE ON SCHEMA anygrok_business FROM PUBLIC;
COMMIT;
