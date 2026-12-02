# aiat / src / ai-reading

AI 阅读组件：订阅 RSS/Atom 源，抓取、解析、落盘，并在 DSH Web 面板里按条目阅读。

这个目录从早期的单体 DSH 插件抽出来，拆成三层：与框架无关的 `core/`、只做 DSH 适配的 `host/`、只做界面的 `client/`。拆分的理由很实际：让「抓取 + 解析 + 存储」这三件事能在没有 DSH 的情况下被测试，也能在将来被 Python 版复用同一套行为。

## 目录

```
src/ai-reading/
├── core/                  与框架无关，可单独测试、可移植
│   ├── parse.js           RSS 2.0 / Atom 解析（零依赖，纯函数）
│   ├── store.js           订阅列表的读写（路径由调用方传入）
│   ├── feed.js            抓取、合并、增删订阅（fetch 可注入）
│   ├── article.js         正文抽取：HTML → 段落 + Markdown 子集
│   └── media.js           图片代理缓存：SSRF 校验、体积上限、LRU 淘汰
├── host/index.js          DSH 宿主：注册 /ai-reading 路由、同源校验、响应封装
├── client/client.js       Web 面板：侧栏入口 + 主区域列表（客户端打包，单文件）
├── locale/{zh,en}.json    导航与面板的元信息
├── docs/DETAIL.md         面向使用者的说明（DSH 插件详情页会读它）
├── icon.svg               侧栏图标
├── cordis.patch.yml       DSH 插件的挂载补丁
└── test/                  node:test，零依赖：48 个用例
```

## 三层的边界

| 层 | 可以依赖 | 不允许依赖 |
| --- | --- | --- |
| `core/` | `node:fs`、`node:crypto`、`node:path`、全局 `fetch` | DSH 的任何 API、HTTP 请求对象、React |
| `host/` | `core/`、`ctx.webServer` | React、浏览器全局 |
| `client/` | 共享运行时（React）、`fetch` | `node:*`、`core/`（客户端是独立 bundle，不能直接 import） |

`client/` 里的 `API = '/ai-reading'` 和 `host/index.js` 里的 `ROUTE_PREFIX` 是同一个值，两半各自打包，没法共享常量。改路径要同时改两处，两边都写了注释。

## 对外接口

宿主注册一个前缀路由，四个端点：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/ai-reading/feeds` | 读订阅列表 |
| POST | `/ai-reading/feeds` | 加一个源，`{"url": "..."}`；加之前先抓一次验证是不是真源 |
| DELETE | `/ai-reading/feeds/<id>` | 取消订阅 |
| GET | `/ai-reading/items` | 抓全部源并合并，返回 `{feeds, items, errors, fetchedAt}` |

路由是匿名注册的（面板无法携带 bearer token），改用同源校验：浏览器发来的请求带 `Origin`/`Sec-Fetch-Site`，跨站的直接 403 `ERR_ORIGIN`。

`core/feed.js` 的错误都带 `status` 和 `code`，面板据此翻成人话：

| code | status | 触发条件 |
| --- | --- | --- |
| `ERR_URL` | 400 | 不是绝对的 http(s) 地址 |
| `ERR_LIMIT` | 409 | 订阅数到 30 上限 |
| `ERR_FETCH` | 502 | 上游 HTTP 失败、超时或网络错误 |
| `ERR_NOT_FEED` | 422 | 抓回来的是 HTML，或解析后没有条目 |

## 数据

订阅列表默认在 `~/.dsh/ai-reading/feeds.json`（跟随 `$DSH_HOME`），schema 版本写在文件里：

```json
{ "version": 1, "feeds": [{ "id": "a1b2c3d4e5f6", "url": "https://example.com/feed.xml", "addedAt": 1767225600000, "title": "示例订阅" }] }
```

`id` 是 URL 的 sha1 前 12 位，同一个 URL 永远同一个 id。文件损坏或某行缺字段时，坏行被丢掉、好行照常用。

## 测试

```bash
cd src/ai-reading && node --test test/*.test.js
```

24 个用例，覆盖：CDATA 里出现字面量 `</item>` 不提前截断、命名实体与数字实体、Atom 的 `rel=alternate` 链接、条目按时间倒序、摘要截断、单源与总量上限、损坏存储的容错、`addFeed` 的去重与四类错误码、多源合并时单源失败不影响其它源。

`fetch` 是参数，所以测试不打网络。想验证真实源，直接用 `core/`：

```bash
node -e "import('./core/store.js').then(async s => { const f = await import('./core/feed.js'); const out = await f.collectItems(s.readFeeds()); console.log(out.items.length, out.errors) })"
```

## 接回 DSH

要让 DSH 加载这份源码，在 `~/.dsh/profiles/web/package.json` 里用 `link:` 指向本目录再重装一次：

```bash
cd ~/.dsh/profiles/web
# 在 package.json 的 dependencies 里配置：
# "dsh-ai-reading": "link:/path/to/aiat/src/ai-reading"
pnpm install
```

包的 `name` 仍是 `dsh-ai-reading`，`dsh.bundle.patch` 和 `dsh.client` 字段照旧，所以换目录不会影响 profile 的 bundles 列表。

## 与 AIAT 主线的关系

[核心概念](../../doc/concepts.md)以人的有限生命与注意力时间作为价值标尺（Attention Timing Token，ATT），把一切内容抽象为 URI 资源，以不可伪造的真实时间投入为核心喜好信号，经本地 SQLite 喜好数据库驱动本地喜好模型，再通过节点交互形成个人 → 群体 → 社会的喜好网络。

`doc/mvp.md` 的 M1 是「个人喜好单机 Agent」。这个目录是 M1 的第一块，也是目前唯一一块**已经在日常使用**的代码，负责把 RSS/Atom 资源抓下来并呈现给用户阅读。

它还没有的部分，正是 `concepts.md` 与 M1 剩下的核心闭环：将条目按 URI 落入本地 SQLite 喜好数据库（保存类型、标签、正文等元数据）、在阅读端统计有效注意力时间并本地折算 ATT（辅以可选收藏/跳过标记）、训练本地喜好模型进行预测排序，以及去重和每日摘要。这些在 `core/` 里加模块就行，宿主和界面只需很薄的适配。

`core/` 三件套没有一行 DSH 代码，所以 `doc/mvp.md` 里定的 Python 技术栈将来要接手时，`parse.js` 可以直接当行为基准（fixture 就是 `test/` 里那些用例）。

## 已知限制

- 只支持 http(s)，需要鉴权头的源抓不到。
- 不做已读/未读，不做后台轮询，打开面板或点刷新时才抓。
- 只存摘要（220 字），不存正文，也不落本地全文检索。
- 单进程内存里没有缓存，`GET /items` 每次都重新抓全部源（30 个源时延明显，后续该加 TTL 缓存）。
