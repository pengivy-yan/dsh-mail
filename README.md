# DSH Mail

把 research-mail 桌面版的邮件能力搬进 DeepSeek Harness 的本地插件：左侧边栏一个「邮件」入口，主工作区三栏收发邮件，凭据保存在 DSH 凭据库，不离开本机。

## 安装

### 从本地目录

在 DSH 的 **Plugins → Add plugin** 里选择本目录；或在会话里让插件管理器安装：

```text
plugin_manager  action=install_bundle  target=<本目录的绝对路径>
```

### 从 GitHub

```bash
git clone https://github.com/pengivy-yan/dsh-mail.git
```

然后在 DSH 的 **Plugins → Add plugin** 里选择克隆下来的 `dsh-mail` 目录。仓库里已提交 `index.js`（host 半边，已打包 imapflow/mailparser/nodemailer）与 `client.js`（无构建客户端），安装时不需要执行 npm 安装或构建。安装后刷新 GUI；host 半边若未热更新，重启一次 DSH。

### 从 npm（发布后）

```text
plugin_manager  action=install_bundle  target=@<your-scope>/dsh-mail
```

发布步骤见 `docs/PUBLISH.md`。

## 使用

1. 点左栏「邮件」。
2. 「添加账户」：163/126/QQ 填邮箱 + 客户端授权码（不是登录密码）；Gmail / Outlook 必须用网页登录（OAuth）添加，不需要授权码；其他邮箱选「自定义」，填 IMAP/SMTP 主机与端口。
3. 163/126/QQ/自定义账户添加时会先测试 IMAP 登录，失败不保存；Gmail 走 Google API 验证，登录成功后自动加入账户列表。
4. 选账户看文件夹与最近 60 封邮件；点开阅读；「写邮件」发送纯文本邮件（必须显式确认）。
5. 阅读器里点「翻译」，用当前 DSH 模型把正文译成中文（中文正文则译成英文）。不下载本地模型，也不需要额外 API Key；正文超过 8000 字符会提示分段。

### 网页登录（OAuth）

- Gmail：在 Google Cloud Console 创建 OAuth 客户端 ID，类型选「桌面应用」，把 Client ID 与 Client Secret 填进「OAuth 应用配置」。桌面应用使用本机回环地址，端口由插件自动选择，不需要登记固定回调地址。登录后 Gmail 的收件、读信与发信都走 Gmail API（HTTPS），不依赖 IMAP/SMTP 端口。
- Outlook：在 Azure Portal「应用注册」创建支持个人 Microsoft 账户的应用，身份验证里添加「移动和桌面应用程序」平台，重定向 URI 填 `http://localhost/oauth/callback`，允许公共客户端流；只填 Application (client) ID，不需要客户端密码。
- 登录在系统浏览器完成，插件不读取或保存邮箱密码；只保存 OAuth refresh token（凭据库）和 OAuth 应用配置（`oauth-clients.json`，权限 0600）。
- OAuth 应用配置由用户自备：插件不内置任何第三方 Client ID / Secret，也不使用他人的应用凭据。

## 安全边界

- 授权码写入 DSH 凭据库（`<DSH_HOME>/.credentials.yaml` 的 record，`kind: grant`），`accounts.json` 只存元数据；凭据库是 owner-only 的本地明文文件，不是系统钥匙串。
- 邮件 HTML 视为不可信：移除脚本/iframe/表单/事件处理器，远程图片与远程链接被剥离，只在 `sandbox` + CSP 的 iframe 里显示。
- 插件不实现「AI 自动发送/转发/删除」；发送必须由用户在确认框里点确认。
- 「翻译」是显式操作：点按钮会把当前邮件纯文本正文发给当前 DSH 模型提供方；不会自动翻译，也不会把译文写回服务器。
- 写接口只接受同源（或 127.0.0.1）带 `x-dsh-mail-client: 1` 头的 JSON 请求，防止其他网页借浏览器调用本地服务。
- 不加载远程邮件资源，不下载附件；邮件正文最多 8MB，列表最多 60 封。

## 已实现 / 未实现

已实现：多账户（163/126/QQ/Gmail/Outlook + 自定义 IMAP/SMTP）、Gmail 与 Outlook 网页登录（OAuth，浏览器授权、自动续期；Gmail 收发走 Gmail API）、文件夹、收件列表与分页、纯文本阅读与安全 HTML、写/发纯文本邮件（确认后）、删除账户、测试连接、用 DSH 模型在线翻译正文。

未实现（相对原桌面版）：附件下载、删除/移动邮件、自动刷新与桌面通知、独立窗口/托盘、代理。

## 开发

```bash
npm run build   # esbuild 打包 src/host/index.js -> index.js
npm run check   # 语法检查
npm test        # node:test：store/mail/api/sanitize/client/translate/oauth/oidc 共 45 项
```

架构与接口见 [docs/DETAIL.md](docs/DETAIL.md)。
