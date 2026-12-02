/** Operation metadata derived from the reviewed OpenAPI control-plane contract. */
export const operationRegistry = [
    {
        "id": "getPublicCatalog",
        "method": "get",
        "path": "/public/catalog",
        "permissions": [],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getPublicStatus",
        "method": "get",
        "path": "/public/status",
        "permissions": [],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getBrowserContext",
        "method": "get",
        "path": "/auth/browser-context",
        "permissions": [],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "beginXLogin",
        "method": "post",
        "path": "/auth/x/sessions",
        "permissions": [],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "completeXLogin",
        "method": "get",
        "path": "/auth/x/callback",
        "permissions": [],
        "idempotency": {
            "mode": "protocol_single_use"
        },
        "stepup": false
    },
    {
        "id": "logout",
        "method": "post",
        "path": "/auth/logout",
        "permissions": [
            "session:revoke"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getMe",
        "method": "get",
        "path": "/me",
        "permissions": [
            "self:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "updateProfile",
        "method": "patch",
        "path": "/me",
        "permissions": [
            "self:profile.write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getProvisioning",
        "method": "get",
        "path": "/me/provisioning",
        "permissions": [
            "self:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "listSessions",
        "method": "get",
        "path": "/me/sessions",
        "permissions": [
            "session:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "revokeSessions",
        "method": "post",
        "path": "/me/sessions/revoke",
        "permissions": [
            "session:revoke"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "beginStepUp",
        "method": "post",
        "path": "/me/step-up/options",
        "permissions": [
            "stepup:begin"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "verifyStepUp",
        "method": "post",
        "path": "/me/step-up/verify",
        "permissions": [
            "stepup:verify"
        ],
        "idempotency": {
            "mode": "protocol_single_use"
        },
        "stepup": false
    },
    {
        "id": "beginAuthenticatorEnrollment",
        "method": "post",
        "path": "/me/authenticators/registration-options",
        "permissions": [
            "authenticator:enroll"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "completeAuthenticatorEnrollment",
        "method": "post",
        "path": "/me/authenticators/complete",
        "permissions": [
            "authenticator:enroll"
        ],
        "idempotency": {
            "mode": "protocol_single_use"
        },
        "stepup": false
    },
    {
        "id": "requestRecovery",
        "method": "post",
        "path": "/me/recovery-requests",
        "permissions": [
            "recovery:request"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "listAgreements",
        "method": "get",
        "path": "/me/agreements",
        "permissions": [
            "self:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getPreferences",
        "method": "get",
        "path": "/me/notification-preferences",
        "permissions": [
            "self:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "updatePreferences",
        "method": "patch",
        "path": "/me/notification-preferences",
        "permissions": [
            "self:profile.write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getConsumerCatalog",
        "method": "get",
        "path": "/consumer/catalog",
        "permissions": [
            "consumer:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getBalance",
        "method": "get",
        "path": "/consumer/balance",
        "permissions": [
            "consumer:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "listKeys",
        "method": "get",
        "path": "/consumer/keys",
        "permissions": [
            "key:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createKey",
        "method": "post",
        "path": "/consumer/keys",
        "permissions": [
            "key:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getKey",
        "method": "get",
        "path": "/consumer/keys/{id}",
        "permissions": [
            "key:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "updateKey",
        "method": "patch",
        "path": "/consumer/keys/{id}",
        "permissions": [
            "key:update"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "revokeKey",
        "method": "post",
        "path": "/consumer/keys/{id}/revoke",
        "permissions": [
            "key:revoke"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "rotateKey",
        "method": "post",
        "path": "/consumer/keys/{id}/rotate",
        "permissions": [
            "key:rotate"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "deliverKeySecret",
        "method": "post",
        "path": "/consumer/keys/{id}/secret-delivery",
        "permissions": [
            "key:secret.deliver"
        ],
        "idempotency": {
            "mode": "single_delivery_no_secret_response_replay",
            "duplicate_response": "409 SECRET_ALREADY_DELIVERED"
        },
        "stepup": true
    },
    {
        "id": "listUsage",
        "method": "get",
        "path": "/consumer/usage",
        "permissions": [
            "usage:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getUsageSummary",
        "method": "get",
        "path": "/consumer/usage-summary",
        "permissions": [
            "usage:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createUsageExport",
        "method": "post",
        "path": "/consumer/usage-exports",
        "permissions": [
            "usage:export"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getExport",
        "method": "get",
        "path": "/exports/{id}",
        "permissions": [
            "export:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "downloadExport",
        "method": "get",
        "path": "/exports/{id}/content",
        "permissions": [
            "export:download"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createQuote",
        "method": "post",
        "path": "/financial-quotes",
        "permissions": [
            "quote:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "acceptQuote",
        "method": "post",
        "path": "/financial-quotes/{id}/accept",
        "permissions": [
            "quote:accept"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "createPaymentOrder",
        "method": "post",
        "path": "/payments/orders",
        "permissions": [
            "payment:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getPaymentOrder",
        "method": "get",
        "path": "/payments/orders/{id}",
        "permissions": [
            "payment:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "requestRefund",
        "method": "post",
        "path": "/payments/orders/{id}/refund-requests",
        "permissions": [
            "refund:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getRefund",
        "method": "get",
        "path": "/refunds/{id}",
        "permissions": [
            "refund:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getCreditOperation",
        "method": "get",
        "path": "/credit-operations/{id}",
        "permissions": [
            "credit:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createSupplyApplication",
        "method": "post",
        "path": "/supply/applications",
        "permissions": [
            "supply:apply"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getSupplyApplication",
        "method": "get",
        "path": "/supply/applications/{id}",
        "permissions": [
            "supply:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "beginSupplyAuthorization",
        "method": "post",
        "path": "/supply/authorizations",
        "permissions": [
            "supply:authorization.begin"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getSupplyAuthorization",
        "method": "get",
        "path": "/supply/authorizations/{id}",
        "permissions": [
            "supply:authorization.read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "completeSupplyAuthorization",
        "method": "post",
        "path": "/supply/authorizations/{id}/complete",
        "permissions": [
            "supply:authorization.complete"
        ],
        "idempotency": {
            "mode": "protocol_single_use"
        },
        "stepup": true
    },
    {
        "id": "listSupplyAccounts",
        "method": "get",
        "path": "/supply/accounts",
        "permissions": [
            "supply:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getSupplyStatus",
        "method": "get",
        "path": "/supply/accounts/{id}/status",
        "permissions": [
            "supply:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "listSupplyUsage",
        "method": "get",
        "path": "/supply/accounts/{id}/usage",
        "permissions": [
            "supply:usage.read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "updateSupplyPolicy",
        "method": "patch",
        "path": "/supply/accounts/{id}/policy",
        "permissions": [
            "supply:policy.write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "pauseSupply",
        "method": "post",
        "path": "/supply/accounts/{id}/pause",
        "permissions": [
            "supply:pause"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "resumeSupply",
        "method": "post",
        "path": "/supply/accounts/{id}/resume",
        "permissions": [
            "supply:resume"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "revokeSupply",
        "method": "post",
        "path": "/supply/accounts/{id}/revoke",
        "permissions": [
            "supply:revoke"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getEarnings",
        "method": "get",
        "path": "/earnings",
        "permissions": [
            "earnings:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "listSettlements",
        "method": "get",
        "path": "/settlements",
        "permissions": [
            "settlement:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "getSettlement",
        "method": "get",
        "path": "/settlements/{id}",
        "permissions": [
            "settlement:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "listSettlementLines",
        "method": "get",
        "path": "/settlements/{id}/lines",
        "permissions": [
            "settlement:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "exportSettlement",
        "method": "post",
        "path": "/settlements/{id}/exports",
        "permissions": [
            "settlement:export"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "listPayoutAccounts",
        "method": "get",
        "path": "/payout-accounts",
        "permissions": [
            "payout-account:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createPayoutAccount",
        "method": "post",
        "path": "/payout-accounts",
        "permissions": [
            "payout-account:write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "updatePayoutAccount",
        "method": "patch",
        "path": "/payout-accounts/{id}",
        "permissions": [
            "payout-account:write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "disablePayoutAccount",
        "method": "post",
        "path": "/payout-accounts/{id}/disable",
        "permissions": [
            "payout-account:write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listPayouts",
        "method": "get",
        "path": "/payouts",
        "permissions": [
            "payout:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createPayout",
        "method": "post",
        "path": "/payouts",
        "permissions": [
            "payout:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getPayout",
        "method": "get",
        "path": "/payouts/{id}",
        "permissions": [
            "payout:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "cancelPayout",
        "method": "post",
        "path": "/payouts/{id}/cancel",
        "permissions": [
            "payout:cancel"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listSupportTickets",
        "method": "get",
        "path": "/support/tickets",
        "permissions": [
            "support:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createSupportTicket",
        "method": "post",
        "path": "/support/tickets",
        "permissions": [
            "support:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getSupportTicket",
        "method": "get",
        "path": "/support/tickets/{id}",
        "permissions": [
            "support:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "appendSupportMessage",
        "method": "post",
        "path": "/support/tickets/{id}/messages",
        "permissions": [
            "support:write"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getOperation",
        "method": "get",
        "path": "/operations/{id}",
        "permissions": [
            "operation:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "listSupplyReviewQueue",
        "method": "get",
        "path": "/ops/supply",
        "permissions": [
            "supply:review"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "decideSupply",
        "method": "post",
        "path": "/ops/supply/{id}/decisions",
        "permissions": [
            "supply:review"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listOpsPayouts",
        "method": "get",
        "path": "/ops/payouts",
        "permissions": [
            "payout:review"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "decidePayout",
        "method": "post",
        "path": "/ops/payouts/{id}/decisions",
        "permissions": [
            "payout:review"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listOpsRefunds",
        "method": "get",
        "path": "/ops/refunds",
        "permissions": [
            "refund:review"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "decideRefund",
        "method": "post",
        "path": "/ops/refunds/{id}/decisions",
        "permissions": [
            "refund:review"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "previewSettlement",
        "method": "post",
        "path": "/ops/settlements/preview",
        "permissions": [
            "settlement:prepare"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "getOpsSettlement",
        "method": "get",
        "path": "/ops/settlements/{id}",
        "permissions": [
            "settlement:review"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "publishSettlement",
        "method": "post",
        "path": "/ops/settlements/{id}/publish",
        "permissions": [
            "settlement:publish"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "releaseReserve",
        "method": "post",
        "path": "/ops/reserve-holds/{id}/release",
        "permissions": [
            "reserve:release"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listReconciliationCases",
        "method": "get",
        "path": "/ops/reconciliation-cases",
        "permissions": [
            "reconciliation:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "resolveReconciliationCase",
        "method": "post",
        "path": "/ops/reconciliation-cases/{id}/resolve",
        "permissions": [
            "reconciliation:resolve"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listRiskCases",
        "method": "get",
        "path": "/ops/risk/cases",
        "permissions": [
            "risk:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createRiskCase",
        "method": "post",
        "path": "/ops/risk/cases",
        "permissions": [
            "risk:create"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "decideRisk",
        "method": "post",
        "path": "/ops/risk/cases/{id}/decisions",
        "permissions": [
            "risk:decide"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listConfigVersions",
        "method": "get",
        "path": "/ops/config/versions",
        "permissions": [
            "config:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "createConfigDraft",
        "method": "post",
        "path": "/ops/config/versions",
        "permissions": [
            "config:prepare"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "decideConfig",
        "method": "post",
        "path": "/ops/config/versions/{id}/decisions",
        "permissions": [
            "config:approve"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "activateConfig",
        "method": "post",
        "path": "/ops/config/versions/{id}/activate",
        "permissions": [
            "config:activate"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "listAudit",
        "method": "get",
        "path": "/ops/audit",
        "permissions": [
            "audit:read"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "exportAudit",
        "method": "post",
        "path": "/ops/audit/exports",
        "permissions": [
            "audit:export"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "setEmergencyControl",
        "method": "post",
        "path": "/ops/emergency-controls",
        "permissions": [
            "incident:control"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "getOpsOperation",
        "method": "get",
        "path": "/ops/operations/{id}",
        "permissions": [
            "operation:review"
        ],
        "idempotency": {
            "mode": "read_only_no_financial_effect"
        },
        "stepup": false
    },
    {
        "id": "escalateSupport",
        "method": "post",
        "path": "/ops/support/tickets/{id}/escalate",
        "permissions": [
            "support:escalate"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": false
    },
    {
        "id": "createAdjustment",
        "method": "post",
        "path": "/ops/adjustments",
        "permissions": [
            "adjustment:prepare"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "decideAdjustment",
        "method": "post",
        "path": "/ops/adjustments/{id}/decisions",
        "permissions": [
            "adjustment:approve"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "postAdjustment",
        "method": "post",
        "path": "/ops/adjustments/{id}/post",
        "permissions": [
            "adjustment:post"
        ],
        "idempotency": {
            "mode": "required_header",
            "payload_hash": "sha256:JCS(validated-domain-command)",
            "permanent_business_unique": true,
            "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "stepup": true
    },
    {
        "id": "receivePaymentWebhook",
        "method": "post",
        "path": "/webhooks/payments/{provider}",
        "permissions": [],
        "idempotency": {
            "mode": "provider_event_identity",
            "permanent_business_unique": true
        },
        "stepup": false
    },
    {
        "id": "receivePayoutWebhook",
        "method": "post",
        "path": "/webhooks/payouts/{provider}",
        "permissions": [],
        "idempotency": {
            "mode": "provider_event_identity",
            "permanent_business_unique": true
        },
        "stepup": false
    },
    {
        "id": "ingestGatewayObservation",
        "method": "post",
        "path": "/internal/gateway-events",
        "permissions": [
            "usage-observation:ingest"
        ],
        "idempotency": {
            "mode": "event_namespace_and_digest"
        },
        "stepup": false
    }
] as const;
export const ifMatchOperations: ReadonlySet<string> = new Set(["updateProfile", "updatePreferences", "updateKey", "revokeKey", "rotateKey", "acceptQuote", "requestRefund", "updateSupplyPolicy", "pauseSupply", "resumeSupply", "revokeSupply", "updatePayoutAccount", "disablePayoutAccount", "cancelPayout", "appendSupportMessage", "decideSupply", "decidePayout", "decideRefund", "publishSettlement", "releaseReserve", "resolveReconciliationCase", "decideRisk", "decideConfig", "activateConfig", "escalateSupport", "decideAdjustment", "postAdjustment"]);

