# Native installer补充核验

固定提交：f53641e53c8da5efd959595c1eac696bdc0a3a57。只读web_fetch，未执行脚本。

- [deploy/install.sh:531–543](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh#L531-L543>)：get_latest_version调用GitHub releases/latest。
- [568–603](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh#L568-L603>)：指定tag先规范v前缀并查release是否存在。
- [616–650](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh#L616-L650>)：根据明确LATEST_VERSION拼asset URL；下载archive/checksums，取得checksum时SHA不符退出；checksum下载失败只warning。不能概括为“完全不验证”，也不能当作强制可信签名。
- [854–891](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh#L854-L891>)：upgrade停服务、备份binary、取latest下载、启动；无平台契约/资金排空/跨库协调恢复。
- [893–967](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh#L893-L967>)：install_version可指定tag；同样仅binary备份，不等同数据库回滚。

结论：上游有版本指定及SHA比对基础；AnyGrok仍需要外置候选固定、真实性策略、隔离契约验证、维护备份、单实例迁移及恢复门禁，保持binary原生而非盲跑latest。运行验证NOT_RUN。
