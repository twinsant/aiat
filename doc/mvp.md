# AIAT MVP 拆解

> 配合 [architecture.md](architecture.md) 阅读。目标是用最小代价验证一个核心假设：
> **个人 Agent 能替用户筛选信息，并通过开放 Feed 在节点之间传递注意力，而不依赖平台算法。**

## 里程碑总览

```mermaid
flowchart LR
    M0[M0 协议草案] --> M1[M1 单机阅读 Agent]
    M1 --> M2[M2 发布节点站点]
    M2 --> M3[M3 节点互联与签名推荐]
    M3 --> M4[M4 x402 付费内容]
    M4 --> M5[M5 IPv6 与 P2P]
```

MVP 范围为 **M0 到 M3**；M4、M5 是验证后的扩展。

## M0 协议草案

**目标**：定下节点对外的最小协议面，后续里程碑都以此为准。

- 交付物
  - `spec/agent-md.md`：`Agent.md` 结构说明与示例
  - `spec/feed-extension.md`：JSON Feed `_aiat` 扩展字段
  - `spec/well-known.md`：`/.well-known/aiat.json` 格式
  - 一份示例节点目录 `examples/node/`
- 验收
  - 示例 `feed.json` 能通过 JSON Feed 1.1 校验
  - 普通 RSS 阅读器能订阅示例 `rss.xml`

## M1 单机阅读 Agent

**目标**：一个人每天用它读信息，体验好于直接刷信息流。

- 功能
  - 订阅管理：添加、删除 RSS/Atom/JSON Feed 源，支持 OPML 导入
  - 定时抓取、正文抽取、去重，入库 SQLite
  - 向量化 + 简单打分排序
  - 每日摘要：按主题分组，附原文链接
  - 反馈：收藏、跳过，写入注意力信号表并影响下次排序
- 交互形态：CLI + 本地网页（二选一起步，推荐 CLI 先行）
- 验收
  - 订阅 50 个源，连续运行 7 天无人工干预
  - 每日摘要条目数可控（如不超过 30 条）
  - 用户主观评估：摘要中有价值条目比例明显高于按时间排序
- 非目标：多用户、账号体系、移动端

## M2 发布节点站点

**目标**：每个用户拥有一个人和 Agent 都能读的公开节点。

- 功能
  - 生成密钥对，写入 `/.well-known/aiat.json`
  - 用户勾选条目作为推荐或撰写原创短文
  - 生成 `index.html`、`Agent.md`、`feed.json`、`rss.xml`，条目带签名
  - 一条命令通过云服务商 CLI 部署（如 Cloudflare Pages、GitHub Pages 二选一）
- 验收
  - 从零到公网可访问不超过 10 分钟
  - 第三方可用公钥验证任意条目签名
  - 搜索引擎爬虫和传统 RSS 阅读器都能正常读取

## M3 节点互联与签名推荐

**目标**：验证注意力能在节点之间流动。

- 功能
  - 订阅其他 AIAT 节点：读取 `aiat.json`，校验签名后入库
  - 来自关注节点的推荐在排序中加权，并标注推荐来源
  - 二度发现：被多个关注节点推荐的陌生节点，提示用户是否关注
  - 种子节点列表：内置少量早期用户节点，解决冷启动
- 验收
  - 至少 5 个真实用户节点互相订阅运行 2 周
  - 每个用户的日报中有来自其他节点推荐的条目，且可追溯推荐链
  - 签名校验失败的条目被拒收并记录

## M4 x402 付费内容（扩展）

- 作者节点可为条目标价，返回 HTTP 402
- 读者 Agent 有预算上限与单次限额，超限时必须征求用户确认
- 测试网跑通完整付款到取回内容流程
- 验收：测试网上完成 100 次小额支付，无超预算付款

## M5 IPv6 与 P2P（扩展）

- 节点可在家庭网络通过 IPv6 直接对外提供 Feed
- 引入 libp2p 或同类方案做节点发现与 Feed 同步，静态托管变为可选
- 验收：关闭云托管后，节点之间仍能同步推荐

## 建议技术栈（MVP）

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 语言 | Python | 与现有 agents3、wechat-article-fetch 生态一致 |
| 存储 | SQLite + sqlite-vec | 单文件、本地优先 |
| 抓取 | httpx、feedparser、trafilatura | 成熟稳定 |
| LLM | 可配置，本地模型或云 API | 摘要与打分，用户自选隐私级别 |
| 签名 | Ed25519（PyNaCl） | 简单、快速 |
| 发布 | Jinja2 静态生成 + 云 CLI | 零服务器运维 |

## 任务分解（M0 到 M3）

```mermaid
gantt
    title AIAT MVP 任务分解
    dateFormat  YYYY-MM-DD
    section M0 协议
    Agent.md 与 Feed 扩展草案     :m0a, 2026-12-01, 5d
    示例节点目录                   :m0b, after m0a, 2d
    section M1 阅读 Agent
    订阅管理与抓取                 :m1a, after m0b, 5d
    正文抽取与去重                 :m1b, after m1a, 4d
    向量化与排序                   :m1c, after m1b, 5d
    日报与反馈                     :m1d, after m1c, 4d
    七天试运行                     :m1e, after m1d, 7d
    section M2 发布
    密钥与签名                     :m2a, after m1d, 3d
    静态站生成                     :m2b, after m2a, 4d
    一键部署                       :m2c, after m2b, 3d
    section M3 互联
    节点订阅与验签                 :m3a, after m2c, 4d
    推荐加权与溯源                 :m3b, after m3a, 4d
    二度发现与种子列表             :m3c, after m3b, 3d
    五节点两周试运行               :m3d, after m3c, 14d
```

> 排期仅用于表达依赖关系，不代表工期承诺。

## 关键风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 冷启动：节点太少，注意力网络不成立 | M3 验收失败 | 种子节点 + 完全兼容 RSS，单机即有价值 |
| LLM 成本与隐私冲突 | 用户不愿长期运行 | 本地模型优先，云端可选且按量计费可见 |
| 提示注入驱动 Agent 误发布或误付款 | 安全事故 | 发布与付款必须经用户确认或规则白名单 |
| x402 与加密支付合规 | M4 无法在部分地区落地 | M4 放在 MVP 之外，先在测试网验证 |
