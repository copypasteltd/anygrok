// Generated snapshot of docs/technical/contracts/platform-openapi.json. Do not edit by hand.
export const openapi = {
  "openapi": "3.1.0",
  "jsonSchemaDialect": "https://json-schema.org/draft/2020-12/schema",
  "info": {
    "title": "AnyGrok Platform Control Plane — Proposed Contract",
    "version": "0.3.0-draft",
    "description": "拟建平台API，不是Sub2API原生实现/当前运行服务。Native-first: no fork/no native DB writes/no CDC/no native outbox。仅公开模型白名单Caddy→native直通，不能经BFF二扣。金额与规则均为未批准配置引用，无实测PASS。"
  },
  "servers": [
    {
      "url": "https://app.anygrok.example/api/v1",
      "description": "保留.example非部署；ops独立origin，internal仅私网。"
    }
  ],
  "x-proposed-only": true,
  "x-stack": {
    "api": "TypeScript/NestJS 11/Fastify 5",
    "validation": "Zod 4 strict objects",
    "schema": "OpenAPI 3.1/JSON Schema 2020-12"
  },
  "x-default-production-gates": {
    "financial_consumption_posting": "off_without_per_item_receipt",
    "automatic_earnings_release": "off_without_per_item_receipt",
    "bonus_and_mixed_funding": "off",
    "native_runtime_verified": false
  },
  "x-state-mapping": {
    "credit_to_operation": {
      "queued": "queued",
      "submitting": "running",
      "applied": "succeeded",
      "result_unknown": "result_unknown",
      "definitively_not_applied": "definitively_not_applied",
      "conflict_quarantined": "conflict_quarantined"
    },
    "remote_effect_to_public": {
      "not_sent": "none",
      "may_have_sent": "unknown",
      "verified_success": "confirmed",
      "verified_not_applied": "none",
      "verified_without_decisive_receipt": "unknown"
    }
  },
  "paths": {
    "/public/catalog": {
      "get": {
        "operationId": "getPublicCatalog",
        "tags": [
          "public"
        ],
        "summary": "公开批准模型与价格",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Catalog"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/public/status": {
      "get": {
        "operationId": "getPublicStatus",
        "tags": [
          "public"
        ],
        "summary": "公开服务状态",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PublicStatus"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/auth/browser-context": {
      "get": {
        "operationId": "getBrowserContext",
        "tags": [
          "auth"
        ],
        "summary": "匿名浏览器CSRF上下文",
        "description": "只签发/更新防伪上下文cookie和CSRF，无登录/开户/资金副作用。响应no-store。",
        "security": [],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/BrowserContext"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/auth/x/sessions": {
      "post": {
        "operationId": "beginXLogin",
        "tags": [
          "auth"
        ],
        "summary": "建立X登录会话",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 能力门禁：X应用正式许可/PKCE/回调配置；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "csrfToken": []
          }
        ],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/LoginSession"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/LoginStart"
              }
            }
          }
        }
      }
    },
    "/auth/x/callback": {
      "get": {
        "operationId": "completeXLogin",
        "tags": [
          "auth"
        ],
        "summary": "X官方回调消费一次性state",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "protocol_single_use"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "state",
            "in": "query",
            "required": true,
            "schema": {
              "type": "string",
              "maxLength": 2048
            }
          },
          {
            "name": "code",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "maxLength": 8192
            }
          },
          {
            "name": "error",
            "in": "query",
            "required": false,
            "schema": {
              "type": "string",
              "maxLength": 80
            }
          }
        ],
        "responses": {
          "303": {
            "description": "验证state/匿名浏览器绑定/PKCE后建立平台session并回跳站内白名单；失败也只回跳受控错误页",
            "headers": {
              "Location": {
                "schema": {
                  "type": "string"
                },
                "description": "站内白名单相对路径"
              },
              "Set-Cookie": {
                "schema": {
                  "type": "string"
                },
                "description": "__Host-anygrok_session，Secure/HttpOnly/Path=/，SameSite=Lax；无Domain"
              }
            },
            "content": {
              "text/plain": {
                "schema": {
                  "type": "string"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/auth/logout": {
      "post": {
        "operationId": "logout",
        "tags": [
          "auth"
        ],
        "summary": "退出当前会话",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "session:revoke"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Empty"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Reason"
              }
            }
          }
        }
      }
    },
    "/me": {
      "get": {
        "operationId": "getMe",
        "tags": [
          "me"
        ],
        "summary": "本人身份与权限",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "self:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UserView"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "patch": {
        "operationId": "updateProfile",
        "tags": [
          "me"
        ],
        "summary": "修改本人展示资料",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "self:profile.write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UserView"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ProfilePatch"
              }
            }
          }
        }
      }
    },
    "/me/provisioning": {
      "get": {
        "operationId": "getProvisioning",
        "tags": [
          "me"
        ],
        "summary": "查询原开户意图",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "self:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Provisioning"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/me/sessions": {
      "get": {
        "operationId": "listSessions",
        "tags": [
          "me"
        ],
        "summary": "本人会话列表",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "session:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SessionsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/me/sessions/revoke": {
      "post": {
        "operationId": "revokeSessions",
        "tags": [
          "me"
        ],
        "summary": "撤销本人会话",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "session:revoke"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Empty"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SessionRevoke"
              }
            }
          }
        }
      }
    },
    "/me/step-up/options": {
      "post": {
        "operationId": "beginStepUp",
        "tags": [
          "me"
        ],
        "summary": "获取WebAuthn验证challenge",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "stepup:begin"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/WebAuthnOptions"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/StepUpOptionsRequest"
              }
            }
          }
        }
      }
    },
    "/me/step-up/verify": {
      "post": {
        "operationId": "verifyStepUp",
        "tags": [
          "me"
        ],
        "summary": "验证单次challenge",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "stepup:verify"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "protocol_single_use"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/StepUpReceipt"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/WebAuthnAssertion"
              }
            }
          }
        }
      }
    },
    "/me/authenticators/registration-options": {
      "post": {
        "operationId": "beginAuthenticatorEnrollment",
        "tags": [
          "me"
        ],
        "summary": "建立凭证注册ceremony",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 能力门禁：已有高保证证明或人工bootstrap审批；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "authenticator:enroll"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/WebAuthnOptions"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/EnrollmentStart"
              }
            }
          }
        }
      }
    },
    "/me/authenticators/complete": {
      "post": {
        "operationId": "completeAuthenticatorEnrollment",
        "tags": [
          "me"
        ],
        "summary": "完成凭证注册",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "authenticator:enroll"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "protocol_single_use"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Empty"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/WebAuthnRegistration"
              }
            }
          }
        }
      }
    },
    "/me/recovery-requests": {
      "post": {
        "operationId": "requestRecovery",
        "tags": [
          "me"
        ],
        "summary": "提交人工恢复核验",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "recovery:request"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupportTicket"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RecoveryRequest"
              }
            }
          }
        }
      }
    },
    "/me/agreements": {
      "get": {
        "operationId": "listAgreements",
        "tags": [
          "me"
        ],
        "summary": "本人已同意规则版本",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "self:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AgreementsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/me/notification-preferences": {
      "get": {
        "operationId": "getPreferences",
        "tags": [
          "me"
        ],
        "summary": "通知偏好",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "self:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/NotificationPreferences"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "patch": {
        "operationId": "updatePreferences",
        "tags": [
          "me"
        ],
        "summary": "修改非必要通知偏好",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "self:profile.write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/NotificationPreferences"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/NotificationPatch"
              }
            }
          }
        }
      }
    },
    "/consumer/catalog": {
      "get": {
        "operationId": "getConsumerCatalog",
        "tags": [
          "consumer"
        ],
        "summary": "当前主体批准目录",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "consumer:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Catalog"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/consumer/balance": {
      "get": {
        "operationId": "getBalance",
        "tags": [
          "consumer"
        ],
        "summary": "执行余额和平台资金分域",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "consumer:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Balance"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/consumer/keys": {
      "get": {
        "operationId": "listKeys",
        "tags": [
          "consumer"
        ],
        "summary": "本人Key引用列表",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "key:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/KeysPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "post": {
        "operationId": "createKey",
        "tags": [
          "consumer"
        ],
        "summary": "异步创建原生消费Key",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 能力门禁：native_user_delegation+strict幂等配置+全部Key显式standard组；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "key:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/KeyCreate"
              }
            }
          }
        },
        "x-operation-kind": "create_key"
      }
    },
    "/consumer/keys/{id}": {
      "get": {
        "operationId": "getKey",
        "tags": [
          "consumer"
        ],
        "summary": "本人Key详情",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "key:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/KeyRef"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "patch": {
        "operationId": "updateKey",
        "tags": [
          "consumer"
        ],
        "summary": "修改批准Key策略",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "key:update"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/KeyPatch"
              }
            }
          }
        },
        "x-operation-kind": "update_key"
      }
    },
    "/consumer/keys/{id}/revoke": {
      "post": {
        "operationId": "revokeKey",
        "tags": [
          "consumer"
        ],
        "summary": "撤销Key并查询生效",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "key:revoke"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Reason"
              }
            }
          }
        },
        "x-operation-kind": "revoke_key"
      }
    },
    "/consumer/keys/{id}/rotate": {
      "post": {
        "operationId": "rotateKey",
        "tags": [
          "consumer"
        ],
        "summary": "受控轮换Key",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "key:rotate"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/KeyRotate"
              }
            }
          }
        },
        "x-operation-kind": "rotate_key"
      }
    },
    "/consumer/keys/{id}/secret-delivery": {
      "post": {
        "operationId": "deliverKeySecret",
        "tags": [
          "consumer"
        ],
        "summary": "一次消费创建Key交付秘密",
        "description": "仅原创建actor/session与operation；短时加密信封消费一次，响应no-store且禁止缓存重放secret。Idempotency-Key重复只返回已交付冲突，不再次返回secret。拿不到回执撤销后重建；平台不长期保存明文。 必须核验绑定动作/目标/金额摘要的step-up。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "key:secret.deliver"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "single_delivery_no_secret_response_replay",
          "duplicate_response": "409 SECRET_ALREADY_DELIVERED"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SecretDelivery"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "410": {
            "$ref": "#/components/responses/410"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Reason"
              }
            }
          }
        }
      }
    },
    "/consumer/usage": {
      "get": {
        "operationId": "listUsage",
        "tags": [
          "consumer"
        ],
        "summary": "本人用量观测明细",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "usage:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          },
          {
            "$ref": "#/components/parameters/WindowStart"
          },
          {
            "$ref": "#/components/parameters/WindowEnd"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UsagePage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/consumer/usage-summary": {
      "get": {
        "operationId": "getUsageSummary",
        "tags": [
          "consumer"
        ],
        "summary": "分口径用量统计",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "usage:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/WindowStart"
          },
          {
            "$ref": "#/components/parameters/WindowEnd"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UsageSummary"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/consumer/usage-exports": {
      "post": {
        "operationId": "createUsageExport",
        "tags": [
          "consumer"
        ],
        "summary": "异步导出本人用量",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "usage:export"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ExportRequest"
              }
            }
          }
        },
        "x-operation-kind": "export"
      }
    },
    "/exports/{id}": {
      "get": {
        "operationId": "getExport",
        "tags": [
          "exports"
        ],
        "summary": "查询已授权导出",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "export:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Export"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "410": {
            "$ref": "#/components/responses/410"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/exports/{id}/content": {
      "get": {
        "operationId": "downloadExport",
        "tags": [
          "exports"
        ],
        "summary": "重新鉴权下载导出",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "export:download"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "仅同owner/用途/权限且ready未过期；no-store，Content-Disposition安全文件名，CSV公式防注入",
            "headers": {
              "Content-Disposition": {
                "schema": {
                  "type": "string"
                }
              },
              "Cache-Control": {
                "schema": {
                  "const": "no-store"
                }
              }
            },
            "content": {
              "text/csv": {
                "schema": {
                  "type": "string"
                }
              },
              "application/x-ndjson": {
                "schema": {
                  "type": "string"
                }
              }
            }
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "410": {
            "$ref": "#/components/responses/410"
          }
        }
      }
    },
    "/financial-quotes": {
      "post": {
        "operationId": "createQuote",
        "tags": [
          "financial-quotes"
        ],
        "summary": "签发冻结金额报价",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 能力门禁：币种/费用/渠道/条款已批准，首版赠金与混合来源关闭；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "quote:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Quote"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/QuoteRequest"
              }
            }
          }
        }
      }
    },
    "/financial-quotes/{id}/accept": {
      "post": {
        "operationId": "acceptQuote",
        "tags": [
          "financial-quotes"
        ],
        "summary": "接受报价版本与hash",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "quote:accept"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Quote"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/QuoteAccept"
              }
            }
          }
        }
      }
    },
    "/payments/orders": {
      "post": {
        "operationId": "createPaymentOrder",
        "tags": [
          "payments"
        ],
        "summary": "按已接受quote建立支付责任链",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 能力门禁：支付许可/原生入额strict安全/consumer ready；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payment:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/QuoteReference"
              }
            }
          }
        },
        "x-operation-kind": "create_payment"
      }
    },
    "/payments/orders/{id}": {
      "get": {
        "operationId": "getPaymentOrder",
        "tags": [
          "payments"
        ],
        "summary": "查询原支付订单",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "payment:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PaymentOrder"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/payments/orders/{id}/refund-requests": {
      "post": {
        "operationId": "requestRefund",
        "tags": [
          "payments"
        ],
        "summary": "申请原路退款核验",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "refund:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Refund"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RefundRequest"
              }
            }
          }
        }
      }
    },
    "/refunds/{id}": {
      "get": {
        "operationId": "getRefund",
        "tags": [
          "refunds"
        ],
        "summary": "查询原退款进展",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "refund:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Refund"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/credit-operations/{id}": {
      "get": {
        "operationId": "getCreditOperation",
        "tags": [
          "credit-operations"
        ],
        "summary": "仅查询平台原入额操作",
        "description": "纯读平台持久状态及已保存证据，不触发apply或假造native查询。无权威receipt时保持result_unknown/manual_hold，不能按余额差确认。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "credit:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CreditOperation"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/supply/applications": {
      "post": {
        "operationId": "createSupplyApplication",
        "tags": [
          "supply"
        ],
        "summary": "提交申请及协议版本",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:apply"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplyApplication"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyApplicationCreate"
              }
            }
          }
        }
      }
    },
    "/supply/applications/{id}": {
      "get": {
        "operationId": "getSupplyApplication",
        "tags": [
          "supply"
        ],
        "summary": "本人供给申请状态",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "supply:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplyApplication"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/supply/authorizations": {
      "post": {
        "operationId": "beginSupplyAuthorization",
        "tags": [
          "supply"
        ],
        "summary": "创建独立Grok授权会话",
        "description": "SA权限：当前主体拥有合格application；此时不要求已有resource。由专用privileged worker使用full_access native key且内部egress/path白名单与审批，不授予前端native特权。 必须核验绑定动作/目标/金额摘要的step-up。 能力门禁：合格application/session归属+正式OAuth许可+隔离路径已证明；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:authorization.begin"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplyAuthorization"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyAuthorizationCreate"
              }
            }
          }
        }
      }
    },
    "/supply/authorizations/{id}": {
      "get": {
        "operationId": "getSupplyAuthorization",
        "tags": [
          "supply"
        ],
        "summary": "查询授权会话",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "supply:authorization.read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplyAuthorization"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/supply/authorizations/{id}/complete": {
      "post": {
        "operationId": "completeSupplyAuthorization",
        "tags": [
          "supply"
        ],
        "summary": "校验code/state并隔离绑定",
        "description": "同会话一次性CAS和code/state摘要判重，无普通Idempotency-Key。重复同结果仅查询已存operation，不二次交换。generic account初始硬active/schedulable=true且后BindGroups，不承诺bodyfalse或原子quarantine；隔离未证时不exchange/create。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 能力门禁：所有Key显式standard且ungrouped/quarantine全路径不可达；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:authorization.complete"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "protocol_single_use"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyAuthorizationComplete"
              }
            }
          }
        },
        "x-operation-kind": "supply_authorize"
      }
    },
    "/supply/accounts": {
      "get": {
        "operationId": "listSupplyAccounts",
        "tags": [
          "supply"
        ],
        "summary": "本人资源列表",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "supply:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SuppliesPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/supply/accounts/{id}/status": {
      "get": {
        "operationId": "getSupplyStatus",
        "tags": [
          "supply"
        ],
        "summary": "资源健康与容量观测",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "supply:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplyStatus"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/supply/accounts/{id}/usage": {
      "get": {
        "operationId": "listSupplyUsage",
        "tags": [
          "supply"
        ],
        "summary": "本人资源匿名用量",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "supply:usage.read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          },
          {
            "$ref": "#/components/parameters/WindowStart"
          },
          {
            "$ref": "#/components/parameters/WindowEnd"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupplyUsagePage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/supply/accounts/{id}/policy": {
      "patch": {
        "operationId": "updateSupplyPolicy",
        "tags": [
          "supply"
        ],
        "summary": "更新可执行分享策略",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:policy.write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyPolicyPatch"
              }
            }
          }
        },
        "x-operation-kind": "supply_policy"
      }
    },
    "/supply/accounts/{id}/pause": {
      "post": {
        "operationId": "pauseSupply",
        "tags": [
          "supply"
        ],
        "summary": "pause资源并查询生效",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 能力门禁：native停止、缓存传播与保守排空可证明；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:pause"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyAction"
              }
            }
          }
        },
        "x-operation-kind": "supply_pause"
      }
    },
    "/supply/accounts/{id}/resume": {
      "post": {
        "operationId": "resumeSupply",
        "tags": [
          "supply"
        ],
        "summary": "resume资源并查询生效",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 能力门禁：所有授权/资格/paid/关联池隔离重新验证；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:resume"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyAction"
              }
            }
          }
        },
        "x-operation-kind": "supply_resume"
      }
    },
    "/supply/accounts/{id}/revoke": {
      "post": {
        "operationId": "revokeSupply",
        "tags": [
          "supply"
        ],
        "summary": "revoke资源并查询生效",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 能力门禁：native停止、缓存传播与保守排空可证明；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:revoke"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyAction"
              }
            }
          }
        },
        "x-operation-kind": "supply_revoke"
      }
    },
    "/earnings": {
      "get": {
        "operationId": "getEarnings",
        "tags": [
          "earnings"
        ],
        "summary": "本人收益金额分区",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "earnings:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Earnings"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/settlements": {
      "get": {
        "operationId": "listSettlements",
        "tags": [
          "settlements"
        ],
        "summary": "本人结算单",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "settlement:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SettlementsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/settlements/{id}": {
      "get": {
        "operationId": "getSettlement",
        "tags": [
          "settlements"
        ],
        "summary": "本人结算快照",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "settlement:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Settlement"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/settlements/{id}/lines": {
      "get": {
        "operationId": "listSettlementLines",
        "tags": [
          "settlements"
        ],
        "summary": "本人结算明细",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "settlement:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SettlementLinesPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/settlements/{id}/exports": {
      "post": {
        "operationId": "exportSettlement",
        "tags": [
          "settlements"
        ],
        "summary": "导出本人结算单",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "settlement:export"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ExportRequest"
              }
            }
          }
        },
        "x-operation-kind": "export"
      }
    },
    "/payout-accounts": {
      "get": {
        "operationId": "listPayoutAccounts",
        "tags": [
          "payout-accounts"
        ],
        "summary": "本人收款资料版本",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "payout-account:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayoutAccountsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "post": {
        "operationId": "createPayoutAccount",
        "tags": [
          "payout-accounts"
        ],
        "summary": "登记批准渠道托管收款引用",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 能力门禁：出款渠道/地区/KYC/税务及受益人已批准；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payout-account:write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayoutAccount"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PayoutAccountCreate"
              }
            }
          }
        }
      }
    },
    "/payout-accounts/{id}": {
      "patch": {
        "operationId": "updatePayoutAccount",
        "tags": [
          "payout-accounts"
        ],
        "summary": "新增不可变收款版本",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payout-account:write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayoutAccount"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/PayoutAccountCreate"
              }
            }
          }
        }
      }
    },
    "/payout-accounts/{id}/disable": {
      "post": {
        "operationId": "disablePayoutAccount",
        "tags": [
          "payout-accounts"
        ],
        "summary": "禁止未来选用该收款资料",
        "description": "不改变已确认quote/payout的destination快照，不释放unknown占款。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payout-account:write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayoutAccount"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Reason"
              }
            }
          }
        }
      }
    },
    "/payouts": {
      "get": {
        "operationId": "listPayouts",
        "tags": [
          "payouts"
        ],
        "summary": "本人提现进度",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "payout:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayoutsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "post": {
        "operationId": "createPayout",
        "tags": [
          "payouts"
        ],
        "summary": "按quote原子占款并提交复核",
        "description": "202之前本地事务需成功占用available→withdrawal_reserved并保存唯一提现单/outbox；还未发生渠道现金成功。已发送/unknown绝不释放后新发。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 能力门禁：已释放可用应付、有效quote/destination版本、完整证据及出款许可；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payout:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/QuoteReference"
              }
            }
          }
        },
        "x-operation-kind": "payout"
      }
    },
    "/payouts/{id}": {
      "get": {
        "operationId": "getPayout",
        "tags": [
          "payouts"
        ],
        "summary": "查询原提现责任链",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "payout:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Payout"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/payouts/{id}/cancel": {
      "post": {
        "operationId": "cancelPayout",
        "tags": [
          "payouts"
        ],
        "summary": "申请取消原提现",
        "description": "取消请求不是cancelled。只有原子撤销发送权且证明未可能发送，或渠道终局未付/取消证据才释放；unknown继续占款。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payout:cancel"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Reason"
              }
            }
          }
        },
        "x-operation-kind": "payout_cancel"
      }
    },
    "/support/tickets": {
      "get": {
        "operationId": "listSupportTickets",
        "tags": [
          "support"
        ],
        "summary": "本人合规工单",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "support:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupportPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      },
      "post": {
        "operationId": "createSupportTicket",
        "tags": [
          "support"
        ],
        "summary": "创建引用化工单",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "support:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupportTicket"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupportCreate"
              }
            }
          }
        }
      }
    },
    "/support/tickets/{id}": {
      "get": {
        "operationId": "getSupportTicket",
        "tags": [
          "support"
        ],
        "summary": "本人工单",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "support:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupportTicket"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/support/tickets/{id}/messages": {
      "post": {
        "operationId": "appendSupportMessage",
        "tags": [
          "support"
        ],
        "summary": "追加纯文本消息",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "cookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "support:write"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/SupportMessage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupportMessageCreate"
              }
            }
          }
        }
      }
    },
    "/operations/{id}": {
      "get": {
        "operationId": "getOperation",
        "tags": [
          "operations"
        ],
        "summary": "纯查询本人原异步操作",
        "description": "仅归属actor/consumer/resource受益范围内投影，secret永不放result_ref；GET不能重发远端写或推进金融效果。",
        "security": [
          {
            "cookieAuth": []
          }
        ],
        "x-permissions": [
          "operation:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Operation"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        }
      }
    },
    "/ops/supply": {
      "get": {
        "operationId": "listSupplyReviewQueue",
        "tags": [
          "Operations"
        ],
        "summary": "职责内供给审核队列",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "supply:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/QueuePage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/supply/{id}/decisions": {
      "post": {
        "operationId": "decideSupply",
        "tags": [
          "Operations"
        ],
        "summary": "供给审核/激活/暂停决定",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 能力门禁：非自身受益、双人复核、许可/隔离/隐私证据齐备；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "supply:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SupplyDecision"
              }
            }
          }
        },
        "x-operation-kind": "supply_activate",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/payouts": {
      "get": {
        "operationId": "listOpsPayouts",
        "tags": [
          "Operations"
        ],
        "summary": "财务提现队列",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "payout:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayoutsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/payouts/{id}/decisions": {
      "post": {
        "operationId": "decidePayout",
        "tags": [
          "Operations"
        ],
        "summary": "分权审批原提现",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 能力门禁：非本人受益/经办复核分离/quote和版本有效；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "payout:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Decision"
              }
            }
          }
        },
        "x-operation-kind": "payout",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/refunds": {
      "get": {
        "operationId": "listOpsRefunds",
        "tags": [
          "Operations"
        ],
        "summary": "原退款审核队列",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "refund:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RefundsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/refunds/{id}/decisions": {
      "post": {
        "operationId": "decideRefund",
        "tags": [
          "Operations"
        ],
        "summary": "审核且安全控制原退款",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 能力门禁：来源占用/安全额度回收/无悬而未决原款责任；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "refund:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Decision"
              }
            }
          }
        },
        "x-operation-kind": "refund",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/settlements/preview": {
      "post": {
        "operationId": "previewSettlement",
        "tags": [
          "Operations"
        ],
        "summary": "冻结证据水位建立结算预览",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "settlement:prepare"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SettlementPreviewRequest"
              }
            }
          }
        },
        "x-operation-kind": "settlement_preview",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/settlements/{id}": {
      "get": {
        "operationId": "getOpsSettlement",
        "tags": [
          "Operations"
        ],
        "summary": "财务结算预览/终版",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "settlement:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Settlement"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/settlements/{id}/publish": {
      "post": {
        "operationId": "publishSettlement",
        "tags": [
          "Operations"
        ],
        "summary": "分权发布冻结结算快照",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 能力门禁：逐笔扣款/实付来源/所有权/规则/贡献证据完整；自动收益释放默认off；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "settlement:publish"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/SettlementPublish"
              }
            }
          }
        },
        "x-operation-kind": "settlement_publish",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/reserve-holds/{id}/release": {
      "post": {
        "operationId": "releaseReserve",
        "tags": [
          "Operations"
        ],
        "summary": "复核释放原风险保留",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 能力门禁：可验证的原hold/金额/应付和批准释放规则；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "reserve:release"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ActionWithEvidence"
              }
            }
          }
        },
        "x-operation-kind": "reserve_release",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/reconciliation-cases": {
      "get": {
        "operationId": "listReconciliationCases",
        "tags": [
          "Operations"
        ],
        "summary": "对账差异队列",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "reconciliation:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CasesPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/reconciliation-cases/{id}/resolve": {
      "post": {
        "operationId": "resolveReconciliationCase",
        "tags": [
          "Operations"
        ],
        "summary": "依据原证据提出/完成收敛",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "reconciliation:resolve"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ReconciliationResolution"
              }
            }
          }
        },
        "x-operation-kind": "reconciliation",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/risk/cases": {
      "get": {
        "operationId": "listRiskCases",
        "tags": [
          "Operations"
        ],
        "summary": "风控职责队列",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "risk:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RisksPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      },
      "post": {
        "operationId": "createRiskCase",
        "tags": [
          "Operations"
        ],
        "summary": "建立风险case及屏障意图",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "risk:create"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/RiskCase"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/RiskCaseCreate"
              }
            }
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/risk/cases/{id}/decisions": {
      "post": {
        "operationId": "decideRisk",
        "tags": [
          "Operations"
        ],
        "summary": "审核风险保持/解除",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "risk:decide"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Decision"
              }
            }
          }
        },
        "x-operation-kind": "risk_decision",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/config/versions": {
      "get": {
        "operationId": "listConfigVersions",
        "tags": [
          "Operations"
        ],
        "summary": "配置版本与审批状态",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "config:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ConfigsPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      },
      "post": {
        "operationId": "createConfigDraft",
        "tags": [
          "Operations"
        ],
        "summary": "创建受控配置草案",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "config:prepare"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ConfigVersion"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ConfigDraft"
              }
            }
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/config/versions/{id}/decisions": {
      "post": {
        "operationId": "decideConfig",
        "tags": [
          "Operations"
        ],
        "summary": "分权审批冻结配置",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "config:approve"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ConfigVersion"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Decision"
              }
            }
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/config/versions/{id}/activate": {
      "post": {
        "operationId": "activateConfig",
        "tags": [
          "Operations"
        ],
        "summary": "按批准维护计划生效",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 能力门禁：维护窗/native回读/批准范围/不扩权；未通过返回CAPABILITY_UNAVAILABLE，不能使用mock冒充生产成功。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "config:activate"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ConfigActivate"
              }
            }
          }
        },
        "x-operation-kind": "config_activate",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/audit": {
      "get": {
        "operationId": "listAudit",
        "tags": [
          "Operations"
        ],
        "summary": "职责内不可变审计",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "audit:read"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "$ref": "#/components/parameters/Cursor"
          },
          {
            "$ref": "#/components/parameters/Limit"
          },
          {
            "$ref": "#/components/parameters/WindowStart"
          },
          {
            "$ref": "#/components/parameters/WindowEnd"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/AuditPage"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/audit/exports": {
      "post": {
        "operationId": "exportAudit",
        "tags": [
          "Operations"
        ],
        "summary": "受控审计导出",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "audit:export"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ExportRequest"
              }
            }
          }
        },
        "x-operation-kind": "export",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/emergency-controls": {
      "post": {
        "operationId": "setEmergencyControl",
        "tags": [
          "Operations"
        ],
        "summary": "停用/恢复指定新业务能力",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "incident:control"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/EmergencyControl"
              }
            }
          }
        },
        "x-operation-kind": "emergency_control",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/operations/{id}": {
      "get": {
        "operationId": "getOpsOperation",
        "tags": [
          "Operations"
        ],
        "summary": "职责内原异步操作",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 仅ops origin与独立ops session audience，职责和目标范围均需检查。",
        "security": [
          {
            "opsCookieAuth": []
          }
        ],
        "x-permissions": [
          "operation:review"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "read_only_no_financial_effect"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Operation"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/support/tickets/{id}/escalate": {
      "post": {
        "operationId": "escalateSupport",
        "tags": [
          "Operations"
        ],
        "summary": "升级为受控账务/风险case",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "support:escalate"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ActionWithEvidence"
              }
            }
          }
        },
        "x-operation-kind": "support_escalation",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/adjustments": {
      "post": {
        "operationId": "createAdjustment",
        "tags": [
          "Operations"
        ],
        "summary": "创建原单关联调整提案",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "adjustment:prepare"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "201": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Adjustment"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/AdjustmentCreate"
              }
            }
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/adjustments/{id}/decisions": {
      "post": {
        "operationId": "decideAdjustment",
        "tags": [
          "Operations"
        ],
        "summary": "分权批准不可变调整",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "adjustment:approve"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Adjustment"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/Decision"
              }
            }
          }
        },
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/ops/adjustments/{id}/post": {
      "post": {
        "operationId": "postAdjustment",
        "tags": [
          "Operations"
        ],
        "summary": "唯一记账批准调整",
        "description": "拟建AnyGrok控制面契约，不是Sub2API原生端点。 202只在本地事务和持久化意图成功后返回；工作进程、外部调用与终态另行收敛。 必须核验绑定动作/目标/金额摘要的step-up。 If-Match只保护本地版本，native无CAS时需写前/写后核验及独立lease。 仅ops origin与独立ops session audience，职责和目标范围均需检查。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "opsCookieAuth": [],
            "csrfToken": []
          }
        ],
        "x-permissions": [
          "adjustment:post"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "required_header",
          "payload_hash": "sha256:JCS(validated-domain-command)",
          "permanent_business_unique": true,
          "native_write_replay": "never_automatic_after_maybe_sent"
        },
        "x-step-up-required": true,
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "format": "uuid"
            }
          },
          {
            "$ref": "#/components/parameters/IdempotencyKey"
          },
          {
            "$ref": "#/components/parameters/IfMatch"
          },
          {
            "$ref": "#/components/parameters/StepUp"
          }
        ],
        "responses": {
          "202": {
            "description": "已可靠持久化操作意图/outbox；不表示完成，按Location查询",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "Location": {
                "$ref": "#/components/headers/Location"
              },
              "Retry-After": {
                "$ref": "#/components/headers/RetryAfter"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Accepted"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "412": {
            "$ref": "#/components/responses/412"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "428": {
            "$ref": "#/components/responses/428"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/ActionWithEvidence"
              }
            }
          }
        },
        "x-operation-kind": "adjustment",
        "servers": [
          {
            "url": "https://ops.anygrok.example/api/v1",
            "description": "VPN/批准身份网关后、独立ops session；SSO接入协议未定不开放。"
          }
        ]
      }
    },
    "/webhooks/payments/{provider}": {
      "post": {
        "operationId": "receivePaymentWebhook",
        "tags": [
          "webhooks"
        ],
        "summary": "验签接收批准渠道原始通知",
        "description": "不是匿名资金入口。按provider+environment+merchant/payee配置的正式协议对raw bytes验签并永久防重放，不发明通用签名头/算法。未选定渠道/ack协议时503，不可启用。有效签名仍需原订单/金额/币种/受益人匹配。可靠inbox后才ack，原始体受控留证、不记普通日志。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "provider_event_identity",
          "permanent_business_unique": true
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "provider",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9_-]{1,63}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "仅已可靠持久化inbox/重复结果才可按批准provider协议ack；本示例是平台抽象，最终wire ack须渠道契约锁定",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/WebhookReceipt"
                }
              },
              "text/plain": {
                "schema": {
                  "type": "string"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "x-authentication": {
          "type": "provider-specific-raw-body-signature",
          "configuration_required": true,
          "ip_allowlist_not_sufficient": true
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "description": "渠道正式原始JSON，验签前不做重序列化"
              }
            },
            "application/octet-stream": {
              "schema": {
                "type": "string",
                "description": "渠道正式原始字节"
              }
            }
          }
        }
      }
    },
    "/webhooks/payouts/{provider}": {
      "post": {
        "operationId": "receivePayoutWebhook",
        "tags": [
          "webhooks"
        ],
        "summary": "验签接收批准渠道原始通知",
        "description": "不是匿名资金入口。按provider+environment+merchant/payee配置的正式协议对raw bytes验签并永久防重放，不发明通用签名头/算法。未选定渠道/ack协议时503，不可启用。有效签名仍需原订单/金额/币种/受益人匹配。可靠inbox后才ack，原始体受控留证、不记普通日志。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [],
        "x-permissions": [],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "provider_event_identity",
          "permanent_business_unique": true
        },
        "x-step-up-required": false,
        "parameters": [
          {
            "name": "provider",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string",
              "pattern": "^[a-z][a-z0-9_-]{1,63}$"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "仅已可靠持久化inbox/重复结果才可按批准provider协议ack；本示例是平台抽象，最终wire ack须渠道契约锁定",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/WebhookReceipt"
                }
              },
              "text/plain": {
                "schema": {
                  "type": "string"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "x-authentication": {
          "type": "provider-specific-raw-body-signature",
          "configuration_required": true,
          "ip_allowlist_not_sufficient": true
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "description": "渠道正式原始JSON，验签前不做重序列化"
              }
            },
            "application/octet-stream": {
              "schema": {
                "type": "string",
                "description": "渠道正式原始字节"
              }
            }
          }
        }
      }
    },
    "/internal/gateway-events": {
      "post": {
        "operationId": "ingestGatewayObservation",
        "tags": [
          "internal"
        ],
        "summary": "内网接收平台轮询归一化观测",
        "description": "私网+service Bearer+mutualTLS；只允许固定实例/epoch/adapter/schema。事件由AnyGrok poller产生，不是native原子webhook；不可凭该入口直接生成posted消费或释放收益。transport与economic去重分开，异摘要隔离。 若涉及原生写，单次提交；可能已发送后超时/5xx不自动同键重试，仅查回或manual_hold。",
        "security": [
          {
            "serviceBearer": [],
            "mutualTLS": []
          }
        ],
        "x-permissions": [
          "usage-observation:ingest"
        ],
        "x-implementation-status": "proposed",
        "x-idempotency": {
          "mode": "event_namespace_and_digest"
        },
        "x-step-up-required": false,
        "parameters": [],
        "responses": {
          "200": {
            "description": "领域投影或本地持久化结果",
            "headers": {
              "X-Request-Id": {
                "$ref": "#/components/headers/RequestId"
              },
              "Cache-Control": {
                "$ref": "#/components/headers/CacheControl"
              },
              "ETag": {
                "$ref": "#/components/headers/ETag"
              }
            },
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/IngestReceipt"
                }
              }
            }
          },
          "400": {
            "$ref": "#/components/responses/400"
          },
          "401": {
            "$ref": "#/components/responses/401"
          },
          "403": {
            "$ref": "#/components/responses/403"
          },
          "404": {
            "$ref": "#/components/responses/404"
          },
          "409": {
            "$ref": "#/components/responses/409"
          },
          "422": {
            "$ref": "#/components/responses/422"
          },
          "429": {
            "$ref": "#/components/responses/429"
          },
          "503": {
            "$ref": "#/components/responses/503"
          }
        },
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/InternalUsageObservation"
              }
            }
          }
        },
        "x-network": "private-only",
        "x-native-atomic-event": false,
        "servers": [
          {
            "url": "https://control.anygrok.internal/api/v1",
            "description": "仅批准私网+mTLS"
          }
        ]
      }
    }
  },
  "components": {
    "schemas": {
      "Id": {
        "type": "string",
        "format": "uuid"
      },
      "Version": {
        "type": "string",
        "pattern": "^[1-9][0-9]*$"
      },
      "Decimal": {
        "type": "string",
        "pattern": "^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$",
        "maxLength": 96,
        "description": "规范化十进制字符串；不用指数/NaN/Infinity/+号；服务端拒绝负零并去除非必要尾零。scale按批准版本验证，严禁Number转换。"
      },
      "Digest": {
        "type": "string",
        "pattern": "^sha256:[a-f0-9]{64}$",
        "description": "Public sha256:<64lowercasehex> ↔ DB digest256 bare64hex: validate then explicit strip/add sha256: prefix; no numeric conversion."
      },
      "Timestamp": {
        "type": "string",
        "format": "date-time",
        "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
      },
      "Money": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "amount": {
            "type": "string",
            "pattern": "^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$",
            "maxLength": 96,
            "description": "规范化十进制字符串；不用指数/NaN/Infinity/+号；服务端拒绝负零并去除非必要尾零。scale按批准版本验证，严禁Number转换。"
          },
          "currency_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "monetary_scale_version_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "amount",
          "currency_config_id",
          "monetary_scale_version_id"
        ],
        "description": "平台金额对象；可表达负执行余额/调整。币种、scale、舍入由已批准配置指定，不从示例推断。输入支付/提现还须严格大于零。"
      },
      "ExternalRef": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "environment": {
            "type": "string",
            "enum": [
              "development",
              "test",
              "staging",
              "production"
            ]
          },
          "gateway_instance_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128,
            "description": "物理instance_key的稳定引用"
          },
          "gateway_epoch": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128,
            "description": "物理integration_instances.generation稳定字符串映射；重启不变，重建世代更新；不是binding_epoch"
          },
          "object_type": {
            "type": "string",
            "enum": [
              "user",
              "api_key",
              "account",
              "group",
              "usage_log"
            ]
          },
          "external_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          }
        },
        "required": [
          "environment",
          "gateway_instance_id",
          "gateway_epoch",
          "object_type",
          "external_id"
        ],
        "description": "仅adapter/internal使用；environment+instance+epoch+type+id唯一。commit不是epoch。"
      },
      "Error": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "error": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "code": {
                "type": "string",
                "pattern": "^[A-Z][A-Z0-9_]+$"
              },
              "message": {
                "type": "string",
                "maxLength": 300
              },
              "request_id": {
                "type": "string",
                "format": "uuid"
              },
              "operation_id": {
                "anyOf": [
                  {
                    "type": "string",
                    "format": "uuid"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "effect_state": {
                "type": "string",
                "enum": [
                  "none",
                  "confirmed",
                  "unknown"
                ]
              },
              "retry": {
                "type": "string",
                "enum": [
                  "never",
                  "same_operation",
                  "query_original_operation",
                  "after_user_action"
                ]
              },
              "details": {
                "type": "array",
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "properties": {
                    "field": {
                      "anyOf": [
                        {
                          "type": "string"
                        },
                        {
                          "type": "null"
                        }
                      ]
                    },
                    "reason_code": {
                      "type": "string"
                    }
                  },
                  "required": [
                    "field",
                    "reason_code"
                  ]
                }
              }
            },
            "required": [
              "code",
              "message",
              "request_id",
              "operation_id",
              "effect_state",
              "retry",
              "details"
            ]
          }
        },
        "required": [
          "error"
        ]
      },
      "CreditState": {
        "type": "string",
        "enum": [
          "queued",
          "submitting",
          "applied",
          "result_unknown",
          "definitively_not_applied",
          "conflict_quarantined"
        ]
      },
      "Operation": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "operation_id": {
            "type": "string",
            "format": "uuid"
          },
          "kind": {
            "type": "string",
            "enum": [
              "provision_consumer",
              "create_key",
              "update_key",
              "revoke_key",
              "rotate_key",
              "credit",
              "create_payment",
              "refund",
              "supply_authorize",
              "supply_policy",
              "supply_activate",
              "supply_pause",
              "supply_resume",
              "supply_revoke",
              "export",
              "settlement_preview",
              "settlement_publish",
              "reserve_release",
              "payout",
              "payout_cancel",
              "reconciliation",
              "risk_decision",
              "config_activate",
              "adjustment",
              "support_escalation",
              "emergency_control"
            ]
          },
          "status": {
            "type": "string",
            "enum": [
              "queued",
              "running",
              "succeeded",
              "definitively_not_applied",
              "result_unknown",
              "conflict_quarantined"
            ]
          },
          "effect_state": {
            "type": "string",
            "enum": [
              "none",
              "confirmed",
              "unknown"
            ]
          },
          "credit_state": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/CreditState"
              },
              {
                "type": "null"
              }
            ]
          },
          "manual_hold": {
            "type": "boolean",
            "description": "由processing_disposition=manual_hold派生的兼容展示标记；非经济状态。"
          },
          "handling_case_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "subject_type": {
            "type": "string"
          },
          "subject_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "resource_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "binding_epoch": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Version"
              },
              {
                "type": "null"
              }
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "updated_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "status_url": {
            "type": "string",
            "pattern": "^/api/v1/(ops/)?operations/[A-Za-z0-9_-]+$"
          },
          "result_ref": {
            "anyOf": [
              {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "type": {
                    "type": "string"
                  },
                  "id": {
                    "type": "string",
                    "format": "uuid"
                  }
                },
                "required": [
                  "type",
                  "id"
                ]
              },
              {
                "type": "null"
              }
            ]
          },
          "error": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Error"
              },
              {
                "type": "null"
              }
            ]
          },
          "processing_disposition": {
            "type": "string",
            "enum": [
              "normal",
              "manual_hold",
              "blocked"
            ]
          }
        },
        "required": [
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
        "description": "异步受理记录，不是native原操作查询。status只描述kind指定动作；金融/供给领域终态由各自对象决定。manual_hold不是经济终态。"
      },
      "Accepted": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "operation": {
            "$ref": "#/components/schemas/Operation"
          }
        },
        "required": [
          "operation"
        ]
      },
      "Empty": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "ok": {
            "const": true
          }
        },
        "required": [
          "ok"
        ]
      },
      "Reason": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "reason_code": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "comment": {
            "type": "string",
            "maxLength": 1000
          }
        },
        "required": [
          "reason_code"
        ]
      },
      "ActionWithEvidence": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "reason_code": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "reason_code",
          "evidence_refs",
          "approval_ids"
        ]
      },
      "BrowserContext": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "csrf_token": {
            "type": "string",
            "minLength": 32,
            "maxLength": 256
          },
          "audience": {
            "type": "string",
            "enum": [
              "app",
              "ops"
            ]
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "csrf_token",
          "audience",
          "expires_at"
        ],
        "description": "仅返回与当前匿名/认证cookie绑定的CSRF token，不返回session secret。"
      },
      "LoginStart": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "return_to": {
            "type": "string",
            "pattern": "^/[A-Za-z0-9/_?=&%-]*$",
            "maxLength": 1024
          }
        },
        "required": [
          "return_to"
        ]
      },
      "LoginSession": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "login_session_id": {
            "type": "string",
            "format": "uuid"
          },
          "authorization_url": {
            "type": "string",
            "format": "uri",
            "description": "仅服务端批准的官方origin；敏感query不可日志/埋点"
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "login_session_id",
          "authorization_url",
          "expires_at"
        ]
      },
      "UserView": {
        "type": "object",
        "additionalProperties": false,
        "x-runtime-change": {
          "version": "0.4.0",
          "change": "UserView.consumer_id permits UUID or null while remaining required",
          "reason": "An authenticated operator or an identity without a provisioned consumer has no consumer_id; never fabricate a consumer identity."
        },
        "properties": {
          "user_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ],
            "description": "未建立消费主体的已认证身份（包括纯运营身份）为null；不可伪造consumer，不代表绕过消费开户/归属门禁。"
          },
          "display_name": {
            "type": "string",
            "maxLength": 80
          },
          "locale": {
            "type": "string",
            "maxLength": 35
          },
          "roles": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "permissions": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "account_state": {
            "type": "string",
            "enum": [
              "active",
              "restricted",
              "closed_for_new_business"
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "user_id",
          "consumer_id",
          "display_name",
          "locale",
          "roles",
          "permissions",
          "account_state",
          "revision"
        ],
        "description": "不包含X token、native login/JWT、上游subject和内部ID。"
      },
      "ProfilePatch": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "display_name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "locale": {
            "type": "string",
            "maxLength": 35
          }
        },
        "required": [],
        "description": "至少一个字段；显示名变更不变更身份或受益人。"
      },
      "Provisioning": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "absent",
              "provisioning",
              "ready",
              "sync_failed",
              "result_unknown",
              "restricted",
              "closed_for_new_business"
            ]
          },
          "operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "consumer_id",
          "status",
          "operation_id",
          "observed_at",
          "blocking_reasons"
        ]
      },
      "Session": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "session_id": {
            "type": "string",
            "format": "uuid"
          },
          "is_current": {
            "type": "boolean"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "last_active_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "device_label": {
            "type": "string",
            "maxLength": 120
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "session_id",
          "is_current",
          "created_at",
          "last_active_at",
          "expires_at",
          "device_label",
          "revision"
        ],
        "description": "不包含cookie/session secret/完整IP。"
      },
      "SessionRevoke": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "target": {
            "type": "string",
            "enum": [
              "one",
              "others",
              "all"
            ]
          },
          "session_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "target"
        ],
        "description": "target=one时session_id必填且本人拥有；其他target拒绝session_id。revoke all清当前cookie。"
      },
      "StepUpOptionsRequest": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "action": {
            "type": "string"
          },
          "target_type": {
            "type": "string"
          },
          "target_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "intent_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          }
        },
        "required": [
          "action",
          "target_type",
          "target_id",
          "intent_digest"
        ],
        "description": "动作/目标/受益人/金额摘要绑定；非任意通行证。"
      },
      "WebAuthnOptions": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "ceremony_id": {
            "type": "string",
            "format": "uuid"
          },
          "challenge": {
            "type": "string",
            "minLength": 16,
            "maxLength": 512
          },
          "rp_id": {
            "type": "string",
            "maxLength": 253
          },
          "allow_credential_ids": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "user_verification": {
            "const": "required"
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "ceremony_id",
          "challenge",
          "rp_id",
          "allow_credential_ids",
          "user_verification",
          "expires_at"
        ]
      },
      "WebAuthnAssertion": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "ceremony_id": {
            "type": "string",
            "format": "uuid"
          },
          "credential_id": {
            "type": "string",
            "maxLength": 2048
          },
          "client_data_json": {
            "type": "string",
            "maxLength": 16384
          },
          "authenticator_data": {
            "type": "string",
            "maxLength": 16384
          },
          "signature": {
            "type": "string",
            "maxLength": 16384
          },
          "user_handle": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "ceremony_id",
          "credential_id",
          "client_data_json",
          "authenticator_data",
          "signature",
          "user_handle"
        ]
      },
      "StepUpReceipt": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "step_up_id": {
            "type": "string",
            "format": "uuid"
          },
          "action": {
            "type": "string"
          },
          "target_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "intent_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "step_up_id",
          "action",
          "target_id",
          "intent_digest",
          "expires_at"
        ],
        "description": "服务端证据与actor/session/audience绑定；每个受保护命令消费/绑定一次。"
      },
      "EnrollmentStart": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "device_label": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "bootstrap_approval_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "device_label"
        ],
        "description": "无既有高保证凭证时必须批准bootstrap/recovery，普通X登录不自动充分。"
      },
      "WebAuthnRegistration": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "ceremony_id": {
            "type": "string",
            "format": "uuid"
          },
          "credential_id": {
            "type": "string",
            "maxLength": 2048
          },
          "client_data_json": {
            "type": "string",
            "maxLength": 16384
          },
          "attestation_object": {
            "type": "string",
            "maxLength": 65536
          },
          "device_label": {
            "type": "string",
            "maxLength": 80
          }
        },
        "required": [
          "ceremony_id",
          "credential_id",
          "client_data_json",
          "attestation_object",
          "device_label"
        ]
      },
      "NotificationPreferences": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "marketing_opt_in": {
            "type": "boolean"
          },
          "product_updates": {
            "type": "boolean"
          },
          "security_required": {
            "const": true
          },
          "financial_required": {
            "const": true
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "marketing_opt_in",
          "product_updates",
          "security_required",
          "financial_required",
          "revision"
        ]
      },
      "NotificationPatch": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "marketing_opt_in": {
            "type": "boolean"
          },
          "product_updates": {
            "type": "boolean"
          }
        },
        "required": [],
        "description": "至少一个字段，不能关闭必要安全/财务通知。"
      },
      "Agreement": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "agreement_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "purpose": {
            "type": "string"
          },
          "digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "accepted_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "agreement_version_id",
          "purpose",
          "digest",
          "accepted_at"
        ]
      },
      "RecoveryRequest": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "contact_channel_ref": {
            "type": "string",
            "format": "uuid"
          },
          "reason_code": {
            "type": "string",
            "maxLength": 80
          }
        },
        "required": [
          "contact_channel_ref",
          "reason_code"
        ],
        "description": "创建人工核验case，不签发新session/凭证；不凭昵称恢复。"
      },
      "CatalogItem": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "model_id": {
            "type": "string",
            "format": "uuid"
          },
          "display_name": {
            "type": "string"
          },
          "protocols": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "pricing_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "currency_config_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "prices": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "unit": {
                  "type": "string"
                },
                "price": {
                  "$ref": "#/components/schemas/Money"
                }
              },
              "required": [
                "unit",
                "price"
              ]
            }
          },
          "capability_status": {
            "type": "string",
            "enum": [
              "unavailable",
              "pending_verification",
              "approved"
            ]
          },
          "effective_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "limitations": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "model_id",
          "display_name",
          "protocols",
          "pricing_version_id",
          "currency_config_id",
          "prices",
          "capability_status",
          "effective_at",
          "limitations"
        ]
      },
      "Catalog": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "catalog_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/CatalogItem"
            }
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "stale": {
            "type": "boolean"
          }
        },
        "required": [
          "catalog_version_id",
          "digest",
          "items",
          "observed_at",
          "stale"
        ],
        "description": "仅批准能力可售；价格权威native，平台版本为经维护窗核验的只读快照。"
      },
      "PublicStatus": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "operational",
              "degraded",
              "maintenance",
              "unknown"
            ]
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "public_incident_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "status",
          "observed_at",
          "public_incident_refs"
        ]
      },
      "Balance": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "execution_balance": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "amount": {
                "anyOf": [
                  {
                    "$ref": "#/components/schemas/Money"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "source": {
                "const": "native_observation"
              },
              "observed_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              "stale": {
                "type": "boolean"
              },
              "overdraft_possible": {
                "const": true
              },
              "hard_zero_overdraft_guaranteed": {
                "const": false
              }
            },
            "required": [
              "amount",
              "source",
              "observed_at",
              "stale",
              "overdraft_possible",
              "hard_zero_overdraft_guaranteed"
            ]
          },
          "platform_funds": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "paid_prepaid_liability": {
                "anyOf": [
                  {
                    "$ref": "#/components/schemas/Money"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "reconciliation_status": {
                "type": "string",
                "enum": [
                  "pending",
                  "matched_aggregate_only",
                  "difference",
                  "held"
                ]
              },
              "as_of": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "paid_prepaid_liability",
              "reconciliation_status",
              "as_of"
            ]
          },
          "financial_posting_enabled": {
            "type": "boolean"
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "consumer_id",
          "execution_balance",
          "platform_funds",
          "financial_posting_enabled",
          "blocking_reasons"
        ],
        "description": "native余额与平台现金/预付权威不同；余额差不证明逐笔扣款/入额。"
      },
      "KeyPolicy": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "access_profile_id": {
            "type": "string",
            "format": "uuid"
          },
          "expires_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "budget": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Money"
              },
              {
                "type": "null"
              }
            ]
          },
          "ip_allowlist": {
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 80
            }
          }
        },
        "required": [
          "access_profile_id",
          "expires_at",
          "budget",
          "ip_allowlist"
        ],
        "description": "access_profile由服务端批准standard组与已验证能力映射；拒绝native group/user/model DTO。unsupported限制返回422/503，不降级。"
      },
      "KeyCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "policy": {
            "$ref": "#/components/schemas/KeyPolicy"
          }
        },
        "required": [
          "name",
          "policy"
        ]
      },
      "KeyPatch": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          },
          "policy": {
            "$ref": "#/components/schemas/KeyPolicy"
          },
          "enabled": {
            "type": "boolean"
          }
        },
        "required": [],
        "description": "至少一个字段；只允许已验证的native字段。禁用需确认后改变effective状态。"
      },
      "KeyRotate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "overlap_policy": {
            "type": "string",
            "enum": [
              "revoke_old_after_new",
              "approved_overlap"
            ]
          },
          "overlap_policy_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "overlap_policy"
        ],
        "description": "approved_overlap需显式已批准窗口版本；不存在默认无限重叠。"
      },
      "KeyRef": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "key_ref_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "name": {
            "type": "string",
            "maxLength": 80
          },
          "masked_prefix": {
            "type": "string",
            "maxLength": 32
          },
          "state": {
            "type": "string",
            "enum": [
              "requested",
              "creating",
              "active",
              "result_unknown",
              "failed",
              "disable_requested",
              "disabled",
              "expired",
              "revoked"
            ]
          },
          "policy": {
            "$ref": "#/components/schemas/KeyPolicy"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "secret_delivery_available": {
            "type": "boolean"
          }
        },
        "required": [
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
        "description": "不得包含原生管理DTO/JWT/完整Key。"
      },
      "SecretDelivery": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "key_ref_id": {
            "type": "string",
            "format": "uuid"
          },
          "secret": {
            "type": "string",
            "minLength": 16,
            "maxLength": 1024,
            "writeOnly": false
          },
          "delivered_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "key_ref_id",
          "secret",
          "delivered_at"
        ],
        "description": "合成接口设计：Cache-Control:no-store。仅本次创建actor、已绑定操作、短TTL、一次消费。丢失回执不重显，先撤销重建。此secret确为native消费Key，不是平台Bearer。"
      },
      "Measurement": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "status": {
            "type": "string",
            "enum": [
              "complete",
              "partial",
              "estimated",
              "unknown",
              "conflicting"
            ]
          },
          "source": {
            "type": "string",
            "enum": [
              "native_usage_log",
              "upstream_reported",
              "estimated",
              "unknown"
            ]
          },
          "input_tokens": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^(0|[1-9][0-9]*)$"
              },
              {
                "type": "null"
              }
            ]
          },
          "output_tokens": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^(0|[1-9][0-9]*)$"
              },
              {
                "type": "null"
              }
            ]
          },
          "cache_read_tokens": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^(0|[1-9][0-9]*)$"
              },
              {
                "type": "null"
              }
            ]
          },
          "cache_write_tokens": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^(0|[1-9][0-9]*)$"
              },
              {
                "type": "null"
              }
            ]
          },
          "unknown_reason": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "status",
          "source",
          "input_tokens",
          "output_tokens",
          "cache_read_tokens",
          "cache_write_tokens",
          "unknown_reason"
        ]
      },
      "Coverage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "as_of": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "source_watermark": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          },
          "window_start": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "window_end": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "complete_for_declared_window": {
            "type": "boolean"
          },
          "attempt_coverage": {
            "const": "not_complete"
          },
          "debit_receipt_coverage": {
            "type": "string",
            "enum": [
              "none",
              "partial",
              "verified_for_declared_items"
            ]
          },
          "gaps": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "as_of",
          "source_watermark",
          "window_start",
          "window_end",
          "complete_for_declared_window",
          "attempt_coverage",
          "debit_receipt_coverage",
          "gaps"
        ],
        "description": "HTTP全分页仅证明保留source行范围；不能证明native未写入/已清理行不存在。"
      },
      "DebitReceipt": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "receipt_id": {
            "type": "string",
            "format": "uuid"
          },
          "debit_operation_id": {
            "type": "string"
          },
          "billing_item_id": {
            "type": "string"
          },
          "amount": {
            "$ref": "#/components/schemas/Money"
          },
          "authority": {
            "type": "string",
            "enum": [
              "atomic_debit_receipt",
              "independently_verified_original_receipt"
            ]
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "receipt_id",
          "debit_operation_id",
          "billing_item_id",
          "amount",
          "authority",
          "evidence_refs"
        ],
        "description": "锁定native usage行不能构造该对象；无逐笔证明时保持null。"
      },
      "UsageObservation": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "observation_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "key_ref_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "model_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "state": {
            "type": "string",
            "enum": [
              "source_only",
              "provisional",
              "reconciled",
              "held"
            ]
          },
          "occurred_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "measurement": {
            "$ref": "#/components/schemas/Measurement"
          },
          "source_cost": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Money"
              },
              {
                "type": "null"
              }
            ]
          },
          "debit_receipt": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/DebitReceipt"
              },
              {
                "type": "null"
              }
            ]
          },
          "pricing_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "financial_posted": {
            "type": "boolean"
          },
          "eligibility": {
            "type": "string",
            "enum": [
              "held_pending_verification",
              "excluded",
              "verified"
            ]
          },
          "reason_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "request_ref": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "attempt_coverage": {
            "const": "not_complete"
          }
        },
        "required": [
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
        "description": "消费者投影，不含supply owner/native账号/买方正文。reconciled不自动等于financial posted；无逐笔证明时posted=false。"
      },
      "InternalUsageObservation": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "schema_version": {
            "const": "anygrok.usage-observation.v1"
          },
          "event_id": {
            "type": "string",
            "format": "uuid"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "corrects_event_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "transport_source": {
            "$ref": "#/components/schemas/ExternalRef"
          },
          "payload_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "source_commit": {
            "type": "string"
          },
          "adapter_version": {
            "type": "string"
          },
          "raw_amount_lexeme": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^-?(0|[1-9][0-9]*)(\\.[0-9]+)?([eE][+-]?[0-9]+)?$"
              },
              {
                "type": "null"
              }
            ]
          },
          "economic_candidate": {
            "anyOf": [
              {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "request_id": {
                    "type": "string"
                  },
                  "native_key_id": {
                    "type": "string"
                  },
                  "candidate_only": {
                    "const": true
                  }
                },
                "required": [
                  "request_id",
                  "native_key_id",
                  "candidate_only"
                ]
              },
              {
                "type": "null"
              }
            ]
          },
          "confirmed_economic_identity": {
            "anyOf": [
              {
                "type": "object",
                "additionalProperties": false,
                "properties": {
                  "debit_operation_id": {
                    "type": "string"
                  },
                  "billing_item_id": {
                    "type": "string"
                  }
                },
                "required": [
                  "debit_operation_id",
                  "billing_item_id"
                ]
              },
              {
                "type": "null"
              }
            ]
          },
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "resource_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "binding_epoch": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Version"
              },
              {
                "type": "null"
              }
            ]
          },
          "ownership_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "pricing_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "sharing_rule_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "observation": {
            "$ref": "#/components/schemas/UsageObservation"
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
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
        "description": "平台轮询生成的normalized event，不是native原子webhook/outbox。transport source row id 与经济candidate/request_id,key_id分开，合法多billitem不可吞行。"
      },
      "UsageSummary": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "totals": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "measurement_status": {
                  "type": "string",
                  "enum": [
                    "complete",
                    "partial",
                    "estimated",
                    "unknown",
                    "conflicting"
                  ]
                },
                "count": {
                  "type": "string",
                  "pattern": "^[0-9]+$"
                },
                "source_cost": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                },
                "proven_posted_amount": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                }
              },
              "required": [
                "measurement_status",
                "count",
                "source_cost",
                "proven_posted_amount"
              ]
            }
          },
          "coverage": {
            "$ref": "#/components/schemas/Coverage"
          }
        },
        "required": [
          "totals",
          "coverage"
        ]
      },
      "ExportRequest": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "format": {
            "type": "string",
            "enum": [
              "csv",
              "jsonl"
            ]
          },
          "window_start": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "window_end": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "model_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "state_filter": {
            "type": "array",
            "items": {
              "type": "string",
              "enum": [
                "source_only",
                "provisional",
                "reconciled",
                "held"
              ]
            }
          },
          "projection": {
            "type": "string",
            "enum": [
              "consumer",
              "supplier",
              "audit",
              "settlement"
            ]
          }
        },
        "required": [
          "format",
          "window_start",
          "window_end",
          "projection"
        ],
        "description": "UTC半开区间[start,end)，route强制projection；有界期限/行数/列白名单，CSV防公式注入。"
      },
      "Export": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "export_id": {
            "type": "string",
            "format": "uuid"
          },
          "state": {
            "type": "string",
            "enum": [
              "queued",
              "building",
              "ready",
              "failed",
              "expired",
              "held"
            ]
          },
          "operation_id": {
            "type": "string",
            "format": "uuid"
          },
          "projection": {
            "type": "string"
          },
          "coverage": {
            "$ref": "#/components/schemas/Coverage"
          },
          "expires_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "content_digest": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^sha256:[a-f0-9]{64}$"
              },
              {
                "type": "null"
              }
            ]
          },
          "download_path": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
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
        "description": "下载仍要session/对象权限，不能用裸URL越权；secret和正文永不导出。"
      },
      "QuoteTerms": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "purpose": {
            "type": "string",
            "enum": [
              "top_up",
              "payout"
            ]
          },
          "gross": {
            "$ref": "#/components/schemas/Money"
          },
          "fee": {
            "$ref": "#/components/schemas/Money"
          },
          "tax": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Money"
              },
              {
                "type": "null"
              }
            ]
          },
          "net": {
            "$ref": "#/components/schemas/Money"
          },
          "execution_credit": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Money"
              },
              {
                "type": "null"
              }
            ]
          },
          "destination_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "destination_version": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Id"
              },
              {
                "type": "null"
              }
            ]
          },
          "fee_policy_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "legal_terms_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "channel_config_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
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
        "description": "仅批准配置计算；不定义币种/分成。top_up无赠金/混合来源，payout目标版本冻结。"
      },
      "Quote": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "quote_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "beneficiary_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "quote_version": {
            "type": "string",
            "pattern": "^[1-9][0-9]*$"
          },
          "quote_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "state": {
            "type": "string",
            "enum": [
              "draft",
              "issued",
              "accepted",
              "expired",
              "cancelled",
              "linked",
              "consumed"
            ]
          },
          "terms": {
            "$ref": "#/components/schemas/QuoteTerms"
          },
          "issued_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "accepted_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "linked_order_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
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
        "description": "digest=sha256(JCS(quote_id,quote_version,subject,terms,issued_at,expires_at))；接受本身不收款/占款/出款。"
      },
      "QuoteRequest": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "purpose": {
            "type": "string",
            "enum": [
              "top_up",
              "payout"
            ]
          },
          "requested_amount": {
            "$ref": "#/components/schemas/Money"
          },
          "channel_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "destination_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "destination_version": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Id"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "purpose",
          "requested_amount",
          "channel_config_id"
        ],
        "description": "主体从session导出；payout destination字段必填并归本人；top_up禁止destination和混合/赠金参数。"
      },
      "QuoteAccept": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "quote_version": {
            "type": "string",
            "pattern": "^[1-9][0-9]*$"
          },
          "quote_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "destination_version": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Id"
              },
              {
                "type": "null"
              }
            ]
          },
          "legal_terms_version_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "quote_version",
          "quote_digest",
          "legal_terms_version_id"
        ]
      },
      "QuoteReference": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "quote_id": {
            "type": "string",
            "format": "uuid"
          },
          "quote_version": {
            "type": "string",
            "pattern": "^[1-9][0-9]*$"
          },
          "quote_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "destination_version": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Id"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "quote_id",
          "quote_version",
          "quote_digest"
        ],
        "description": "引用已接受且未过期报价；不得另传金额/费率。payout destination_version必填。 destination_version是不可变payout_destination_versions.id(UUID)，不是版本序号；quote_version映射financial_quotes.version，quote_digest映射payload_digest。 destination_version→financial_quotes.destination_version_id；quote_digest入库显式去sha256:前缀、出库显式添加。"
      },
      "PaymentOrder": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "order_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "quote_id": {
            "type": "string",
            "format": "uuid"
          },
          "receipt_status": {
            "type": "string",
            "enum": [
              "created",
              "awaiting_confirmation",
              "result_unknown",
              "confirmed",
              "definitively_unpaid_closed",
              "exception"
            ]
          },
          "fulfillment_status": {
            "type": "string",
            "enum": [
              "not_started",
              "credit_queued",
              "credit_submitting",
              "credit_unknown",
              "credited",
              "blocked"
            ]
          },
          "gross": {
            "$ref": "#/components/schemas/Money"
          },
          "execution_credit": {
            "$ref": "#/components/schemas/Money"
          },
          "credit_operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "checkout_url": {
            "anyOf": [
              {
                "type": "string",
                "format": "uri"
              },
              {
                "type": "null"
              }
            ]
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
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
        "description": "仅渠道托管checkout URL，无卡号/CVV；receipt confirmed不等于credited。"
      },
      "CreditOperation": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "credit_operation_id": {
            "type": "string",
            "format": "uuid"
          },
          "operation_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "order_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "status": {
            "$ref": "#/components/schemas/CreditState"
          },
          "amount": {
            "$ref": "#/components/schemas/Money"
          },
          "effect_state": {
            "type": "string",
            "enum": [
              "none",
              "confirmed",
              "unknown"
            ]
          },
          "manual_hold": {
            "type": "boolean",
            "description": "由processing_disposition=manual_hold派生的兼容展示标记；非经济状态。"
          },
          "handling_case_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "evidence_status": {
            "type": "string",
            "enum": [
              "unavailable",
              "original_receipt_verified",
              "conflicting"
            ]
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "processing_disposition": {
            "type": "string",
            "enum": [
              "normal",
              "manual_hold",
              "blocked"
            ]
          }
        },
        "required": [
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
        "description": "平台持久意图的只读投影，不伪装原生原操作查询。固定幂等key/actor/payload由后台保存不外露。"
      },
      "RefundRequest": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "requested_amount": {
            "$ref": "#/components/schemas/Money"
          },
          "reason_code": {
            "type": "string",
            "maxLength": 80
          }
        },
        "required": [
          "requested_amount",
          "reason_code"
        ],
        "description": "需原单来源、额度安全回收及退款资格核验；不可指定收益账户或任意收款目标。"
      },
      "Refund": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "refund_id": {
            "type": "string",
            "format": "uuid"
          },
          "order_id": {
            "type": "string",
            "format": "uuid"
          },
          "consumer_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "requested",
              "verifying",
              "funds_controlled",
              "submitted",
              "confirmed",
              "result_unknown",
              "definitively_not_refunded",
              "rejected",
              "cancelled"
            ]
          },
          "requested_amount": {
            "$ref": "#/components/schemas/Money"
          },
          "operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "manual_hold": {
            "type": "boolean"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "refund_id",
          "order_id",
          "consumer_id",
          "status",
          "requested_amount",
          "operation_id",
          "manual_hold",
          "revision"
        ]
      },
      "SupplyApplicationCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "region_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "agreement_version_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "consent_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "product_scope_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "region_config_id",
          "agreement_version_ids",
          "consent_digest",
          "product_scope_id"
        ],
        "description": "无密码/Cookie/token；同意仅一项资格，不替代商业/隐私/paid隔离批准。"
      },
      "SupplyApplication": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "application_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "submitted",
              "verifying",
              "approved_to_authorize",
              "rejected",
              "withdrawn"
            ]
          },
          "product_scope_id": {
            "type": "string",
            "format": "uuid"
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "application_id",
          "status",
          "product_scope_id",
          "blocking_reasons",
          "revision",
          "created_at"
        ]
      },
      "SupplyAuthorizationCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "application_id": {
            "type": "string",
            "format": "uuid"
          },
          "callback_config_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "application_id",
          "callback_config_id"
        ],
        "description": "使用获准client/redirect/scope配置，禁止任意URL或自带client。"
      },
      "SupplyAuthorization": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "authorization_id": {
            "type": "string",
            "format": "uuid"
          },
          "application_id": {
            "type": "string",
            "format": "uuid"
          },
          "state": {
            "type": "string",
            "enum": [
              "requested",
              "auth_url_ready",
              "awaiting_authorization",
              "exchanging",
              "authorized_quarantined",
              "consumed",
              "denied",
              "expired",
              "cancelled",
              "result_unknown"
            ]
          },
          "authorization_url": {
            "anyOf": [
              {
                "type": "string",
                "format": "uri"
              },
              {
                "type": "null"
              }
            ]
          },
          "expires_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "resource_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "binding_epoch": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Version"
              },
              {
                "type": "null"
              }
            ],
            "description": "resource建立后才有绑定序号；与gateway_epoch实例世代不同"
          },
          "operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "authorization_id",
          "application_id",
          "state",
          "authorization_url",
          "expires_at",
          "resource_id",
          "binding_epoch",
          "operation_id",
          "revision"
        ]
      },
      "SupplyAuthorizationComplete": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "authorization_code": {
            "type": "string",
            "minLength": 1,
            "maxLength": 8192,
            "writeOnly": true
          },
          "state": {
            "type": "string",
            "minLength": 16,
            "maxLength": 2048,
            "writeOnly": true
          },
          "callback_config_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "authorization_code",
          "state",
          "callback_config_id"
        ],
        "description": "只接正式协议允许的code/state；不抓取用户URL，不在普通outbox/日志保存code/token；state CAS防重。"
      },
      "SupplyPolicy": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "policy_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "sharing_enabled": {
            "type": "boolean"
          },
          "access_profile_id": {
            "type": "string",
            "format": "uuid"
          },
          "commercial_permission_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "paid_boundary": {
            "type": "string",
            "enum": [
              "included_only",
              "separately_authorized_paid"
            ]
          },
          "concurrency_limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 10000
          },
          "window_policy_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "policy_version_id",
          "sharing_enabled",
          "access_profile_id",
          "commercial_permission_version_id",
          "paid_boundary",
          "concurrency_limit",
          "window_policy_version_id"
        ],
        "description": "native不能硬执行的自用预留/精确quota/窗口不开放。首版只开放经批准且可验证隔离的profile。"
      },
      "SupplyPolicyPatch": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "sharing_enabled": {
            "type": "boolean"
          },
          "access_profile_id": {
            "type": "string",
            "format": "uuid"
          },
          "concurrency_limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 10000
          },
          "window_policy_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "binding_epoch": {
            "$ref": "#/components/schemas/Version"
          }
        },
        "required": [
          "binding_epoch"
        ],
        "description": "至少一项；不得改变owner/binding_epoch/商业或现金授权范围；不支持字段拒绝而非假成功。"
      },
      "Supply": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "resource_id": {
            "type": "string",
            "format": "uuid"
          },
          "binding_epoch": {
            "$ref": "#/components/schemas/Version"
          },
          "ownership_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "lifecycle": {
            "type": "string",
            "enum": [
              "quarantined",
              "pending_review",
              "active",
              "revoking",
              "revoked",
              "rejected"
            ]
          },
          "sharing": {
            "type": "string",
            "enum": [
              "enabled",
              "pause_requested",
              "paused",
              "resume_requested"
            ]
          },
          "health": {
            "type": "string",
            "enum": [
              "unknown",
              "healthy",
              "rate_limited",
              "quota_exhausted",
              "reauth_required",
              "upstream_error"
            ]
          },
          "risk_eligibility": {
            "type": "string",
            "enum": [
              "pending",
              "allowed",
              "suspended",
              "rejected"
            ]
          },
          "paid_isolation": {
            "type": "string",
            "enum": [
              "unverified",
              "included_only_verified",
              "paid_separately_authorized",
              "failed"
            ]
          },
          "effective_schedulability": {
            "type": "string",
            "enum": [
              "blocked",
              "enabling",
              "enabled",
              "disabling"
            ]
          },
          "native_sync": {
            "type": "string",
            "enum": [
              "pending",
              "observed",
              "unknown",
              "conflicting"
            ]
          },
          "policy": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/SupplyPolicy"
              },
              {
                "type": "null"
              }
            ]
          },
          "observed_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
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
        "description": "资源各轴独立；health=healthy不是可调度。resource_id+binding_epoch锁历史绑定，不暴露native account/token。"
      },
      "SupplyStatus": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "resource": {
            "$ref": "#/components/schemas/Supply"
          },
          "capacity": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "status": {
                "type": "string",
                "enum": [
                  "known",
                  "partial",
                  "estimated",
                  "unknown"
                ]
              },
              "source": {
                "type": "string"
              },
              "observed_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              "included_remaining": {
                "anyOf": [
                  {
                    "type": "string",
                    "pattern": "^[0-9]+$"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "unit": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "hard_self_reservation_supported": {
                "const": false
              }
            },
            "required": [
              "status",
              "source",
              "observed_at",
              "included_remaining",
              "unit",
              "hard_self_reservation_supported"
            ]
          },
          "last_operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          }
        },
        "required": [
          "resource",
          "capacity",
          "last_operation_id"
        ],
        "description": "未知不是零，容量不是现金；无精确上游quota时remaining=null。"
      },
      "SupplyUsage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "contribution_ref": {
            "type": "string",
            "format": "uuid"
          },
          "resource_id": {
            "type": "string",
            "format": "uuid"
          },
          "binding_epoch": {
            "$ref": "#/components/schemas/Version"
          },
          "occurred_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "measurement": {
            "$ref": "#/components/schemas/Measurement"
          },
          "state": {
            "type": "string",
            "enum": [
              "source_only",
              "provisional",
              "reconciled",
              "held"
            ]
          },
          "earning_ref": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "eligibility": {
            "type": "string",
            "enum": [
              "held_pending_verification",
              "excluded",
              "verified"
            ]
          },
          "reason_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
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
        "description": "供应商匿名投影，不含consumer_id/native request_id/key/IP/Prompt/内容/attempt伪造。"
      },
      "EarningLine": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "earning_id": {
            "type": "string",
            "format": "uuid"
          },
          "resource_id": {
            "type": "string",
            "format": "uuid"
          },
          "binding_epoch": {
            "$ref": "#/components/schemas/Version"
          },
          "ownership_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "sharing_rule_version_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "status": {
            "type": "string",
            "enum": [
              "estimated",
              "evidence_pending",
              "eligible",
              "excluded",
              "included_in_statement"
            ]
          },
          "amount": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Money"
              },
              {
                "type": "null"
              }
            ]
          },
          "settlement_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "reason_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "occurred_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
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
        "description": "估算/待核验不是已记账可提应付。"
      },
      "Earnings": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "as_of": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "buckets": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "currency_config_id": {
                  "type": "string",
                  "format": "uuid"
                },
                "estimated": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                },
                "pending": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                },
                "held": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                },
                "available": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                },
                "withdrawal_reserved": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                },
                "paid": {
                  "anyOf": [
                    {
                      "$ref": "#/components/schemas/Money"
                    },
                    {
                      "type": "null"
                    }
                  ]
                }
              },
              "required": [
                "currency_config_id",
                "estimated",
                "pending",
                "held",
                "available",
                "withdrawal_reserved",
                "paid"
              ]
            }
          },
          "automatic_release_enabled": {
            "type": "boolean"
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "as_of",
          "buckets",
          "automatic_release_enabled",
          "blocking_reasons"
        ]
      },
      "Settlement": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "settlement_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "draft",
              "collecting",
              "validating",
              "blocked",
              "ready_for_review",
              "confirmed",
              "closed"
            ]
          },
          "period_start": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "period_end": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "timezone_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "sharing_rule_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "currency_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "evidence_watermark": {
            "type": "string"
          },
          "evidence_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "totals": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "gross": {
                "$ref": "#/components/schemas/Money"
              },
              "adjustments": {
                "$ref": "#/components/schemas/Money"
              },
              "held": {
                "$ref": "#/components/schemas/Money"
              },
              "available": {
                "$ref": "#/components/schemas/Money"
              }
            },
            "required": [
              "gross",
              "adjustments",
              "held",
              "available"
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "published_at": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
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
        "description": "发布/周结不自动释放全部收益；已发布不原地改，迟到/退款另建Adjustment。"
      },
      "SettlementLine": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "settlement_line_id": {
            "type": "string",
            "format": "uuid"
          },
          "settlement_id": {
            "type": "string",
            "format": "uuid"
          },
          "earning_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "adjustment_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "resource_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "binding_epoch": {
            "anyOf": [
              {
                "$ref": "#/components/schemas/Version"
              },
              {
                "type": "null"
              }
            ]
          },
          "amount": {
            "$ref": "#/components/schemas/Money"
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "settlement_line_id",
          "settlement_id",
          "earning_id",
          "adjustment_id",
          "resource_id",
          "binding_epoch",
          "amount",
          "evidence_refs"
        ],
        "description": "earning或adjustment恰一项；供应商投影只含本人行。"
      },
      "SettlementPreviewRequest": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "period_start": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "period_end": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "timezone_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "currency_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "sharing_rule_version_id": {
            "type": "string",
            "format": "uuid"
          },
          "evidence_watermark": {
            "type": "string"
          }
        },
        "required": [
          "period_start",
          "period_end",
          "timezone_config_id",
          "currency_config_id",
          "sharing_rule_version_id",
          "evidence_watermark"
        ],
        "description": "预览不入账，缺逐笔证明时blocked；不替人选择币种/分成。"
      },
      "SettlementPublish": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "evidence_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "evidence_watermark": {
            "type": "string"
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "revision",
          "evidence_digest",
          "evidence_watermark",
          "approval_ids"
        ],
        "description": "与If-Match同一版本，双人分权，缺证据不能force发布。"
      },
      "PayoutAccountCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "channel_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "hosted_setup_reference": {
            "type": "string",
            "minLength": 1,
            "maxLength": 512,
            "writeOnly": true
          },
          "beneficiary_verification_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "channel_config_id",
          "hosted_setup_reference",
          "beneficiary_verification_id"
        ],
        "description": "approved provider托管收款账户设置引用，不接完整银行卡/secret；未选渠道时503。"
      },
      "PayoutAccount": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "payout_account_id": {
            "type": "string",
            "format": "uuid"
          },
          "destination_version": {
            "$ref": "#/components/schemas/Id"
          },
          "channel_config_id": {
            "type": "string",
            "format": "uuid"
          },
          "masked_label": {
            "type": "string",
            "maxLength": 120
          },
          "verification_status": {
            "type": "string",
            "enum": [
              "pending",
              "verified",
              "rejected",
              "expired",
              "disabled"
            ]
          },
          "effective_after": {
            "anyOf": [
              {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              },
              {
                "type": "null"
              }
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "payout_account_id",
          "destination_version",
          "channel_config_id",
          "masked_label",
          "verification_status",
          "effective_after",
          "revision"
        ],
        "description": "历史版本不可变；改资料产生新destination_version、stepup/冷静期按批准规则。不是X昵称即可更改受益人。"
      },
      "Payout": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "payout_id": {
            "type": "string",
            "format": "uuid"
          },
          "quote_id": {
            "type": "string",
            "format": "uuid"
          },
          "quote_version": {
            "type": "string",
            "pattern": "^[1-9][0-9]*$"
          },
          "quote_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "payout_account_id": {
            "type": "string",
            "format": "uuid"
          },
          "destination_version": {
            "$ref": "#/components/schemas/Id"
          },
          "status": {
            "type": "string",
            "enum": [
              "reserved",
              "review_required",
              "rejected",
              "approved",
              "queued",
              "processing",
              "result_unknown",
              "cancel_requested",
              "cancelled",
              "paid",
              "definitively_failed"
            ]
          },
          "gross": {
            "$ref": "#/components/schemas/Money"
          },
          "fee": {
            "$ref": "#/components/schemas/Money"
          },
          "net": {
            "$ref": "#/components/schemas/Money"
          },
          "funds_position": {
            "type": "string",
            "enum": [
              "withdrawal_reserved",
              "paid",
              "released"
            ]
          },
          "effect_state": {
            "type": "string",
            "enum": [
              "none",
              "confirmed",
              "unknown"
            ]
          },
          "manual_hold": {
            "type": "boolean"
          },
          "operation_id": {
            "anyOf": [
              {
                "type": "string",
                "format": "uuid"
              },
              {
                "type": "null"
              }
            ]
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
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
        "description": "result_unknown/cancel_requested保持withdrawal_reserved；paid不被乱序失败回退。后续退汇另建事实。"
      },
      "Decision": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "decision": {
            "type": "string",
            "enum": [
              "approve",
              "reject",
              "request_changes",
              "suspend",
              "resume"
            ]
          },
          "reason_code": {
            "type": "string",
            "maxLength": 80
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "decision",
          "reason_code",
          "evidence_refs",
          "approval_ids"
        ],
        "description": "可用decision由route及当前状态收窄；不能审核本人受益目标；不得备注中放秘密。"
      },
      "RiskCaseCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "target_type": {
            "type": "string",
            "enum": [
              "consumer",
              "resource",
              "beneficiary",
              "payout"
            ]
          },
          "target_id": {
            "type": "string",
            "format": "uuid"
          },
          "reason_code": {
            "type": "string"
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "target_type",
          "target_id",
          "reason_code",
          "evidence_refs"
        ]
      },
      "RiskCase": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "risk_case_id": {
            "type": "string",
            "format": "uuid"
          },
          "target_type": {
            "type": "string"
          },
          "target_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "open",
              "investigating",
              "held",
              "resolved"
            ]
          },
          "barriers": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "reason_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "risk_case_id",
          "target_type",
          "target_id",
          "status",
          "barriers",
          "reason_codes",
          "revision"
        ]
      },
      "ReconciliationCase": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "case_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "open",
              "investigating",
              "remediation_proposed",
              "resolved"
            ]
          },
          "subject_type": {
            "type": "string"
          },
          "subject_id": {
            "type": "string",
            "format": "uuid"
          },
          "reason_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "manual_hold": {
            "type": "boolean"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "case_id",
          "status",
          "subject_type",
          "subject_id",
          "reason_codes",
          "evidence_refs",
          "manual_hold",
          "revision"
        ]
      },
      "ReconciliationResolution": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "resolution": {
            "type": "string",
            "enum": [
              "retain_hold",
              "link_original_receipt",
              "propose_adjustment",
              "prove_not_applied"
            ]
          },
          "original_operation_id": {
            "type": "string",
            "format": "uuid"
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "reason_code": {
            "type": "string"
          }
        },
        "required": [
          "resolution",
          "original_operation_id",
          "evidence_refs",
          "approval_ids",
          "reason_code"
        ],
        "description": "不提供set balance/force success/余额差补分润选项；prove_not_applied须终局原操作证据，普通404/TTL无效。"
      },
      "ConfigDraft": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "kind": {
            "type": "string",
            "enum": [
              "model_catalog",
              "pricing",
              "sharing_rule",
              "currency",
              "payment_channel",
              "payout_channel",
              "risk_policy",
              "feature_flag",
              "data_retention"
            ]
          },
          "schema_version": {
            "type": "string"
          },
          "payload": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "source_config_ref": {
                "type": "string",
                "format": "uuid"
              },
              "source_digest": {
                "type": "string",
                "pattern": "^sha256:[a-f0-9]{64}$"
              },
              "review_manifest_ref": {
                "type": "string",
                "format": "uuid"
              }
            },
            "required": [
              "source_config_ref",
              "source_digest",
              "review_manifest_ref"
            ]
          },
          "effective_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "reason_code": {
            "type": "string"
          }
        },
        "required": [
          "kind",
          "schema_version",
          "payload",
          "effective_at",
          "reason_code"
        ],
        "description": "payload为对应强类型配置工件引用而非任意native DTO/URL。强类型子schema和人类批准随所选能力锁定；此入口不直接改native。未锁定具体强类型配置schema的kind保持blocked，禁止任意JSON直改。"
      },
      "ConfigVersion": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "config_id": {
            "type": "string",
            "format": "uuid"
          },
          "kind": {
            "type": "string"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "state": {
            "type": "string",
            "enum": [
              "draft",
              "review_required",
              "approved",
              "scheduled",
              "active",
              "rejected",
              "superseded"
            ]
          },
          "payload_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "effective_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "blocking_reasons": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "config_id",
          "kind",
          "revision",
          "state",
          "payload_digest",
          "effective_at",
          "approval_ids",
          "blocking_reasons"
        ]
      },
      "ConfigActivate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "expected_digest": {
            "type": "string",
            "pattern": "^sha256:[a-f0-9]{64}$"
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "maintenance_plan_id": {
            "type": "string",
            "format": "uuid"
          }
        },
        "required": [
          "expected_digest",
          "approval_ids",
          "maintenance_plan_id"
        ],
        "description": "价格变更需停止新调用/排空/native验证后发布；不随升级扩大scope/模型。"
      },
      "AuditRecord": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "audit_id": {
            "type": "string",
            "format": "uuid"
          },
          "actor_ref": {
            "type": "string",
            "format": "uuid"
          },
          "action": {
            "type": "string"
          },
          "target_type": {
            "type": "string"
          },
          "target_id": {
            "type": "string",
            "format": "uuid"
          },
          "occurred_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          },
          "outcome": {
            "type": "string"
          },
          "before_digest": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^sha256:[a-f0-9]{64}$"
              },
              {
                "type": "null"
              }
            ]
          },
          "after_digest": {
            "anyOf": [
              {
                "type": "string",
                "pattern": "^sha256:[a-f0-9]{64}$"
              },
              {
                "type": "null"
              }
            ]
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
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
        "description": "不可变、职责过滤、脱敏；不含token/请求正文。"
      },
      "SupportCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "category": {
            "type": "string",
            "enum": [
              "billing",
              "supply",
              "payout",
              "identity",
              "other"
            ]
          },
          "subject": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "message": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "references": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "properties": {
                "type": {
                  "type": "string",
                  "enum": [
                    "usage",
                    "order",
                    "resource",
                    "payout",
                    "operation",
                    "settlement"
                  ]
                },
                "id": {
                  "type": "string",
                  "format": "uuid"
                }
              },
              "required": [
                "type",
                "id"
              ]
            }
          }
        },
        "required": [
          "category",
          "subject",
          "message",
          "references"
        ],
        "description": "服务端逐个校验引用归属；仅纯文本，无附件默认上传/secret/Prompt。"
      },
      "SupportMessageCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "message": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          }
        },
        "required": [
          "message"
        ]
      },
      "SupportMessage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "message_id": {
            "type": "string",
            "format": "uuid"
          },
          "author_role": {
            "type": "string",
            "enum": [
              "requester",
              "support"
            ]
          },
          "message": {
            "type": "string",
            "maxLength": 4000
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "message_id",
          "author_role",
          "message",
          "created_at"
        ]
      },
      "SupportTicket": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "ticket_id": {
            "type": "string",
            "format": "uuid"
          },
          "category": {
            "type": "string"
          },
          "subject": {
            "type": "string"
          },
          "status": {
            "type": "string",
            "enum": [
              "open",
              "investigating",
              "awaiting_user",
              "escalated",
              "resolved",
              "closed"
            ]
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "created_at": {
            "type": "string",
            "format": "date-time",
            "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
          }
        },
        "required": [
          "ticket_id",
          "category",
          "subject",
          "status",
          "revision",
          "created_at"
        ]
      },
      "AdjustmentCreate": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "original_transaction_id": {
            "type": "string",
            "format": "uuid"
          },
          "reason_event_id": {
            "type": "string",
            "format": "uuid"
          },
          "amount": {
            "$ref": "#/components/schemas/Money"
          },
          "reason_code": {
            "type": "string"
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "original_transaction_id",
          "reason_event_id",
          "amount",
          "reason_code",
          "evidence_refs"
        ],
        "description": "不可变差额/冲正提案；原单唯一原因约束，禁止原地改账，不能依据余额差自动创建供应分润。"
      },
      "Adjustment": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "adjustment_id": {
            "type": "string",
            "format": "uuid"
          },
          "original_transaction_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "proposed",
              "verifying",
              "approved",
              "posted",
              "rejected"
            ]
          },
          "amount": {
            "$ref": "#/components/schemas/Money"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          }
        },
        "required": [
          "adjustment_id",
          "original_transaction_id",
          "status",
          "amount",
          "revision"
        ]
      },
      "EmergencyControl": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "scope": {
            "type": "string",
            "enum": [
              "model_data_plane",
              "new_supply",
              "credit_submission",
              "earnings_release",
              "payout_submission",
              "payments"
            ]
          },
          "action": {
            "type": "string",
            "enum": [
              "stop",
              "resume"
            ]
          },
          "reason_code": {
            "type": "string"
          },
          "incident_id": {
            "type": "string",
            "format": "uuid"
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          }
        },
        "required": [
          "scope",
          "action",
          "reason_code",
          "incident_id",
          "approval_ids"
        ],
        "description": "stop只阻止新风险动作不删责任；resume需重新门禁/复核。"
      },
      "WebhookReceipt": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "receipt_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "durably_received",
              "duplicate",
              "quarantined"
            ]
          },
          "business_effect": {
            "type": "string",
            "enum": [
              "pending",
              "confirmed",
              "unknown"
            ]
          }
        },
        "required": [
          "receipt_id",
          "status",
          "business_effect"
        ],
        "description": "provider正式ack映射待渠道选定；inbox未可靠持久化不得成功ack。"
      },
      "IngestReceipt": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "event_id": {
            "type": "string",
            "format": "uuid"
          },
          "status": {
            "type": "string",
            "enum": [
              "accepted_source_observation",
              "duplicate",
              "quarantined"
            ]
          },
          "financial_posted": {
            "const": false
          }
        },
        "required": [
          "event_id",
          "status",
          "financial_posted"
        ],
        "description": "只证明平台持久接收轮询source observation；不原子确认native扣款。"
      },
      "OpsQueueItem": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "target_type": {
            "type": "string"
          },
          "target_id": {
            "type": "string",
            "format": "uuid"
          },
          "state": {
            "type": "string"
          },
          "revision": {
            "type": "string",
            "pattern": "^(0|[1-9][0-9]*)$",
            "description": "平台聚合revision；允许DB初始0，不经Number。quote_version/binding_epoch另要求>=1。"
          },
          "reason_codes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "target_type",
          "target_id",
          "state",
          "revision",
          "reason_codes"
        ]
      },
      "SessionsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Session"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "AgreementsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Agreement"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "KeysPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/KeyRef"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "UsagePage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/UsageObservation"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          },
          "coverage": {
            "$ref": "#/components/schemas/Coverage"
          }
        },
        "required": [
          "items",
          "page",
          "coverage"
        ]
      },
      "PaymentOrdersPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/PaymentOrder"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "RefundsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Refund"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "ApplicationsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/SupplyApplication"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "SuppliesPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Supply"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "SupplyUsagePage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/SupplyUsage"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          },
          "coverage": {
            "$ref": "#/components/schemas/Coverage"
          }
        },
        "required": [
          "items",
          "page",
          "coverage"
        ]
      },
      "EarningsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/EarningLine"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          },
          "coverage": {
            "$ref": "#/components/schemas/Coverage"
          }
        },
        "required": [
          "items",
          "page",
          "coverage"
        ]
      },
      "SettlementsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Settlement"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "SettlementLinesPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/SettlementLine"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "PayoutAccountsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/PayoutAccount"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "PayoutsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Payout"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "RisksPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/RiskCase"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "CasesPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/ReconciliationCase"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "ConfigsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/ConfigVersion"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "AuditPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/AuditRecord"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "SupportPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/SupportTicket"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "MessagesPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/SupportMessage"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "QueuePage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/OpsQueueItem"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "AdjustmentsPage": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "$ref": "#/components/schemas/Adjustment"
            }
          },
          "page": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "next_cursor": {
                "anyOf": [
                  {
                    "type": "string"
                  },
                  {
                    "type": "null"
                  }
                ]
              },
              "has_more": {
                "type": "boolean"
              },
              "snapshot_at": {
                "type": "string",
                "format": "date-time",
                "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
              }
            },
            "required": [
              "next_cursor",
              "has_more",
              "snapshot_at"
            ]
          }
        },
        "required": [
          "items",
          "page"
        ]
      },
      "SupplyAction": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "binding_epoch": {
            "$ref": "#/components/schemas/Version"
          },
          "reason_code": {
            "type": "string",
            "minLength": 1,
            "maxLength": 80
          }
        },
        "required": [
          "binding_epoch",
          "reason_code"
        ]
      },
      "SupplyDecision": {
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "decision": {
            "type": "string",
            "enum": [
              "approve",
              "reject",
              "request_changes",
              "suspend",
              "resume"
            ]
          },
          "reason_code": {
            "type": "string",
            "maxLength": 80
          },
          "evidence_refs": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "approval_ids": {
            "type": "array",
            "items": {
              "type": "string",
              "format": "uuid"
            }
          },
          "binding_epoch": {
            "$ref": "#/components/schemas/Version"
          }
        },
        "required": [
          "decision",
          "reason_code",
          "evidence_refs",
          "approval_ids",
          "binding_epoch"
        ],
        "description": "可用decision由route及当前状态收窄；不能审核本人受益目标；不得备注中放秘密。"
      }
    },
    "parameters": {
      "IdempotencyKey": {
        "name": "Idempotency-Key",
        "in": "header",
        "required": true,
        "schema": {
          "type": "string",
          "minLength": 16,
          "maxLength": 128,
          "pattern": "^[A-Za-z0-9_-]+$"
        },
        "description": "actor+tenant+method+route+canonical payload绑定；同键异载荷409。业务金融唯一永久，响应缓存TTL不是唯一性。"
      },
      "IfMatch": {
        "name": "If-Match",
        "in": "header",
        "required": true,
        "schema": {
          "type": "string",
          "pattern": "^\"(0|[1-9][0-9]*)\"$"
        },
        "description": "强ETag，例如\"3\"；缺失428，过期412；只保护平台CAS，不声称native有CAS。"
      },
      "StepUp": {
        "name": "X-Step-Up-Id",
        "in": "header",
        "required": true,
        "schema": {
          "type": "string",
          "format": "uuid"
        },
        "description": "绑定当前actor/session/audience/action/target/intent digest的短时证据"
      },
      "Cursor": {
        "name": "cursor",
        "in": "query",
        "required": false,
        "schema": {
          "type": "string",
          "maxLength": 2048
        },
        "description": "签名opaque cursor，绑定actor/tenant/filter/snapshot/sort，不能跨查询复用。"
      },
      "Limit": {
        "name": "limit",
        "in": "query",
        "required": false,
        "schema": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100,
          "default": 20
        }
      },
      "WindowStart": {
        "name": "window_start",
        "in": "query",
        "required": false,
        "schema": {
          "type": "string",
          "format": "date-time",
          "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
        },
        "description": "需与window_end同时给定，UTC半开区间起点"
      },
      "WindowEnd": {
        "name": "window_end",
        "in": "query",
        "required": false,
        "schema": {
          "type": "string",
          "format": "date-time",
          "description": "UTC RFC3339，输出以Z结尾；输入拒绝无offset时间"
        }
      }
    },
    "headers": {
      "RequestId": {
        "description": "服务端请求追踪ID，不接受为金融去重键",
        "schema": {
          "type": "string",
          "format": "uuid"
        }
      },
      "ETag": {
        "description": "平台revision强ETag，例如\"3\"",
        "schema": {
          "type": "string"
        }
      },
      "CacheControl": {
        "description": "私有数据no-store；目录另按版本受控缓存",
        "schema": {
          "type": "string"
        }
      },
      "Location": {
        "description": "异步操作查询相对路径",
        "schema": {
          "type": "string"
        }
      },
      "RetryAfter": {
        "description": "建议查询间隔秒；不是允许重发资金写",
        "schema": {
          "type": "string",
          "pattern": "^[0-9]+$"
        }
      }
    },
    "responses": {
      "400": {
        "description": "格式/未知字段/无效JSON或query",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "401": {
        "description": "未认证或session失效",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "403": {
        "description": "权限/CSRF/step-up/资格不符",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "404": {
        "description": "不存在或不可见，不泄露其他租户存在性",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "409": {
        "description": "幂等异载荷/状态冲突/证据冲突",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "410": {
        "description": "一次性交付/导出已过期",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "412": {
        "description": "If-Match过期，不覆盖新版本",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "422": {
        "description": "领域校验/不支持策略/报价不匹配",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "428": {
        "description": "缺少If-Match",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "429": {
        "description": "限流，Retry-After",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      },
      "503": {
        "description": "能力未批准/不兼容/依赖不可用；可能产生效果时effect_state=unknown并query原操作",
        "headers": {
          "X-Request-Id": {
            "$ref": "#/components/headers/RequestId"
          },
          "Cache-Control": {
            "$ref": "#/components/headers/CacheControl"
          },
          "ETag": {
            "$ref": "#/components/headers/ETag"
          }
        },
        "content": {
          "application/json": {
            "schema": {
              "$ref": "#/components/schemas/Error"
            }
          }
        }
      }
    },
    "securitySchemes": {
      "cookieAuth": {
        "type": "apiKey",
        "in": "cookie",
        "name": "__Host-anygrok_session",
        "description": "平台opaque HttpOnly session；不是Bearer/JWT/native Key"
      },
      "opsCookieAuth": {
        "type": "apiKey",
        "in": "cookie",
        "name": "__Host-anygrok_ops_session",
        "description": "独立ops origin/audience，不能由用户cookie替换"
      },
      "csrfToken": {
        "type": "apiKey",
        "in": "header",
        "name": "X-CSRF-Token",
        "description": "写请求校验session/匿名cookie绑定CSRF及精确Origin；不能仅凭这个头认证用户"
      },
      "serviceBearer": {
        "type": "http",
        "scheme": "bearer",
        "bearerFormat": "opaque service credential",
        "description": "仅内部worker服务身份，绝不作为浏览器session或模型消费Key"
      },
      "mutualTLS": {
        "type": "mutualTLS",
        "description": "私网工作负载mTLS；与serviceBearer同时满足"
      }
    }
  },
  "x-endpoint-count": 100,
  "x-path-count": 91,
  "x-native-write-recovery": {
    "mode": "single_dispatch_then_query_or_manual_hold",
    "strict_idempotency_required": true,
    "observe_only_must_be": false,
    "default_write_ttl_seconds_source": 86400,
    "ttl_runtime_verified": false,
    "atomic_effect_and_mark_succeeded": false,
    "replay_after_possible_send": false,
    "note": "strict/同key/TTL内仍有副作用与MarkSucceeded crash gap；网络/5xx后不盲重发。平台请求同键重放仅查询原持久意图，不等于重发native。"
  }
} as const;
