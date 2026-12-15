# 快乐大本营导航

深色科技风网址导航，支持搜索、分类筛选、手机适配、自定义网站管理及 JSON 导入/导出。

## 文件结构
- `index.html`：前端页面与管理界面
- `functions/api/sites.js`：Cloudflare Pages Functions API（D1 数据库 CRUD）
- `schema.sql`：创建 D1 数据表并初始化默认网址
- `wrangler.toml`：Cloudflare Pages 配置示例

## 部署到 Cloudflare Pages

1. 在 Cloudflare 控制台创建 D1 数据库，名称可用 `happy-nav-db`。
2. 打开数据库 Console，执行本仓库 `schema.sql` 中的 SQL。
3. 进入 Workers & Pages，创建 Pages 项目并连接 GitHub 仓库 `heiqiusu/happy-navigation`。
4. 生产分支选择 `main`，Framework preset 选 None，Build command 留空，Build output directory 填 `/`。
5. Pages 项目 Settings → Functions → D1 database bindings，添加绑定：Variable name 为 `DB`，选择刚创建的数据库。
6. Settings → Variables and Secrets 添加 Secret：Name 为 `ADMIN_TOKEN`，Value 设置为仅自己保管的长随机密钥。
7. 保存后重新部署。

部署完成后，打开网站右上角「网站管理」，输入 `ADMIN_TOKEN` 即可管理导航链接。

## 本地预览
直接打开 `index.html`。未连接 D1 时，网站会回退到当前浏览器 localStorage 预览模式，数据不会跨设备同步。

## 安全
不要将 `ADMIN_TOKEN` 写入源码、GitHub 或公开文档。若密钥泄露，请在 Cloudflare 更新 Secret 并重新部署。
