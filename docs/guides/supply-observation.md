# Grok供给快照刷新、独立签名与容量边界

[English](<supply-observation.en.md>) · [部署](<deployment.md>) · [本轮验证](<../remediation/capacity-refresh-2026-12-03/README.md>)

## 行为与边界

固定原生提交f53641e53c8da5efd959595c1eac696bdc0a3a57支持GET /api/v1/admin/accounts/{id}/usage?source=active。AnyGrok只请求精确账户路径，固定source=active，不发送force或原生POST，不修改Sub2API内核或数据库。

**这个GET不等于完全无副作用。** 原生可能探测上游billing、更新自己的缓存或清除可恢复账户错误。失败时也可能返回旧快照；响应source可为passive，updated_at在没有源快照时可能等于构造时间。部署者必须先批准该能力及原生读取凭据的精确API权限。普通read/BFF/provision/credit/refund_control不会获得此能力。

上游请求/token计数是观察值，不是可共享额度或权益证明。SDK不公开billing金额、本地软上限、凭据、原始错误、任意权益文字或完整原生响应。int64保留为字符串，0保持0；负数、小数、溢出和错误时间被拒绝。未知错误归一成固定标记，不能因过滤错误文本而恢复健康。

## 显式配置

供给worker使用已有NATIVE_SUPPLY_CONFIG与签名runtime binding，增加以下非秘密字段：

~~~json
{
  "supply_observation": {
    "enabled": true,
    "max_snapshot_age_ms": 60000
  }
}
~~~

这只是字段示例，不是完整可执行政策。max_snapshot_age_ms须为1000—600000的整数。精确配置摘要必须写入签名能力清单，清单同时允许native.supply及native.supply.observation，并有对应目标实测记录。修改配置后不能复用旧签名；生产不接受合成执行证据。

供给worker的独立证据配置须同时允许capacity_observation及native_supply_refresh。签名私钥只在独立来源进程。来源进程使用原有native-source-attestor-main入口、只读业务source角色及受限NATIVE_SOURCE_READ_KEY，单独增加：

~~~json
{
  "supply_observation": {
    "runtime_policy_path": "/operator/approved-supply-runtime.json"
  }
}
~~~

该绝对路径应指向与worker相同的批准runtime配置，其binding和native origin/path必须一致。来源进程从NATIVE_SOURCE_OBSERVATION_CAPABILITY_PUBLIC_KEYS加载验证公钥，启动及每次读取核对能力期限。其allowed_kinds只选当前拥有具体验证器的kind；仅刷新时选上面两个kind。独立签名方不接收native admin/billing写凭据或worker秘密。

~~~sh
node --conditions=production apps/worker/dist/native-source-attestor-main.js --check-config ABSOLUTE_SOURCE_CONFIG
node --conditions=production apps/worker/dist/native-source-attestor-main.js --serve ABSOLUTE_SOURCE_CONFIG
~~~

--check-config只报告解析，不连接DB/native，也不声称来源已就绪。--serve会连接操作者批准的只读业务DB、registry及原生接口，须在对应部署授权下运行；私有loopback后使用受控TLS/mTLS入口。签名私钥、数据库口令与服务token不写入仓库。

## 证据与持久化

1. 用户刷新创建固定资源、binding epoch、owner、namespace和policy intent；claim冻结dispatch/lease/fence，不执行模型请求。
2. worker在事务外GET账户和用量，产出严格白名单事实；不使用updated_at或查询时刻续期。
3. 独立来源使用自己的当前before-state与受限HTTP凭据重新读取，前后核对owner、binding、批准、门禁、期限及来源内容。
4. 先独立验签持久化capacity_observation原始字节，再签外层native_supply_refresh；两者绑定同一原始观测、命令、账户、资源、时间与命名空间。
5. 两份凭证在同一规范化提案中应用。verifier重新查原始registry，即使aggregate已有该ID仍检查撤销、期限、issuer、载荷和raw digest，再用固定before-state重演。
6. 观测落入既有capacity_observations映射；不新增原生DB访问、第二次扣费或余额推算。失败使用严格supply_hold提案，旧fence/租约不能覆盖新命令。政策撤权或门禁停止不阻止固定命令的失败状态落库。

健康仅在真实响应头时间新鲜、已观察状态、2xx且无错误时可为healthy；旧header不会因新probe尝试续期。401/403、429、已耗尽、未知错误和超龄各自保留含义。刷新永不自动开启共享、清除人工暂停或风险屏障。

## API响应与未完成项

GET /api/v1/supply/accounts/{id}/status仅向owner返回严格公开投影。刚刷新但缺少独立额度/权益证明时，included_remaining与unit仍为null，unknown_reason为CAPACITY_ENTITLEMENT_NOT_VERIFIED；源超龄为CAPACITY_OBSERVATION_STALE，失败保留原操作错误码。as_of只是查询截止时间。公开policy过滤内部字段，内部审计数据不删。

[三种实际API响应](<../media/responses/README.md>)经本地合成内存应用真实路由和契约校验获取；不是实时native请求或生产验收。页面组件未改变，既有截图/录屏不冒充新的上游能力；响应附件单独更新。

U-12现已补齐原生观测、独立签名与持久化代码链路。独立可共享额度来源、真实权益保证、native目标实测、真实PG迁移/权限/并发及商业批准仍未完成，不能由快照、套餐名、本地软上限或200响应替代。
