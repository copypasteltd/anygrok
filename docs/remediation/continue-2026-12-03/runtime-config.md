# 本批运行入口与配置

这些配置示例仅说明严格字段与凭据域，不是可直接上线的批准或真实验收。所有正式来源/政策必须已在独立registry登记并在当前时间有效；空值默认关闭。未运行真实PG、native或现金调用。

## 开户

批准的integration policy新增`provisioning_identity`：`actor_scope_ref`为`native-provision:<instance>`；`credential_version_ref`为真实批准凭据版本UUID；`contract_digest`必须等于该实例世代的`native_namespace.contract_digest`，当前运行profile绑定原artifact SHA256。全局namespace完整冻结；不得把普通user actor或browser身份参数填入开户进程。标准组证明与user delegation证明分别存在且精确绑定同一config ID、payload digest和namespace；原生能力证明不能用人工审批代替。

开户producer不创建明文密码或初始额度。worker独立生成密码并加密保存，派发只用原plan/actor/key。回读必须绑定原operation/consumer/user/alias/native ID、准确组及零余额；首次回读未核实、未知及恢复只进入typed native_hold，不换键重建。

## 扫描

read worker使用两个独立只读域：`NATIVE_READ_KEY`供实际scanner适配器读取日志；`NATIVE_USAGE_SCAN_SOURCE_READ_KEY`供独立原字节核验端口。`NATIVE_USAGE_SCAN_SOURCE_CONFIG`是有界绝对JSON路径，结构为：

```json
{
  "schema_version":"anygrok.usage-scan-source.v1",
  "policy":{
    "namespace":{
      "environment":"<approved>","instance":"<approved>","epoch":"<positive decimal generation>",
      "native_commit":"<40 lowercase hex>","native_artifact_sha256":"<64 lowercase hex>",
      "adapter_version":"anygrok-sub2api-v0.5","schema_version":"native-http-v1",
      "contract_digest":"sha256:<64 lowercase hex>"
    },
    "pageSize":100,"overlapMs":300000,"matureDays":7,"leaseMs":30000,"minIntervalMs":5000
  },
  "source":{"base_url":"https://<fixed independent native origin>","read_credential_env":"NATIVE_USAGE_SCAN_SOURCE_READ_KEY"}
}
```

`policy`必须精确等于当前签名read profile派生的扫描政策；不能由命令提供来源URL或凭据。独立 normalized verifier 的私有配置使用相同`usageScan`对象，但`source.read_credential_env`必须为`NORMALIZED_USAGE_READ_KEY`，该凭据只属于verifier进程。`--check-config`不联网，明确source未核；`--serve`必须先实际probe独立只读源，失败不listen。

scanner每步由权威before-state重演，apply重新获取固定GET的原字节，摘要或OFFSET漂移即hold/retry，不接受caller提供的parsed facts。实际原生GET仅位于adapter。运营扫描run允许空`evidence_ref`，真实page hash写入source snapshot；这不是金融证据，不产生debit/journal、完整attempt或收益资格。需要执行新业务库迁移，但本批migration仅静态契约/类型验证，真实PG仍NOT_RUN。

## 周结

local/read profile调用`runLocalTaskRuntimeOnce`，一次事务只做一项命令。自动准备由当前批准schedule、限定policy的service角色grant、独立覆盖与consumer映射派生；只生成待审或blocked批次。发布服务命令必须null session并携带原queued发布operation、manifest digest、水位，独立重核当前审批及来源；普通active session不能选择旧发布分支。

## Key与供给界面

浏览器上下文的`options.native_key_fields`仅投影实际配置且获准的expiry/IP子集；创建和交付未开放时界面保持关闭。修改携带原字符串revision，不用浮点版本。Key详情区分原策略记录与实际expiry/IP观测，未知不冒充无限制。供给刷新POST是新观测命令，重读GET单独展示；来源不可用仍显示真实hold原因。

## 验收边界

独立PG迁移/角色/触发器/并发/恢复、真实渠道/上游能力、商业与财务政策批准及故障演练依然需要单独验收。本说明和空配置模板不提供这些批准或证据。
