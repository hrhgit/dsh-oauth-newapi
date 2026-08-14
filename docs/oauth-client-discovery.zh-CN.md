# OAuth 客户端发现决策

## 结论

- Recommendation: `reuse-first`
- Recommended candidate: OIDC discovery 扩展公布默认客户端
- One-line reason: New API 和 DSH 已有受控的 discovery 扩展契约，公布唯一公开客户端能避免用户手工复制 Client ID，也无需引入动态注册的管理和安全状态。

## 候选对比

| Candidate | Score | Gate | EvidenceLevel | Key Risk | Links |
|---|---:|---|---|---|---|
| OIDC discovery 扩展公布默认客户端 | 99 | pass | L2 | 自定义字段需两端同步 | [OIDC Discovery](https://openid.net/specs/openid-connect-discovery-1_0.html) / [RFC 8414](https://www.rfc-editor.org/rfc/rfc8414.html) |
| 仅保留手工 Client ID 配置 | 82.5 | pass | L1 | 继续暴露可自动化的部署细节 | [RFC 6749](https://www.rfc-editor.org/rfc/rfc6749.html) |
| RFC 7591 动态客户端注册 | 82 | pass | L2 | 增加注册端点、准入、滥用防护和客户端生命周期 | [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591.html) |

## 关键证据

- [OIDC Discovery](https://openid.net/specs/openid-connect-discovery-1_0.html) 定义了 issuer 元数据的标准获取入口；[OAuth 2.0 Authorization Server Metadata](https://www.rfc-editor.org/rfc/rfc8414.html) 允许在元数据文档中携带未识别的扩展字段。
- [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591.html) 解决的是动态注册问题，但当每个 issuer 只需一个公开 DSH 客户端时，它引入的注册管理面大于实际需求。
- Client ID 是公开客户端标识，不是密钥；授权、令牌和撤销仍按 `user + client` 隔离。

## 风险与回滚

- Risk 1: 站点同时有多个合适客户端时可能选错。规则是零个或多个候选均不公布。
- Risk 2: 旧版 New API 没有新字段。插件保留 Client ID 和回调地址高级覆盖。
- Rollback trigger: discovery 不能唯一确定客户端，或公布的回调地址无法由 DSH 监听。
- Rollback action: 省略 `newapi_default_client`，并让管理员在插件高级设置中填写已注册客户端。

## 下一步执行

1. New API 只在存在唯一个启用公开客户端时公布 `newapi_default_client`。
2. 插件添加实例时优先使用高级覆盖，否则从 discovery 解析 Client ID 和 loopback 回调地址。
3. 保留旧配置兼容并添加唯一、缺失和歧义场景测试。
