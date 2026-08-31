# dsh-oauth-newapi

面向 DeepSeek Harness 的 New API OAuth 提供方插件。它复用宿主的授权与凭据服务保存 OAuth 凭据，自己负责站点实例、账号选择、分组、令牌、模型发现和模型路由。

## 模型中心入口

插件不再创建独立的 New API 设置导航。它向宿主公开的 `modelEntryRegistry` 注册动态 OAuth 入口：

- “New API”入口只负责添加和管理 OAuth 站点；
- 每个已登录账号是一个与 Base URL/API Key 直连提供方同级的模型入口；
- 账号入口保留 New API 专属的分组、令牌、discovery、协议和模型选择流程，保存后由统一模型中心继续显示该入口下的模型详情。

入口数据通过 Cordis 服务传递，React 界面通过 keyed Slot `settings.modelCenter.entry` 挂载；插件不依赖模型管理器的私有导出。宿主模型中心未提供该公开服务时，插件不会回退创建第二套设置页。

## 配置

```yaml
- id: llm-newapi-oauth
  name: dsh-oauth-newapi
  config:
    instances:
      - id: company
        displayName: Company New API
        issuer: https://newapi.example.com
```

Cordis 配置中的实例是只读预置。用户界面创建的实例保存在 `$DSH_HOME/oauth/newapi.json`；相同 ID 下预置实例优先。
New API 会通过 discovery 公布站点的唯一公开 DSH 客户端，普通配置只需站点地址。旧站点或特殊部署可在高级设置中覆盖 `clientId` 和 `redirectUri`；回调地址必须与 OAuth 应用登记值完全一致，并使用当前机器可监听的固定 loopback 端口。

## 协议约定

- OAuth：Authorization Code + PKCE S256，仅公开客户端。
- scopes：`openid profile offline_access newapi:groups.read newapi:tokens.read newapi:tokens.create newapi:inference`。
- 推理鉴权：`Authorization: Bearer <OAuth access token>` 与 `New-Api-Token-Id: <token id>`。
- discovery 文档必须包含顶层 `newapi_endpoints` 扩展；可选的 `newapi_default_client` 公布唯一默认公开客户端，字段定义见 `src/discovery.ts`。
- access token 和 refresh token 仅由宿主的 `authorization` 与 `credentials` 服务管理，不进入本插件状态文件或 Remote。
- 浏览器只持久化站点表单、搜索词和协议等非机密草稿，键均带作用域和版本；API key、New API token、OAuth token、busy/error 状态不写入 `localStorage`。
- 可自动刷新的 Access Token 到期时间只供 Host 判断刷新，不在通用账号界面展示。

首次完成账号、分组和令牌配置后，Host 自动获取一次模型；自动尝试在请求前持久化，因此失败或重启不会重复触发。后续由用户手动刷新，失败时保留上一次成功模型列表。

## 开发验证

```sh
pnpm run typecheck
pnpm test
pnpm run build
pnpm run pack:check
```
