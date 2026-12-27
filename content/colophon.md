+++
title = "Colophon"
slug = "colophon"
created = 2026-12-03
updated = 2026-12-27
dated_lists = true
+++

`Colophon` 原本指书末的版权页，记录纸张、字体与印刷信息；在个人网站里，它用来交代这个站点是怎么造出来的。

## 站点架构

- **生成与主题**：使用 [Hugo](https://gohugo.io/) 构建，搭配自己逐步打磨的定制主题 `lmy`。目前采用靛青配色，支持系统浅色与深色模式自动切换，尽量保持零重型依赖与轻快的加载速度。
- **托管与配图**：源码托管在 GitHub，由 Cloudflare Pages 自动构建部署，并通过 GitHub Actions 每天定时触发一次构建；配图存放在独立图床，经由 Cloudflare Image Transformations 按需缩放输出 WebP / AVIF。
- **评论系统**：基于 Cloudflare Workers 与 D1 自建的轻量评论服务（[我还是自己做了博客评论系统](/blog/my-own-blog-comment-system/)），支持点赞投票、Telegram 新留言推送与直接回复、Resend 邮件提醒，以及每周自动加密备份。
- **站内小部件**：基于 Hugo 生成的静态 JSON 实现站内搜索，另配有原生图片点击放大、加密文章与折叠块等小功能。

## 写作与发布

日常在 CotEditor 中用 Markdown 写稿，搭配几组自己折腾的 LaunchBar 动作，把新建草稿、引用旧文、上传配图、同步发布与发碎碎念压缩成几个词：

- [如何用 LaunchBar，把同步博客压缩成一个词？](/blog/launchbar-hugo-sync/)
- [我把写博客的杂活自动化了](/blog/automating-my-blog-workflow/)
- [如何用 LaunchBar 快速引用自己的旧文章？](/blog/copy-blog-links-with-launchbar/)

## 站点演进

- 2026-12-27 打磨全站中文排版与纸墨质感：柔化靛青配色的纸白与大色块饱和度，去掉行内代码边框、引用块底色与表格竖线，调整小标题间距比例与全站中英自动间距；重做文章右侧目录轨道与滚动定位，优化深色模式代码块语法高亮与无图精选卡片，并将 [Sparks](/notes/) 正文字号对齐博文、改为眉题置顶展示。
- 2026-12-13 将 [Sparks](/notes/) 移入顶部导航栏（[Now](/now/) 移至页脚），导航调整为 Blog / Sparks / Picks / About；重构 Sparks 为按月分组的无头像纸面流，新增主题筛选与列表页图片点击放大。
- 2026-12-03 新增本 Colophon 页面，从 [About](/about/) 拆分出 [Uses](/uses/)，并加上[微信赞赏码](/about/#coffee)。
- 2026-11-13 正式启用新笔名「梁三川」（[一不小心改了笔名](/blog/hello-liang-sanchuan/)）。
- 2026-10-20 告别 Giscus，基于 Cloudflare Workers + D1 上线自建评论系统（[我还是自己做了博客评论系统](/blog/my-own-blog-comment-system/)）。
- 2026-09-24 开始把博客当作个人网站来经营，陆续整理出 [书籍](/books/)、[电影](/movies/)、[写作](/writing/)、[深圳](/shenzhen/) 等主题页（[我开始把博客当作个人网站来做](/blog/blog-as-personal-website/)）。
- 2026-05-30 给博客做了一轮版式与细节打磨（[折腾博客是一种病](/blog/tinkering-with-a-blog-is-a-disease/)）。
- 2026-03-15 借助 Claude Code 重新设计并切换到自研主题 `lmy`。
- 2026-01-14 重新折腾了站内搜索与归档页面（[这两天我在折腾博客](/blog/tweaking-my-blog-search-and-archives/)）。
- 2025-10-25 第一次给博客加上评论功能（[我终于给博客加上评论功能](/blog/add-comments-to-blog/)）。
- 2025-07-01 为了 [Bear-blog](https://github.com/janraasch/hugo-bearblog) 主题，从 Hexo 迁移到 Hugo（[分享一下我的博客](/blog/250701-share-my-blog/)）。
- 2023-10-23 搭建起人生第一个基于 GitHub Pages 的博客（[2023年10月23日，我拥有了自己的博客](/blog/i-have-my-own-blog/)）。

{{< details "旧版截图留念（2025 年 Bear-blog 时期）" >}}
![2025 年 7 月刚迁到 Hugo Bear-blog 主题时的博客](https://img.liangmouyin.com/2025/07/aab5c5d656839734196f71dc4dc6991c.png "2025-07-01 从 Hexo 迁移到 Hugo Bear-blog 主题")
{{< /details >}}
