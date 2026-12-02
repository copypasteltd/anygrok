/** DTO whitelist. Internal ownership, fake envelopes and frozen intents are never public. */
export const publicFields: Record<string, readonly string[]> = {
    "Id": [],
    "Version": [],
    "Decimal": [],
    "Digest": [],
    "Timestamp": [],
    "Money": [
        "amount",
        "currency_config_id",
        "monetary_scale_version_id"
    ],
    "ExternalRef": [
        "environment",
        "gateway_instance_id",
        "gateway_epoch",
        "object_type",
        "external_id"
    ],
    "Error": [
        "error"
    ],
    "CreditState": [],
    "Operation": [
        "operation_id",
        "kind",
        "status",
        "effect_state",
        "credit_state",
        "manual_hold",
        "handling_case_id",
        "subject_type",
        "subject_id",
        "consumer_id",
        "resource_id",
        "binding_epoch",
        "revision",
        "created_at",
        "updated_at",
        "status_url",
        "result_ref",
        "error",
        "processing_disposition"
    ],
    "Accepted": [
        "operation"
    ],
    "Empty": [
        "ok"
    ],
    "Reason": [
        "reason_code",
        "comment"
    ],
    "ActionWithEvidence": [
        "reason_code",
        "evidence_refs",
        "approval_ids"
    ],
    "BrowserContext": [
        "csrf_token",
        "audience",
        "expires_at"
    ],
    "LoginStart": [
        "return_to"
    ],
    "LoginSession": [
        "login_session_id",
        "authorization_url",
        "expires_at"
    ],
    "UserView": [
        "user_id",
        "consumer_id",
        "display_name",
        "locale",
        "roles",
        "permissions",
        "account_state",
        "revision"
    ],
    "ProfilePatch": [
        "display_name",
        "locale"
    ],
    "Provisioning": [
        "consumer_id",
        "status",
        "operation_id",
        "observed_at",
        "blocking_reasons"
    ],
    "Session": [
        "session_id",
        "is_current",
        "created_at",
        "last_active_at",
        "expires_at",
        "device_label",
        "revision"
    ],
    "SessionRevoke": [
        "target",
        "session_id"
    ],
    "StepUpOptionsRequest": [
        "action",
        "target_type",
        "target_id",
        "intent_digest"
    ],
    "WebAuthnOptions": [
        "ceremony_id",
        "challenge",
        "rp_id",
        "allow_credential_ids",
        "user_verification",
        "expires_at"
    ],
    "WebAuthnAssertion": [
        "ceremony_id",
        "credential_id",
        "client_data_json",
        "authenticator_data",
        "signature",
        "user_handle"
    ],
    "StepUpReceipt": [
        "step_up_id",
        "action",
        "target_id",
        "intent_digest",
        "expires_at"
    ],
    "EnrollmentStart": [
        "device_label",
        "bootstrap_approval_id"
    ],
    "WebAuthnRegistration": [
        "ceremony_id",
        "credential_id",
        "client_data_json",
        "attestation_object",
        "device_label"
    ],
    "NotificationPreferences": [
        "marketing_opt_in",
        "product_updates",
        "security_required",
        "financial_required",
        "revision"
    ],
    "NotificationPatch": [
        "marketing_opt_in",
        "product_updates"
    ],
    "Agreement": [
        "agreement_version_id",
        "purpose",
        "digest",
        "accepted_at"
    ],
    "RecoveryRequest": [
        "contact_channel_ref",
        "reason_code"
    ],
    "CatalogItem": [
        "model_id",
        "display_name",
        "protocols",
        "pricing_version_id",
        "currency_config_id",
        "prices",
        "capability_status",
        "effective_at",
        "limitations"
    ],
    "Catalog": [
        "catalog_version_id",
        "digest",
        "items",
        "observed_at",
        "stale"
    ],
    "PublicStatus": [
        "status",
        "observed_at",
        "public_incident_refs"
    ],
    "Balance": [
        "consumer_id",
        "execution_balance",
        "platform_funds",
        "financial_posting_enabled",
        "blocking_reasons"
    ],
    "KeyPolicy": [
        "access_profile_id",
        "expires_at",
        "budget",
        "ip_allowlist"
    ],
    "KeyCreate": [
        "name",
        "policy"
    ],
    "KeyPatch": [
        "name",
        "policy",
        "enabled"
    ],
    "KeyRotate": [
        "overlap_policy",
        "overlap_policy_version_id"
    ],
    "KeyRef": [
        "key_ref_id",
        "consumer_id",
        "name",
        "masked_prefix",
        "state",
        "policy",
        "revision",
        "created_at",
        "observed_at",
        "operation_id",
        "secret_delivery_available"
    ],
    "SecretDelivery": [
        "key_ref_id",
        "secret",
        "delivered_at"
    ],
    "Measurement": [
        "status",
        "source",
        "input_tokens",
        "output_tokens",
        "cache_read_tokens",
        "cache_write_tokens",
        "unknown_reason"
    ],
    "Coverage": [
        "as_of",
        "source_watermark",
        "window_start",
        "window_end",
        "complete_for_declared_window",
        "attempt_coverage",
        "debit_receipt_coverage",
        "gaps"
    ],
    "DebitReceipt": [
        "receipt_id",
        "debit_operation_id",
        "billing_item_id",
        "amount",
        "authority",
        "evidence_refs"
    ],
    "UsageObservation": [
        "observation_id",
        "consumer_id",
        "key_ref_id",
        "model_id",
        "state",
        "occurred_at",
        "observed_at",
        "measurement",
        "source_cost",
        "debit_receipt",
        "pricing_version_id",
        "financial_posted",
        "eligibility",
        "reason_codes",
        "request_ref",
        "attempt_coverage"
    ],
    "InternalUsageObservation": [
        "schema_version",
        "event_id",
        "revision",
        "corrects_event_id",
        "transport_source",
        "payload_digest",
        "source_commit",
        "adapter_version",
        "raw_amount_lexeme",
        "economic_candidate",
        "confirmed_economic_identity",
        "consumer_id",
        "resource_id",
        "binding_epoch",
        "ownership_version_id",
        "pricing_version_id",
        "sharing_rule_version_id",
        "observation",
        "evidence_refs"
    ],
    "UsageSummary": [
        "totals",
        "coverage"
    ],
    "ExportRequest": [
        "format",
        "window_start",
        "window_end",
        "model_ids",
        "state_filter",
        "projection"
    ],
    "Export": [
        "export_id",
        "state",
        "operation_id",
        "projection",
        "coverage",
        "expires_at",
        "content_digest",
        "download_path",
        "revision"
    ],
    "QuoteTerms": [
        "purpose",
        "gross",
        "fee",
        "tax",
        "net",
        "execution_credit",
        "destination_id",
        "destination_version",
        "fee_policy_version_id",
        "legal_terms_version_id",
        "channel_config_id"
    ],
    "Quote": [
        "quote_id",
        "consumer_id",
        "beneficiary_id",
        "quote_version",
        "quote_digest",
        "state",
        "terms",
        "issued_at",
        "expires_at",
        "accepted_at",
        "linked_order_id"
    ],
    "QuoteRequest": [
        "purpose",
        "requested_amount",
        "channel_config_id",
        "destination_id",
        "destination_version"
    ],
    "QuoteAccept": [
        "quote_version",
        "quote_digest",
        "destination_version",
        "legal_terms_version_id"
    ],
    "QuoteReference": [
        "quote_id",
        "quote_version",
        "quote_digest",
        "destination_version"
    ],
    "PaymentOrder": [
        "order_id",
        "consumer_id",
        "quote_id",
        "receipt_status",
        "fulfillment_status",
        "gross",
        "execution_credit",
        "credit_operation_id",
        "checkout_url",
        "created_at",
        "revision"
    ],
    "CreditOperation": [
        "credit_operation_id",
        "operation_id",
        "consumer_id",
        "order_id",
        "status",
        "amount",
        "effect_state",
        "manual_hold",
        "handling_case_id",
        "evidence_status",
        "observed_at",
        "revision",
        "processing_disposition"
    ],
    "RefundRequest": [
        "requested_amount",
        "reason_code"
    ],
    "Refund": [
        "refund_id",
        "order_id",
        "consumer_id",
        "status",
        "requested_amount",
        "operation_id",
        "manual_hold",
        "revision"
    ],
    "SupplyApplicationCreate": [
        "region_config_id",
        "agreement_version_ids",
        "consent_digest",
        "product_scope_id"
    ],
    "SupplyApplication": [
        "application_id",
        "status",
        "product_scope_id",
        "blocking_reasons",
        "revision",
        "created_at"
    ],
    "SupplyAuthorizationCreate": [
        "application_id",
        "callback_config_id"
    ],
    "SupplyAuthorization": [
        "authorization_id",
        "application_id",
        "state",
        "authorization_url",
        "authorization_origin",
        "expires_at",
        "resource_id",
        "binding_epoch",
        "operation_id",
        "revision"
    ],
    "SupplyAuthorizationComplete": [
        "authorization_code",
        "state",
        "callback_config_id"
    ],
    "SupplyPolicy": [
        "policy_version_id",
        "sharing_enabled",
        "access_profile_id",
        "commercial_permission_version_id",
        "paid_boundary",
        "concurrency_limit",
        "window_policy_version_id"
    ],
    "SupplyPolicyPatch": [
        "sharing_enabled",
        "access_profile_id",
        "concurrency_limit",
        "window_policy_version_id",
        "binding_epoch"
    ],
    "Supply": [
        "alias",
        "masked_identity",
        "allowed_capabilities",
        "last_used_at",
        "authorization_updated_at",
        "resource_id",
        "binding_epoch",
        "ownership_version_id",
        "lifecycle",
        "sharing",
        "health",
        "risk_eligibility",
        "paid_isolation",
        "effective_schedulability",
        "native_sync",
        "policy",
        "observed_at",
        "revision",
        "blocking_reasons"
    ],
    "SupplyStatus": [
        "resource",
        "capacity",
        "last_operation_id"
    ],
    "SupplyUsage": [
        "contribution_ref",
        "resource_id",
        "binding_epoch",
        "occurred_at",
        "measurement",
        "state",
        "earning_ref",
        "eligibility",
        "reason_codes"
    ],
    "EarningLine": [
        "earning_id",
        "resource_id",
        "binding_epoch",
        "ownership_version_id",
        "sharing_rule_version_id",
        "status",
        "amount",
        "settlement_id",
        "reason_codes",
        "occurred_at"
    ],
    "Earnings": [
        "as_of",
        "buckets",
        "automatic_release_enabled",
        "blocking_reasons"
    ],
    "Settlement": [
        "settlement_id",
        "status",
        "period_start",
        "period_end",
        "timezone_config_id",
        "sharing_rule_version_id",
        "currency_config_id",
        "evidence_watermark",
        "evidence_digest",
        "totals",
        "revision",
        "published_at",
        "blocking_reasons"
    ],
    "SettlementLine": [
        "settlement_line_id",
        "settlement_id",
        "earning_id",
        "adjustment_id",
        "resource_id",
        "binding_epoch",
        "amount",
        "evidence_refs"
    ],
    "SettlementPreviewRequest": [
        "period_start",
        "period_end",
        "timezone_config_id",
        "currency_config_id",
        "sharing_rule_version_id",
        "evidence_watermark"
    ],
    "SettlementPublish": [
        "revision",
        "evidence_digest",
        "evidence_watermark",
        "approval_ids"
    ],
    "PayoutAccountCreate": [
        "channel_config_id",
        "hosted_setup_reference",
        "beneficiary_verification_id"
    ],
    "PayoutAccount": [
        "payout_account_id",
        "destination_version",
        "channel_config_id",
        "masked_label",
        "verification_status",
        "effective_after",
        "revision"
    ],
    "Payout": [
        "payout_id",
        "quote_id",
        "quote_version",
        "quote_digest",
        "payout_account_id",
        "destination_version",
        "status",
        "gross",
        "fee",
        "net",
        "funds_position",
        "effect_state",
        "manual_hold",
        "operation_id",
        "created_at",
        "revision"
    ],
    "Decision": [
        "decision",
        "reason_code",
        "evidence_refs",
        "approval_ids"
    ],
    "RiskCaseCreate": [
        "target_type",
        "target_id",
        "reason_code",
        "evidence_refs"
    ],
    "RiskCase": [
        "risk_case_id",
        "target_type",
        "target_id",
        "status",
        "barriers",
        "reason_codes",
        "revision"
    ],
    "ReconciliationCase": [
        "case_id",
        "status",
        "subject_type",
        "subject_id",
        "reason_codes",
        "evidence_refs",
        "manual_hold",
        "revision"
    ],
    "ReconciliationResolution": [
        "resolution",
        "original_operation_id",
        "evidence_refs",
        "approval_ids",
        "reason_code"
    ],
    "ConfigDraft": [
        "kind",
        "schema_version",
        "payload",
        "effective_at",
        "reason_code"
    ],
    "ConfigVersion": [
        "config_id",
        "kind",
        "revision",
        "state",
        "payload_digest",
        "effective_at",
        "approval_ids",
        "blocking_reasons"
    ],
    "ConfigActivate": [
        "expected_digest",
        "approval_ids",
        "maintenance_plan_id"
    ],
    "AuditRecord": [
        "audit_id",
        "actor_ref",
        "action",
        "target_type",
        "target_id",
        "occurred_at",
        "outcome",
        "before_digest",
        "after_digest",
        "evidence_refs"
    ],
    "SupportCreate": [
        "category",
        "subject",
        "message",
        "references"
    ],
    "SupportMessageCreate": [
        "message"
    ],
    "SupportMessage": [
        "message_id",
        "author_role",
        "message",
        "created_at"
    ],
    "SupportTicket": [
        "ticket_id",
        "category",
        "subject",
        "status",
        "revision",
        "created_at"
    ],
    "AdjustmentCreate": [
        "original_transaction_id",
        "reason_event_id",
        "amount",
        "reason_code",
        "evidence_refs"
    ],
    "Adjustment": [
        "adjustment_id",
        "original_transaction_id",
        "status",
        "amount",
        "revision"
    ],
    "EmergencyControl": [
        "scope",
        "action",
        "reason_code",
        "incident_id",
        "approval_ids"
    ],
    "WebhookReceipt": [
        "receipt_id",
        "status",
        "business_effect"
    ],
    "IngestReceipt": [
        "event_id",
        "status",
        "financial_posted"
    ],
    "OpsQueueItem": [
        "target_type",
        "target_id",
        "state",
        "revision",
        "reason_codes"
    ],
    "SessionsPage": [
        "items",
        "page"
    ],
    "AgreementsPage": [
        "items",
        "page"
    ],
    "KeysPage": [
        "items",
        "page"
    ],
    "UsagePage": [
        "items",
        "page",
        "coverage"
    ],
    "PaymentOrdersPage": [
        "items",
        "page"
    ],
    "RefundsPage": [
        "items",
        "page"
    ],
    "ApplicationsPage": [
        "items",
        "page"
    ],
    "SuppliesPage": [
        "items",
        "page"
    ],
    "SupplyUsagePage": [
        "items",
        "page",
        "coverage"
    ],
    "EarningsPage": [
        "items",
        "page",
        "coverage"
    ],
    "SettlementsPage": [
        "items",
        "page"
    ],
    "SettlementLinesPage": [
        "items",
        "page"
    ],
    "PayoutAccountsPage": [
        "items",
        "page"
    ],
    "PayoutsPage": [
        "items",
        "page"
    ],
    "RisksPage": [
        "items",
        "page"
    ],
    "CasesPage": [
        "items",
        "page"
    ],
    "ConfigsPage": [
        "items",
        "page"
    ],
    "AuditPage": [
        "items",
        "page"
    ],
    "SupportPage": [
        "items",
        "page"
    ],
    "MessagesPage": [
        "items",
        "page"
    ],
    "QueuePage": [
        "items",
        "page"
    ],
    "AdjustmentsPage": [
        "items",
        "page"
    ],
    "SupplyAction": [
        "binding_epoch",
        "reason_code"
    ],
    "SupplyDecision": [
        "decision",
        "reason_code",
        "evidence_refs",
        "approval_ids",
        "binding_epoch"
    ]
};

