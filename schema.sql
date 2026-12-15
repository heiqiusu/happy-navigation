CREATE TABLE IF NOT EXISTS sites (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🔗',
  category TEXT NOT NULL
);

INSERT OR IGNORE INTO sites (id,name,description,url,icon,category) VALUES
('d1','百度','中文网页搜索','https://www.baidu.com','🔎','搜索'),
('d2','必应','微软搜索引擎','https://www.bing.com','🅱️','搜索'),
('d3','Google','全球网页搜索','https://www.google.com','🌐','搜索'),
('s1','微博','热点与社交动态','https://weibo.com','💬','社交'),
('s2','知乎','问答与知识分享','https://www.zhihu.com','🧠','社交'),
('v1','哔哩哔哩','视频与弹幕社区','https://www.bilibili.com','📺','影音'),
('v2','YouTube','视频与创作者','https://www.youtube.com','▶️','影音'),
('t1','GitHub','代码托管与开源社区','https://github.com','🐙','工具'),
('t2','Cloudflare','网站部署与网络服务','https://dash.cloudflare.com','☁️','工具'),
('t3','Canva','在线设计工具','https://www.canva.com','🎨','工具'),
('t4','DeepL','在线翻译','https://www.deepl.com/translator','🌍','工具'),
('l1','维基百科','自由的百科全书','https://zh.wikipedia.org','📚','学习');
