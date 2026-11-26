# AIAT 技术架构草图

> 状态：草案。本文把 README 中的理念落到可实现的组件与协议上，具体技术选型均为候选，待 MVP 验证。

## 1. 设计原则

1. **注意力归用户所有**：偏好数据、阅读记录、模型权重默认只存本地，不上传任何中心服务。
2. **开放协议优先**：复用 HTTP、RSS/Atom、JSON Feed、Markdown、HTTP 402，不发明私有传输。
3. **人与 Agent 双读**：每个节点同时发布人类可读的网页和面向 Agent 的 `Agent.md` / 结构化 Feed。
4. **可签名、可验证**：内容与推荐都用节点私钥签名，信任来自关系图，而非平台。
5. **渐进去中心化**：先用云托管静态站跑通，再逐步迁移到 IPv6 直连与 P2P。

## 2. 总体视图

```mermaid
flowchart LR
    subgraph User[用户本地]
        Human[人类用户]
        Agent[个人 Agent 节点]
        Store[(本地数据库与文件)]
        Pref[个人偏好模型]
        Wallet[钱包与密钥]
    end

    subgraph Open[开放互联网]
        RSS[RSS 与 Atom 源]
        Sites[普通网站]
        Peers[其他 AIAT 节点]
    end

    subgraph Host[发布面]
        Static[静态站点]
        AgentMd[Agent.md 与 Feed]
    end

    Chain[区块链结算层]

    Human <--> Agent
    Agent <--> Store
    Agent <--> Pref
    Agent --> Wallet
    RSS --> Agent
    Sites --> Agent
    Peers <--> Agent
    Agent --> Static
    Agent --> AgentMd
    AgentMd --> Peers
    Wallet <--> Chain
```

## 3. 节点内部组件

```mermaid
flowchart TB
    subgraph Ingest[采集层]
        FeedFetcher[Feed 抓取器]
        PageFetcher[网页正文抽取]
        PeerSync[节点同步器]
    end

    subgraph Core[处理层]
        Normalizer[规范化与去重]
        Embed[向量化]
        Ranker[排序与过滤]
        Summarizer[摘要生成]
    end

    subgraph Memory[存储层]
        DB[(条目库 SQLite)]
        Vec[(向量索引)]
        Signals[(注意力信号日志)]
        Keys[(身份密钥)]
    end

    subgraph Out[输出层]
        Digest[个人信息流与日报]
        Publisher[站点生成器]
        Recommender[签名推荐发布]
        Pay[x402 支付客户端与网关]
    end

    FeedFetcher --> Normalizer
    PageFetcher --> Normalizer
    PeerSync --> Normalizer
    Normalizer --> DB
    Normalizer --> Embed --> Vec
    Vec --> Ranker
    Signals --> Ranker
    Ranker --> Summarizer --> Digest
    Digest -->|阅读 点赞 跳过| Signals
    DB --> Publisher
    Signals --> Recommender
    Keys --> Recommender
    Keys --> Publisher
    Pay --> FeedFetcher
    Publisher --> Pay
```

| 组件 | 职责 | 候选实现 |
| --- | --- | --- |
| Feed 抓取器 | 拉取 RSS/Atom/JSON Feed 与节点 Feed，支持条件请求 | Python `feedparser` / `httpx` |
| 网页正文抽取 | 把链接转为干净 Markdown | `trafilatura`、已有的 wechat-article-fetch |
| 规范化与去重 | 统一条目结构，URL 规范化，内容指纹去重 | SimHash / 内容哈希 |
| 向量化 | 条目与偏好向量 | 本地小模型 embedding，可选云端 |
| 排序与过滤 | 结合向量相似度、显式规则、信任关系打分 | 线性打分起步，后续本地微调 |
| 注意力信号日志 | 记录阅读、停留、收藏、跳过，偏好模型唯一训练来源 | 追加写 SQLite 表 |
| 站点生成器 | 生成 `index.html`、`Agent.md`、`feed.json`、`rss.xml` | 静态生成 + 云 CLI 部署 |
| 签名推荐发布 | 把用户愿意公开的推荐签名后放入 Feed | Ed25519 |
| x402 客户端与网关 | 为付费内容付款；为自己的付费内容收款 | HTTP 402 + 稳定币 L2 |

## 4. 数据流：一次阅读循环

```mermaid
sequenceDiagram
    participant S as 内容源或其他节点
    participant A as 个人 Agent
    participant P as 偏好模型
    participant H as 人类用户

    A->>S: 定时拉取 Feed
    S-->>A: 新条目
    A->>A: 规范化 去重 向量化
    A->>P: 请求打分
    P-->>A: 排序结果
    A->>H: 推送日报或信息流
    H-->>A: 阅读 收藏 跳过
    A->>P: 写入注意力信号并更新偏好
    A->>A: 选择公开的推荐并签名
    A->>S: 发布到自己的 Feed 供他人订阅
```

## 5. 对外协议面

每个节点对外暴露一个静态目录，任何 HTTP 服务器、对象存储或 P2P 网关都能承载：

```
/index.html          人类可读首页
/Agent.md            面向 Agent 的自我描述与使用说明
/feed.json           JSON Feed 1.1，含 aiat 扩展字段
/rss.xml             兼容传统阅读器
/.well-known/aiat.json  节点身份：公钥、Feed 地址、支付地址、协议版本
```

### 5.1 `Agent.md` 建议结构

```markdown
# <节点名称>

## 身份
- 公钥: ed25519:<base64>
- 节点描述: .well-known/aiat.json

## 我关注的主题
- 主题与权重列表（用户可选择公开粒度）

## 可订阅内容
- feed.json: 原创与推荐条目
- 付费条目: 通过 HTTP 402 获取，价格见条目元数据

## 交互约定
- 抓取频率上限、可接受的请求头、联系方式
```

### 5.2 Feed 条目扩展（`_aiat` 字段）

| 字段 | 含义 |
| --- | --- |
| `kind` | `original` 原创 / `recommend` 推荐 / `product` 商品 / `service` 服务 |
| `source_url` | 推荐条目指向的原始地址 |
| `topics` | 主题标签 |
| `price` | 可选，付费条目价格与币种，配合 402 使用 |
| `sig` | 对条目规范化 JSON 的签名 |

### 5.3 信任与发现

```mermaid
flowchart LR
    Seed[种子节点列表] --> Me[我的节点]
    Me -->|订阅| F1[关注节点 A]
    Me -->|订阅| F2[关注节点 B]
    F1 -->|推荐中引用| F3[二度节点 C]
    F2 -->|推荐中引用| F3
    F3 -.->|达到信任阈值后提示用户关注| Me
```

- 起步：手工关注 + 种子列表，与 RSS 订阅体验一致。
- 进阶：从已关注节点的推荐中发现二度节点，按信任路径加权。
- 远期：IPv6 直连与 libp2p DHT，实现无中心托管的发现与同步。

## 6. 支付与激励

```mermaid
sequenceDiagram
    participant A as 读者 Agent
    participant B as 作者节点
    participant C as 结算链

    A->>B: GET 付费条目
    B-->>A: 402 Payment Required 与报价
    A->>A: 按用户预算策略决定是否支付
    A->>C: 签署小额支付
    A->>B: 携带支付凭证重试请求
    B->>C: 验证支付
    B-->>A: 200 返回内容
```

- 用户为 Agent 设定预算上限与单次限额，Agent 不得超额自动付款。
- 推荐者分成（推荐链上的节点获得一定比例）列为远期探索，MVP 不做。

## 7. 部署形态演进

```mermaid
flowchart LR
    S1[阶段一 本地 Agent 加云静态站] --> S2[阶段二 节点互相订阅与签名推荐]
    S2 --> S3[阶段三 x402 付费内容]
    S3 --> S4[阶段四 IPv6 直连与 P2P 同步]
```

## 8. 安全与隐私要点

- 私钥只存本地，发布流程只上传签名后的公开产物。
- 注意力信号默认不公开，用户显式选择后才转为推荐条目。
- 抓取遵守 robots 与节点 `Agent.md` 中的频率约定。
- 外部内容进入 LLM 前视为不可信输入，防止提示注入驱动 Agent 付款或发布。

## 9. 开放问题

1. 偏好模型是纯本地小模型，还是允许调用云端大模型（隐私与效果的取舍）。
2. 身份方案：裸 Ed25519 公钥、DID，还是复用以太坊地址以便与支付统一。
3. 结算链与稳定币选型，以及 x402 在国内的合规路径。
4. 推荐被刷（女巫攻击）时的信任衰减机制。
