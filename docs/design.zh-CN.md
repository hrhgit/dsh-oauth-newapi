# Host 设计

## 职责边界

宿主的 `authorization` 与 `credentials` 服务拥有 OAuth 交互和机密生命周期。本插件通过 `newapi.<instanceId>` 注册提供方驱动；状态文件只保存公开实例信息、活动账号 ID、分组、New API 令牌 ID、发现结果和已选模型。

## Client 组合边界

Client 只通过宿主公开的 `ctx.modelEntryRegistry` 发布普通数据描述符，通过 keyed Slot `settings.modelCenter.entry` 提供 React 界面。服务中不传递 ReactNode，也不导入 `dsh-model-manager`：

```text
NewApiModelEntrySource
├─ oauth:newapi:manage       -> newapi-management Slot（站点与登录）
└─ oauth:newapi:<账号>       -> newapi-account Slot（分组、令牌、发现、模型选择）
```

管理入口与账号入口是扁平兄弟关系；账号不是站点卡片的嵌套子页。每次 Remote 命令回传的权威 snapshot 都会更新 source，变更命令还显式刷新该 source，使宿主模型中心能够重新读取入口与统一模型目录。注册、订阅和 Slot 都跟随 Cordis effect/inject 生命周期卸载。

账号 source 同时为已保存模型提供 `ModelDetailTarget`。上下文窗口、最大输出 token 和图片输入能力由 target 声明，统一模型详情据此条件渲染；原子更新会先重新读取权威 snapshot，再写回完整模型列表，避免以旧列表覆盖同一账号中新加入的模型。协议仍属于 New API 接入流程，因为同一路由不能混用两种 wire protocol。

当前发布版宿主类型尚未包含新契约时，`src/client/model-entry-contract.ts` 只做严格的 ambient module augmentation；运行时能力仍由宿主包提供，插件不维护备用全局注册表。

## Discovery 扩展

OIDC discovery 顶层增加 `newapi_endpoints`：

```json
{
  "newapi_endpoints": {
    "api_base_url": "https://example.com/api",
    "inference_base_url": "https://example.com/v1",
    "groups_endpoint": "https://example.com/api/oauth2/groups",
    "tokens_endpoint": "https://example.com/api/oauth2/tokens",
    "managed_token_endpoint": "https://example.com/api/oauth2/managed-token",
    "models_endpoint": "https://example.com/v1/models",
    "supported_apis": ["openai-completions", "openai-responses"],
    "token_id_header": "New-Api-Token-Id"
  }
}
```

当站点只有一个启用的公开 DSH 客户端时，discovery 同时公布：

```json
{
  "newapi_default_client": {
    "client_id": "dsh-public",
    "redirect_uris": ["http://127.0.0.1:11456/oauth/callback"]
  }
}
```

插件默认使用该客户端；Client ID 和回调地址只是兼容旧站点和特殊部署的高级覆盖。零个或多个候选时 New API 不公布该字段，插件也不猜测。

标准端点固定为 `/oauth2/authorize`、`/oauth2/token`、`/oauth2/userinfo`、`/oauth2/revoke` 和 `/oauth2/jwks`。解析器要求端点为绝对 URL、PKCE 列表包含 `S256`，并校验 issuer 完全一致。扩展字段只在 `discovery.ts` 定义，资源客户端和适配器消费规范化结果。

## 状态机

模型发现阶段为 `never → loading → ready/error`。切换分组或令牌后进入 `stale`；重复选择同一项是幂等操作。首次自动发现会先写入 `autoAttemptedAt` 再发请求，保证进程崩溃、页面重载或 OAuth 刷新都不会重复自动触发。失败只更新错误状态，不清空旧列表。

## 模型路由

只有具备活动账号、令牌 ID 和已保存模型的实例才注册路由。access token 在每次请求时从宿主凭据服务解析；令牌 ID作为静态请求头进入该路由。路由更新使用 `AdapterRegistrationHandle.replace()`，避免撤下再注册造成的空窗。
