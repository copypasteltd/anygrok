# Native Contracts 补充来源与核验限制

- 提交：f53641e53c8da5efd959595c1eac696bdc0a3a57；核验日2026-12-02；全部source-only、集成NOT_TESTED。
- [核心片段快照](<native-contracts-source-excerpts.json>)有12核心来源；admin路由和admin_auth重抓时网络失败，但本轮先前已实际读取。不得把重抓失败改为“无此接口”。
- 辅助已读事实：User.CanBindGroup的标准组授权；admin_user更新组缓存失效；backend_mode guard；JWT原生Bearer认证；Grok凭证构造；group fallback字段；native idempotency默认值。

| 来源 | 已读行/事实 | 限制 |
|---|---|---|
| [user.go](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/user.go#L82-L99>) | public默认可绑，restrict_public_groups=true或exclusive要求allowed_groups | 不涵盖subscription专门分支 |
| [admin_user.go](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_user.go#L294-L326>) | 组/限制更新后有InvalidateAuthCacheByUserID | 不证明多实例传播在某时限内完成 |
| [backend_mode_guard.go](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/backend_mode_guard.go#L12-L27>) | backend模式阻普通user自服务 | 没追配置持久化键，不编造YAML/env名字 |
| [jwt_auth.go](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/jwt_auth.go#L31-L97>) | Bearer token校验、实时user与TokenVersion、session binding | AnyGrok不得自行签native JWT |
| [Grok凭证](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_oauth_service.go#L344-L384>) | expires_at为RFC3339，默认CLI base_url，适用token字段复制 | tokenInfo中decoded claims不替代签名/OIDC完整验证 |
| [Group](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/group.go#L82-L90>) | fallback与model routing有配置字段 | 未穷尽所有fallback调用，首版禁止跨隔离域fallback/composite |
| [幂等配置](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L70-L78>) | DefaultTTL=24h，SystemOperationTTL=1h，ObserveOnly=true | 默认不代表部署启用强制；平台永久业务唯一性另管 |
| [幂等TTL函数](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L122-L135>) | live coordinator config可覆盖默认TTL | 不能把24h当永久恢复窗口 |

未读取到的猜测路径发生404/网络错误，只用于修正定位，不作为目标功能不存在的依据。本轮未执行目标代码、不fork、不写内核数据库、不启动账号授权/资金/浏览器/本地Docker/WSL。没有采集真实secret。
