# AI 阅读

在左侧导航里增加一个「AI 阅读」入口（排在「插件」上方），用独立面板订阅并阅读 RSS / Atom 源。

## 用法

1. 点左侧导航的 AI 阅读图标。
2. 在右上角的输入框里粘贴一个 RSS / Atom 链接，点「添加」。添加成功后会立刻抓取一次，订阅标题取自源自身的 `<title>`。
3. 条目按发布时间从新到旧排列，显示标题、来源、时间和摘要；点条目在新标签页打开原文。
4. 上方的订阅标签可以只看某一个源；标签上的 × 取消订阅。
5. 「刷新」重新抓取全部订阅。

## 阅读弹窗与注意力时长

点条目不再跳新标签页，改为面板内浮层（`role="dialog"`，Esc 或点遮罩关闭，右下角可「在原页打开」）。正文由宿主抓取后抽成纯文本段落——不嵌第三方页面，公众号这类拒绝 iframe 的站点也能读。

弹窗打开即开始计时，1 秒一跳：

- `mousemove` / `mousedown` / `wheel` / `keydown` / `touchstart` / `scroll` 任一发生记为「有活动」
- **连续 60 秒无上述活动视为闲置**，这段时间只计入 `idleMs`，不计入 `activeMs`
- 页面切到后台期间同样计闲置
- 弹窗底部实时显示「已读 3m05s」，闲置时标注「（闲置中）」

计时分段落盘而非关闭时才写：切后台写一段、页面卸载用 `sendBeacon` 写一段、关闭再写最后一段，每段只报增量，因此不重复计数也不丢尾巴。

### 注意力日志

`~/.dsh/ai-reading/attention.jsonl`（跟随 `$DSH_HOME`），一行一个阅读片段：

```json
{"v":1,"at":"2026-11-28T07:32:07.107Z","openedAt":"2026-11-28T07:30:07.111Z",
 "url":"http://mp.weixin.qq.com/s?...","title":"投资是驱动经济增长的重要引擎",
 "feedId":"e6d6128ef903","activeMs":95001,"idleMs":25000,"wallMs":120000,
 "idleThresholdMs":60000,"reason":"close"}
```

- `activeMs` 有活动的阅读时间，`idleMs` 闲置时间，`wallMs` 该片段墙钟时长，`at` 为片段结束时刻
- `reason` 为 `close` / `hidden` / `unload`，区分关弹窗、切后台、离开页面
- 宿主对数值钳制（单段上限 6 小时、闲置阈值上限 10 分钟），`url` 只接受 http(s)

## 图片

图片不直连第三方图床：宿主代理一次、留档一份、同源返回。

- 转换器把 `<img>` 变成 `![alt](原图地址)`，优先取 `data-src`（公众号的真实位图在那里，`src` 是占位）
- 界面渲染成 `<img loading="lazy">`，指到 `/ai-reading/image?url=…&referer=…`，滚动到可见才请求
- 宿主命中缓存直接出盘，未命中才带 UA 与文章 Referer 回源，落盘到 `~/.dsh/ai-reading/media/<sha1>.<ext>`
- 缓存内容寻址，因此可标一年不可变；同一张图第二次打开约 3ms
- 上限：单图 8MB、缓存总量 300MB，超预算按最久未用淘汰
- 安全：只接受 http(s)，解析后拒绝内网/回环/链路本地地址（SSRF），非 `image/*` 拒收
- 加载失败或超限时降级为可点的「打开原图」，不留看不见的洞
- 弹窗底部有「只看文字」开关，关掉后图片位置显示占位且不再请求

## 实现要点

- 订阅列表存在 `~/.dsh/ai-reading/feeds.json`（遵循 `$DSH_HOME`），重启不丢。
- 抓取在宿主进程里完成，不受浏览器跨域限制；每个源 15 秒超时，单源最多取 100 条，合计最多 500 条，订阅最多 30 个。
- 解析 RSS 2.0 与 Atom 的常用字段（`title`、`link`/`href`、`pubDate`/`published`/`updated`、`description`/`summary`/`content`），不依赖第三方 XML 库。条目边界用括号匹配器扫描，`<description>` 里嵌 HTML 或 CDATA 里出现字面量 `</item>` 都不会提前截断。
- 面板数据走同源接口：`GET /ai-reading/feeds`、`POST /ai-reading/feeds`、`DELETE /ai-reading/feeds/<id>`、`GET /ai-reading/items`、`GET /ai-reading/article?url=`、`GET /ai-reading/image?url=&referer=`、`POST /ai-reading/attention`。路由匿名注册，靠同源校验拒绝跨站调用。
- 正文以 Markdown 下发给界面：转换器只产出标题、段落、列表、引用、代码块、分隔线与强调，客户端渲染器只认这些；公众号那种「整段加粗当小标题」会被提升为 `##`。
- 代码分三层：`core/`（解析、存储、抓取，与框架无关）、`host/`（DSH 路由适配）、`client/`（面板）。分层与接口见 `README.md`。

## 限制

- 只支持 http(s) 链接；需要登录或带鉴权头的源抓不到。
- 不做已读/未读状态，也不做后台轮询或推送，打开面板或点刷新时抓取。
- 单个源抓取失败时其它源照常显示，失败原因以警告形式列在订阅标签下方。
- 表格会被压成「单元格 | 单元格」的段落，不是 Markdown 表格。
- `attention.jsonl` 只追加不聚合，目前没有汇总视图。
- 只存摘要与图片缓存，不存正文全文。
