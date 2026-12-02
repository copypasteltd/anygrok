# 技术设计到v0.4源码的明确差异

- 持久化运行v0.4采用业务aggregate事务（PG row lock / demoonly FileStore），不是66表normalized repository全部实现；schema参考独立保留。
- UserView.consumer_id必填但允许null：纯ops或真实currency未批准的身份不虚构消费主体。已修源OpenAPI并codegen，runtime信息不假称旧契约从来允许。
- 额外只读GET /payments/orders和ops support列表为界面必要的本人/运营投影；没有通用内核proxy。
- demo Catalog显式扩展options/simulation，canonical production Catalog仍strict不passthrough。
- 正式WebAuthn需要bootstrap两人审批与secureOrigin；demo stepup独立路线只在nonprod。
- 原生HTTP读/KeyFacade已接入API，完整真实收付/供给自动化仍受provider与内核证据门禁；client方法存在不等于整条生产业务已接通。
- Releasecontroller默认dryrun；apply只生成受控manualrunbook且exit3，不伪装生产promote自动执行。

这些差异不关闭未获批准商业/金融参数，不篡改来源日志成真实扣款凭证。
