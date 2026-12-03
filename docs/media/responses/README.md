# 脱敏的实际HTTP响应

[English](<README.en.md>) · [媒体来源](<../README.md>)

本目录记录本地独立内存演示中浏览器真实收到的响应，不是手写的服务成功样本。只公开method、path、status、采集时刻和过滤后的body；不含Cookie、Authorization、CSRF/会话token或完整Key，不提供可重放认证档案。

- [消费余额](<app-balance.json>)：来源执行余额与平台责任分开，财务门禁仍关闭。
- [Key列表](<app-keys.json>)：当前空列表，不生成凭据来填宣传数据。
- [用量](<app-usage.json>)：未知覆盖和扣费证明明确保留，不把空列表当完整来源。
- [Admin配置](<admin-config.json>)：合成币种版本，不代表正式批准。

新增三份[供给权益未核实](<supply-capacity-unknown-entitlement.json>)、[源过期](<supply-capacity-stale-source.json>)、[来源失败](<supply-capacity-held-source.json>)来自真实Nest/Fastify inject、已认证合成会话与严格响应校验。源观测为内存夹具，未调用真实native，不是浏览器抓包；文件内transport/scope逐项注明。

所有记录都是DEMO ONLY，无真实资金或上游调用。请求/响应状态证明本地HTTP完成，不证明真实PG、native写入、商业许可或生产上线。
