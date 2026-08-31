# New API OAuth 客户端调研

## 结论

选择 reuse-first：使用 `openid-client` 承担 OIDC discovery、Authorization Code、PKCE S256、userinfo、刷新与撤销协议校验。实例合并、账号配置、New API 资源接口和模型状态机由本插件实现。

## 候选对比

| Candidate | Score | Gate | EvidenceLevel | Key Risk | Links |
|---|---:|---|---|---|---|
| panva/openid-client | 93.0 | pass | L2 | API 面向标准 OIDC，New API 扩展字段仍需单独解析 | [GitHub](https://github.com/panva/openid-client) / [npm](https://www.npmjs.com/package/openid-client) |
| panva/oauth4webapi | 86.5 | pass | L2 | 更底层，需要插件拼装更多协议步骤 | [GitHub](https://github.com/panva/oauth4webapi) / [npm](https://www.npmjs.com/package/oauth4webapi) |
| badgateway/oauth2-client | 67.5 | pass | L2 | 成熟度未过线，OIDC 能力和维护活跃度弱于前两者 | [GitHub](https://github.com/badgateway/oauth2-client) / [npm](https://www.npmjs.com/package/@badgateway/oauth2-client) |

## 关键证据

- 2026-08-14 使用 GitHub 仓库搜索 `deepseek harness new api oauth plugin`、`dsh newapi oauth` 和 `topic:deepseek-harness-plugin oauth`，均未发现同类 DSH/Cordis 插件：[GitHub Search](https://github.com/search?q=deepseek+harness+new+api+oauth+plugin&type=repositories)。因此只复用协议库，不引入另一个插件的生命周期或状态模型。
- `openid-client` 官方文档覆盖 discovery、PKCE、Authorization Code、refresh token、userinfo 和撤销：[文档](https://github.com/panva/openid-client/tree/main/docs)。
- `oauth4webapi` 是同一作者维护的底层 OAuth/OIDC 原语库，适合需要完全控制 HTTP 交换的场景：[源码](https://github.com/panva/oauth4webapi)。
- 三个候选均为 MIT、未归档；2026-08-14 检查时前两个最近三天仍有提交。

## 风险与回滚

- New API discovery 扩展不是标准 OIDC 元数据，必须由独立 Zod 解析器拒绝缺失或歧义端点。
- loopback 回调端口必须与管理员登记的 redirect URI 完全一致；端口冲突应明确失败。
- 如 `openid-client` 升级破坏接口，固定当前主版本并回滚到已验证锁文件，不回退到手写协议。

## 下一步执行

1. 以集中 discovery 扩展类型实现 New API API 客户端。
2. 通过宿主的 `authorization` 与 `credentials` 服务保存 OAuth 凭据，本插件只保存非机密实例和账号配置。
3. 用协议测试服务器验证 PKCE、刷新、撤销和资源请求头。
