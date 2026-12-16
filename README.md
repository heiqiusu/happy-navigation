# 快乐大本营导航

深色科技风网址导航，支持搜索、分类筛选、手机适配、自定义网站管理及 JSON 导入/导出。

## 文件结构
- `index.html`：前端页面与管理界面
- `functions/api/sites.js`：Cloudflare Pages Functions API（D1 数据库 CRUD）
- `functions/api/sites/auth.js`：管理员 MFA 绑定、登录和会话接口
- `schema.sql`：创建 D1 数据表并初始化默认网址
- `wrangler.toml`：Cloudflare Pages 根目录构建配置
- `migrations/0002_admin_mfa.sql`：管理员 MFA、恢复码、会话和失败计数表
- `qrcode.mjs`：本地二维码生成库（MIT License）

## 部署到 Cloudflare Pages

1. 在 Cloudflare 控制台创建 D1 数据库，名称可用 `happy-nav-db`。
2. 打开数据库 Console，执行本仓库 `schema.sql` 中的 SQL。
3. 进入 Workers & Pages，创建 Pages 项目并连接 GitHub 仓库 `heiqiusu/happy-navigation`。
4. 生产分支选择 `main`，Framework preset 选 None，Build command 留空，Build output directory 填 `.`（项目根目录）。
5. Pages 项目 Settings → Functions → D1 database bindings，添加绑定：Variable name 为 `DB`，选择刚创建的数据库。
6. Settings → Variables and Secrets 添加 Secret：Name 为 `ADMIN_TOKEN`，Value 设置为仅自己保管的随机密钥。不要把密钥发给任何人或提交到 GitHub。
7. 保存后重新部署，使 Functions、D1 绑定和 Secret 生效。

注意：`wrangler.toml` 不包含虚构的 D1 database_id。请在 Cloudflare Pages 项目设置中创建真实的 D1 绑定 `DB`，不要把占位符 ID 填入配置文件。

部署完成后，若使用尚未启用 MFA 的旧版，管理员可按旧版登录流程管理导航链接；若部署本开发分支，首次需输入 `ADMIN_TOKEN` 完成身份验证器绑定，绑定成功后每次登录都必须同时输入 `ADMIN_TOKEN` 和 6 位动态验证码（或一次性恢复码）。

## 本地预览
直接打开 `index.html`。未连接 D1 时，网站会回退到当前浏览器 localStorage 预览模式，数据不会跨设备同步。

## 安全
不要将 `ADMIN_TOKEN` 写入源码、GitHub 或公开文档。若密钥泄露，请在 Cloudflare 更新 Secret 并重新部署。


## 管理员 MFA（开发分支）

本分支包含兼容 Google Authenticator 与 Microsoft Authenticator 的标准 TOTP 双重验证。启用前需完成以下准备，**不要在生产环境直接照此操作，先完成测试和部署审核**：

1. 在 Cloudflare Pages 的 Variables and Secrets 中新增 Secret：`MFA_ENCRYPTION_KEY`。它必须是 32 字节随机值的 Base64 编码；可在本机终端使用 `openssl rand -base64 32` 生成。不要把生成值发给任何人或提交到仓库。
2. 对现有 D1 数据库执行 `migrations/0002_admin_mfa.sql`。
3. 部署后使用管理员密钥首次生成 TOTP 密钥，扫描页面本地生成的二维码，或在 Google Authenticator / Microsoft Authenticator 中手动输入密钥，再输入动态码完成绑定。二维码在浏览器本地生成，不会发送给第三方二维码服务。
4. 保存系统首次显示的一次性恢复码；每个恢复码只能使用一次。
5. 后续登录需同时提供管理员密钥和动态验证码。管理会话使用 HttpOnly Secure Cookie，最长 8 小时。
6. 登录后台后可在「账户安全」中轮换一次性恢复码，或重新绑定身份验证器。更换身份验证器时，旧身份验证器、旧恢复码和其他现存会话会失效；请在当前会话内完成新设备确认。

注意：当前开发界面同时支持本地二维码扫描和手动输入密钥。MFA 启用后，旧的 Bearer ADMIN_TOKEN 不再能直接调用网站增删改接口。请勿在未完成 Cloudflare Secret、D1 migration 和完整登录测试前部署。
