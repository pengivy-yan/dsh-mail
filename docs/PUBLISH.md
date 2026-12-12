# 发布 DSH Mail

这个插件有两种发布方式：**GitHub 源码仓库**（最简单，用户克隆后用「添加插件」选目录）和 **npm 包**（用户用 `plugin_manager install_bundle` 一条命令安装）。两者可以同时做。

发布前确认：

- `npm test` 全部通过，`npm run check` 无语法错误。
- 已重新执行 `npm run build`，`index.js` 包含最新 host 代码。
- 仓库里不要提交 `node_modules/`、`accounts.json`、`oauth-clients.json`、`.credentials.yaml`；`.gitignore` 已覆盖这些。
- 不要提交任何真实邮箱密码、授权码、OAuth Client Secret 或 refresh token。

## 方式一：GitHub 仓库

1. 在 GitHub 新建空仓库，例如 `dsh-mail`。
2. 在本目录初始化并推送：

```bash
cd E:/study/dsh/dsh-mail
git init
git add .
git commit -m "DSH Mail 0.1.0"
git branch -M main
git remote add origin https://github.com/<your-name>/dsh-mail.git
git push -u origin main
```

3. 用户可以：

```bash
git clone https://github.com/<your-name>/dsh-mail.git
```

然后在 DSH 的 **Plugins → Add plugin** 里选择克隆下来的 `dsh-mail` 目录；或者：

```text
plugin_manager  action=install_bundle  target=<克隆目录的绝对路径>
```

仓库里已经提交打包好的 `index.js`（host 半边，内含 imapflow/mailparser/nodemailer）和 `client.js`（客户端），所以用户**不需要** `npm install` 或 `npm run build`。

4. 在仓库 About 里填简介、Topics（`dsh`、`dsh-plugin`、`email`、`imap`），方便别人搜索。

## 方式二：npm 包

`package.json` 当前是 `"name": "@local/dsh-mail"`、`"private": true`，这是本地插件名，不能直接发布。发布前改两处：

```json
{
  "name": "@<your-npm-scope>/dsh-mail",
  "private": false
}
```

如果不想用 scope，也可以改成未被占用的名字，例如 `dsh-mail-plugin`。改完后：

```bash
cd E:/study/dsh/dsh-mail
npm login
npm publish --access public
```

用户在 DSH 里安装：

```text
plugin_manager  action=install_bundle  target=@<your-npm-scope>/dsh-mail
```

更新版本时改 `version`，重新 `npm run build`、`npm publish`。

## 提交到社区索引

- **awesome-dsh-plugin**：向 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 提 PR，在插件列表中加入一条：名称、仓库链接、一句话简介、截图（可选）。按仓库 CONTRIBUTING 的格式来。
- **DSH 插件市场 / 社区索引**：如果使用 `dsh-market` 或官方 Discover，按对应索引仓库的 `plugin.json` / 条目格式提交；通常需要包名、描述、版本、图标和安装方式。
- 发布后把 README 里的 `<your-name>` 占位符替换成真实仓库地址。

## 发布检查清单

- [ ] `package.json` 的 `files` 包含 `index.js`、`client.js`、`cordis.patch.yml`、`locale`、`docs`、`icon.svg`、`README.md`
- [ ] `index.js` 是最新构建（修改 host 源码后必须重新 `npm run build`）
- [ ] `client.js` 能被 `node --check` 通过
- [ ] 图标为 36×36、透明背景、无文字
- [ ] README 的安装、OAuth、限制说明与实际一致
- [ ] 没有把本地账户数据或任何密钥提交进 Git
