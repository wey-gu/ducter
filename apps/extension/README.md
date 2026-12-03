# Ducter 浏览器插件

Ducter 的 Chrome / Chromium（含 ego Lite）Manifest V3 扩展：在任意技术网页上，把**中文导读 + 结合你的 nMem 记忆的背景讲解 + `/teach` 概念串讲 + `/bro` 大白话（ELI5）+ 外链先读再跳 + 页内双语对照**收进一个不打断阅读的侧边栏；随时可把这一页「发给 老大」，交给 Ducter 伙伴接着做。

默认路由全部走你本机的 Magpie 网关与 Nowledge Mem，不经过任何第三方托管服务；发给伙伴只走本机 Ducter（`127.0.0.1:7777`）。

## 怎么用

1. 打开任意页面，例如 `https://github.com/wey-gu/ducter/issues/294`。
2. 右下角出现 **Ducter** 浮动条（小泥人 + 菜单）。菜单里是当前站点的技能：导读、概念串讲、翻译、`/bro` 换个说法、打开侧栏；不同站点默认技能不同（GitHub Issue / PR / X / 普通网页）。
3. 侧边栏顶部选技能、勾「记住此站点默认」、切 **ELI5 大白话** 开关；四个标签页：**导读 / 翻译 / 概念 / 问**。
   - **导读**：一屏讲清这页在解决什么问题、与你记忆的差异（nMem 不可达时明示降级为仅页面事实），PR / Issue 还能按回复逐条聚焦。
   - **翻译**：视口优先逐段双语，滚动自动续译，代码块自动保护，持久缓存秒开。
   - **概念**：核心术语串成一串可展开的讲义。
   - **问**：就这一页随手提问（自动带上页面与记忆），流式作答。
4. 底部：三个状态点（模型 / 记忆 / Ducter），选伙伴、可附一句话，点 **发给 老大** 才会发送；不点不发。
5. 右键链接「Ducter：先解释这个链接」、右键选中文字「Ducter：翻译讲解选中内容」；正文链接悬停有「Ducter 先解释」气泡。

## 安装

### ego Lite（Hanson 的 MacBook Air 已装好）

已预装并固定到工具栏，扩展 ID `peiimckmcblhpkdddfmlbiieidjmecli`。更新代码后到 `chrome://extensions/` 点「重新加载」即可。

### 其他 Chromium 浏览器

1. 注册本机轻桥（只需一次，为 ego Lite / Chrome / Chromium 写入 Native Messaging 清单）：
   ```bash
   ./bridge/install-bridge.sh
   ```
2. `chrome://extensions/` 开启开发者模式，「加载已解压的扩展程序」选本项目的 `extension/` 目录。
3. 固定到工具栏。

## 配置（侧边栏右上角「设置」）

| 用途 | 默认 | 说明 |
|---|---|---|
| Magpie 基址 | `http://127.0.0.1:3425/v1` | 本机 OpenAI 兼容网关，无需密钥 |
| 翻译 | `group/klsz-deepseek-flash` | 关闭冗余思考，视口优先 + 滚动懒加载 |
| 导读 / 概念 / 外链 / 提问 | `group/klsz-deepseek-flash` | SSE 流式，首字约 1–3 秒 |
| 深度重讲 / 深度拆解 | `group/klsz-kimi-k3-1-pro` | 按需调用 |
| 自动降级备选 | `group/gap-neon` | 主模型失败时回退 |
| Ducter | `http://127.0.0.1:7777` | 本机 Ducter；「测试连接」会列出伙伴 |
| 记忆（nMem） | 轻桥模式 | 密钥留在 `~/.nowledge-mem/config.json`，不进浏览器 |

### nMem 接入

- **轻桥（默认）**：扩展经 Native Messaging 调用 `bridge/nmem_bridge.mjs`，直接读 `~/.nowledge-mem/config.json` 并行请求 `memories/search` 与 `threads/search`（无配置时回落 `nmem` CLI）。避开 macOS 系统 PAC 代理导致的 502。
- **HTTP 直连（备选）**：设置页填 nMem API 基址与 Key，仅存于本地扩展存储。
- **降级**：nMem 超时或不可达时自动退化为「仅页面事实」，侧边栏「记忆」点与导读卡都会明示。

### 技能

- 内置技能按站点适配：GitHub Issue / PR 默认「导读、概念串讲、翻译、/bro」；X 默认「导读、/bro、翻译」；其他网页默认「导读、翻译、概念串讲」。
- 设置页「技能」可添加自定义技能（名称、适用站点、提示词、模型、是否带页面 / 选中内容 / 记忆），也可「从本机导入技能」把 `~/.agents/skills` 里的纯提示类技能一键加入。
- 侧边栏「记住此站点默认」把某个技能记为该站点的默认，下次打开自动执行。

## 怎么关闭、卸载或回退

- 临时关闭译文：侧边栏「隐藏双语」，或段落顶部「隐藏本块译文」。
- 停用或卸载：`chrome://extensions/` 找到 **Ducter**。
- 卸载轻桥清单：删除 `~/Library/Application Support/{Citro Labs/ego lite,Google/Chrome,Chromium}/NativeMessagingHosts/com.nmem.page_tutor_bridge.json`。
- 回退 ego Lite 配置：安装前的 `Preferences` / `Secure Preferences` 备份在 `~/.nmem-page-tutor-ego-backup/`。

## 架构

- **Content Script**（`content.js`）：DOM 提取、评论锚点识别、视口懒加载、双语注入、Shadow DOM 浮动条与划词 / 链接气泡。
- **Service Worker**（`background.js`）：统一 `RUN_SKILL` 调度（内置技能 → 既有 run* 路径；自定义技能 / 提问 → 流式 Magpie），持久 LRU 缓存（120 条 / 4 MB），并发去重，外链抓取，Ducter 状态与转发。
- **技能注册表**（`lib/skills.js`）：`detectSite` + `SITE_PRESETS` + 自定义技能，解耦站点适配与执行。
- **本机轻桥**（`bridge/nmem_bridge.mjs`）：Native Messaging，动作 `search` / `ping` / `ducter_status` / `ducter_share` / `list_local_skills`。`ducter_share` 调 `POST /api/share`（幂等 `clientId`），内容在 Ducter 侧按不可信数据围栏。
- **侧边栏**：Pebble 主题（亮 / 暗随系统），模型文本一律 `textContent` 渲染，不注入 HTML。

## 开源借鉴与许可证边界

全部代码独立编写（clean-room），未拷贝第三方源码，仅在架构与 DOM 安全思路上参考：

- **immersive-translate**（闭源，无开源许可证）：侧边栏 + 双层脚本架构。
- **fishjar/kiss-translator**（GPL-3.0）：自定义标签插在原段之后、分批翻译与本地缓存。
- **FluentRead/FluentRead**（GPL-3.0）：保护 `<pre>/<code>/<kbd>/<samp>/<var>` 与 `notranslate`、行内代码占位符协议。

## 已知不足

1. 首开冷启动有 nMem 网络延迟（约 2 秒），之后流式出字；命中缓存约 0.4 秒且 0 请求。
2. GitHub 折叠的旧评论需先点开再刷新才纳入。
3. 需登录态的外链降级为「仅据链接与当前页说明」。
4. 「发给伙伴」走 `POST /api/share`，内容作为分享消息进入对话，不会自动携带页面外的更多上下文。
5. 扩展 ID 固定（`manifest.json` 内公钥），换目录重新打包需重跑 `./bridge/install-bridge.sh <新ID>`。

## 本地开发与测试

```bash
npm test          # 18 项，不碰真实 nMem
npm run test:live # 另含轻桥真实检索（需本机 nMem）
```

覆盖：站点识别与技能解析、查询构建、设置与自定义技能归一化、翻译过滤与占位符往返、分段批处理、模型 JSON 容错解析、流式部分 JSON、持久缓存 TTL / LRU、防注入围栏、Native Messaging 帧编解码与轻桥实测。
