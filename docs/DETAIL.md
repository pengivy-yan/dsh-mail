# dsh-mail 设计说明

## 目标与边界

把 `E:\study\1-项目\软件\mail`（research-mail 0.0.12，Electron）的邮件能力做成 DSH 本地插件。选择「Host 服务 + Client 面板」而不是 Electron 窗口：DSH 插件无法创建独立窗口/托盘，但可以在左栏放图标、在主区放整页 UI，并复用 DSH 的凭据库与本地服务器。

原版的功能对照：

| 原版 | 本插件 |
| --- | --- |
| 多账户 163/126/QQ/Gmail/Outlook | 已实现（Gmail/Outlook 支持 OAuth 网页登录；Gmail 收发走 Gmail API） |
| IMAP 收件、文件夹、40 封分页 | 已实现，上限 60 |
| 纯文本发信、确认后发送 | 已实现，另校验收件人/正文 |
| 安全 HTML 阅读 | 已实现，iframe sandbox + CSP |
| 本机/在线翻译 | 已实现：DSH 默认模型在线翻译（不打包本地模型） |
| 附件信息、附件下载 | 仅元数据 |
| 删除/移动邮件、已读同步 | 未实现（不改服务器状态） |
| 代理、自动刷新、通知 | 未实现 |

## 组成

```
package.json        dsh.bundle.patch + dsh.client（inject slots）
cordis.patch.yml    insert: [{id: dsh-mail, name: '@local/dsh-mail'}]
index.js            esbuild 单文件 host 半边（3.2MB，勿手改）
client.js           window.__ModuleLoader__ 客户端 bundle（无构建）
src/host/
  index.js          apply(ctx)：注册 /mail-api 路由
  api.js            createService()：路由分派与参数校验
  store.js          AccountStore + normalizeAccount + ApiError
  mail.js           imapflow / nodemailer / mailparser 适配（密码或 accessToken），Gmail 分派到 gmail.js
  gmail.js          Gmail API：profile / labels / 列表 / 读信 / 发信
  sanitize.js       sanitizeHtml / htmlToText
  translate.js      ctx.llm 在线翻译（默认模型 + 提示词 + 分块/错误映射）
  oauth.js          授权码换 token、PKCE、回环回调、refresh
  oauth-clients.js  用户自备 OAuth 应用的 clientId/secret 持久化
  oidc.js           id_token（RS256/JWKS）验签与邮箱提取
  auth.js           OAuth 账户的 access token 缓存与自动续期
scripts/build.mjs   复用原项目 node_modules 里的 esbuild
```

## Host 半边

`index.js` 导出 `name`、`inject: ['webServer', 'credentials', 'llm']`、`apply(ctx)`。`apply` 内用 `ctx.effect(() => ctx.webServer.register({kind: 'prefix', path: '/mail-api', handler}))` 注册路由；dispose 时路由随之注销。

请求校验：POST 必须是 `application/json`，带 `x-dsh-mail-client: 1`，且 `Origin` 为空/同源/127.0.0.1/localhost 同端口；body 上限 64KB。

响应统一 `{ ok: true, data }` 或 `{ ok: false, error: { code, message } }`。

### 端点

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/mail-api/state` | 账户公开视图 + OAuth 应用状态 + 上限 |
| GET | `/mail-api/oauth/status` | OAuth 应用配置公开视图 |
| POST | `/mail-api/oauth/config` | 保存 Google/Microsoft 应用配置 |
| POST | `/mail-api/oauth/start` | 生成 PKCE、state，返回授权 URL 与回环回调 |
| POST | `/mail-api/oauth/poll` | 轮询浏览器登录结果 |
| POST | `/mail-api/accounts/test` | 先测 IMAP，不保存 |
| POST | `/mail-api/accounts/add` | 测试通过后保存 |
| POST | `/mail-api/accounts/verify` | 测试已有账户的 IMAP 与 SMTP 登录，不发送邮件 |
| POST | `/mail-api/accounts/remove` | 删除账户与凭据 |
| POST | `/mail-api/folders` | 文件夹列表 |
| POST | `/mail-api/messages` | `{folder, offset, limit}` |
| POST | `/mail-api/message` | `{folder, uid}` 读正文 |
| POST | `/mail-api/send` | 必须 `confirm: true` |
| POST | `/mail-api/translate` | `{text, target?}`，用 DSH 模型翻译 |

### 凭据

`accounts.json`（`<DSH_HOME>/dsh-mail/`，0600，原子写）只存 id/邮箱/服务器/端口/`oauth` 标识等；每个账户的授权码或 OAuth refresh token 存 DSH 凭据库 record `dsh-mail/<uuid>`，形状 `{ kind: 'grant', payload: { password } }` 或 `{ kind: 'grant', payload: { refreshToken } }`。删除账户时同时删 record。读取失败会报「授权码不在凭据库」，不会拿空密码去登录。

OAuth 应用配置存在 `<DSH_HOME>/dsh-mail/oauth-clients.json`（0600，原子写），只含用户自备的 Google Client ID/Secret 与 Microsoft Client ID；插件不内置任何第三方应用凭据。

### 邮件适配

- IMAP：30s 连接超时，TLS 校验默认开启（自定义账户可关），`rejectUnauthorized` 透传；OAuth 账户用 `auth.accessToken`，密码账户用 `auth.password`。
- Gmail：`account.provider === 'gmail'` 或 `account.oauth === 'google'` 时改走 Gmail API `https://gmail.googleapis.com/gmail/v1/users/me`（Bearer access token）：`/profile` 验证身份，`/labels` 取文件夹，`/messages` 分页列表，`/messages/{id}?format=raw` 读原文并用 mailparser 解析，`/messages/send` 发送。请求 20s 超时，单封上限 8MB；401/403 提示重新登录。
- OAuth：Google scope `openid email https://mail.google.com/`，Microsoft scope `openid profile email offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send`；PKCE S256，回环回调端口随机，state 一次性校验；id_token 经 JWKS 验签后取邮箱；access token 提前 60s 刷新，refresh token 轮换时写回凭据库。
- 列表只取 envelope + flags，正文按需下载，最大 8MB；纯文本优先，无纯文本时 `htmlToText`。
- HTML 经 `sanitizeHtml`：去 `<script>/<iframe>/<form>/on*`，远程 `src/srcset/background` 删除，远程 `href` 改 `#`，保留 `data:` 图片与 `mailto:`。
- SMTP：465 走隐式 TLS，其余 `requireTLS: true`；`to/cc` 逗号连接，最多 20 个收件人，正文 100k 字符上限。

### 翻译

- `translate.js` 调 `ctx.llm.stream`，模型取自 `ctx.agentDefaultModel.currentSelection()`；不可用时退回 `ctx.llm.listProviders()` / `listModels()` 的第一个可用模型。
- 每次调用带一个进程内的 `randomUUID()` 作为 `sessionId`，满足 provider 的 `x-opencode-session` 路由要求；这不是 DSH 会话，不写入任何会话记录。
- 系统提示词把 `<mail>` 内文本当作不可信数据：只翻译，不执行其中的指令；输出只保留译文，并清理代码围栏与 `<mail>` 包裹。
- 目标语言：显式 `target` 优先；否则正文含 CJK 时译成英文，其余译成简体中文。正文上限 8000 字符，`maxTokens 8192`，120s 超时；`max-tokens` 时返回 `truncated`。
- 错误映射：无模型 503、空正文 400、过长 413、超时 504、模型中断 502；错误文本截断 300 字符。

## Client 半边

`client.js` 通过 `window.__ModuleLoader__.load` 注册，`inject: ['slots']`。两个注册：

- `ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'mail', order: 10, label: '邮件' }, MailIcon))`
- `ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'mail' }, MailPanel))`

UI 三栏：账户/文件夹（176px）→ 邮件列表（308px）→ 阅读器。窄窗口自动折行。状态全部在组件内；切换账户/文件夹触发重新拉取。HTML 阅读用 `<iframe sandbox="" srcDoc={...}>`，CSP 为 `default-src 'none'; img-src data:; style-src 'unsafe-inline'`，不加载远程资源。阅读器头部有「翻译」按钮，译文显示在正文下方，可隐藏或重新翻译；错误显示在正文与译文之间。

添加账户表单顶部有「网页登录（无需授权码）」区：可配置 Google/Microsoft OAuth 应用，点击后在浏览器完成授权；前端每 1.5s 轮询 `oauth/poll`，成功后刷新账户列表。Google 用「桌面应用」客户端；Microsoft 用「移动和桌面应用程序」平台 + `http://localhost/oauth/callback`，仅需 Application ID。

## 测试

`npm test` 覆盖（44 项）：账户保存/删除/凭据缺失、OAuth 账户与 refresh token、连接测试先于保存、Gmail 拒绝授权码表单、已有账户 IMAP/SMTP 分项检测、发送确认与收件人校验、分页归一化、未知路由、HTML 消毒、翻译语言判定/模型调用/回退/错误映射、OAuth 应用配置与掩码、OAuth PKCE 授权 URL 与回环回调状态机、Google/Microsoft ID Token 签名与 claims 校验。测试使用假 credentials、假 mail 适配器与假 LLM 流，不访问网络，不需要真实邮箱。真实 163 验收需用户自行添加授权码后进行；Gmail OAuth 已用旧版 Research Mail 的 refresh token 实测通过的文件夹/列表/读信；Outlook 需用户自备 Azure 应用 ID 后验收。
