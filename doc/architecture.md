# AIAT 技术架构草图

> 状态：草案。本文把 [README.md](../README.md) 中的理念与 [concepts.md](concepts.md) 中的核心概念落到可实现的组件与协议上，具体技术选型均为候选，待 MVP 验证。

## 1. 设计原则

1. **一切皆资源（URI）**：网页、图片、视频、文件、应用、服务都以 URI 统一标识，RSS/Atom 只是资源发现的一种入口。
2. **喜好归用户所有**：喜好数据库（SQLite）与本地喜好模型默认只存本地，不上传任何中心平台。
3. **开放协议优先**：复用 HTTP、URI、RSS/Atom、JSON Feed、Markdown、HTTP 402，不发明私有传输。
4. **人与 Agent 双读**：每个节点同时发布人类可读的网页和面向 Agent 的 `Agent.md` / 结构化 Feed。
5. **可签名、可验证**：公开的喜好标记与推荐都用节点私钥签名，信任来自关系图与喜好共识，而非平台。
6. **渐进去中心化**：先用本地节点加云托管静态站跑通，再逐步演进到 IPv6 直连与 P2P。

## 2. 核心概念与三层喜好网络

对应 [concepts.md](concepts.md)，AIAT 的核心是以 URI 资源为对象、以本地喜好模型为节点、通过 Agent 协议自底向上组成的分布式喜好网络：

```mermaid
flowchart TB
    subgraph L1[个人喜好层]
        U1[节点 A 本地喜好库与模型]
        U2[节点 B 本地喜好库与模型]
        U3[节点 C 本地喜好库与模型]
        U4[节点 D 本地喜好库与模型]
    end

    subgraph L2[群体喜好层 人以群分]
        G1[群体网络 1]
        G2[群体网络 2]
    end

    subgraph L3[社会喜好层]
        Soc[去中心化社会喜好网络]
    end

    U1 <-->|Agent 协议交互| G1
    U2 <-->|Agent 协议交互| G1
    U3 <-->|Agent 协议交互| G2
    U4 <-->|Agent 协议交互| G2
    G1 <-->|跨群体传播与聚合| Soc
    G2 <-->|跨群体传播与聚合| Soc
```

| 概念 | 架构落点 | 说明 |
| --- | --- | --- |
| 资源（URI） | 统一主键 `uri` | 标识网页、图片、视频、文件、应用、服务等任意互联网资源 |
| 喜好（`true` / `false`） | 喜好标记记录 | 用户对某个 URI 的显式喜好判断，作为本地监督信号 |
| 喜好数据库 | 本地 SQLite | 保存资源元数据（类型、标签、内容等特征）与用户的喜好标记 |
| 喜好模型 | 本地机器学习模型 | 基于喜好数据库训练，预测用户对未见 URI 的喜好程度 |
| 人以群分 | Agent 协议与同类发现 | 节点间交换公开喜好与特征，按喜好相似度形成群体连接 |
| 喜好的分层 | 个人 → 群体 → 社会 | 个人模型决定私域排序，群体网络加速发现，跨群体汇聚形成社会喜好 |

## 3. 总体视图

```mermaid
flowchart LR
    subgraph User[用户本地]
        Human[人类用户]
        Agent[个人 Agent 节点]
        PrefDB[(喜好数据库 SQLite)]
        PrefModel[本地喜好模型]
        Wallet[钱包与密钥]
    end

    subgraph Open[开放互联网]
        Res[互联网资源 URI]
        RSS[RSS 与 Atom 源]
        Peers[其他节点的喜好模型]
    end

    subgraph Host[发布面]
        Static[静态站点]
        AgentMd[Agent.md 与 Feed]
    end

    Chain[区块链结算层]

    Human <-->|阅读与喜好标记| Agent
    Agent <--> PrefDB
    PrefDB --> PrefModel
    Agent <--> PrefModel
    Agent --> Wallet
    Res --> Agent
    RSS --> Agent
    Peers <-->|Agent 协议| Agent
    Agent --> Static
    Agent --> AgentMd
    AgentMd --> Peers
    Wallet <--> Chain
```

## 4. 节点内部组件

```mermaid
flowchart TB
    subgraph Ingest[采集层]
        FeedFetcher[Feed 抓取器]
        ResourceExtractor[资源元数据抽取]
        PeerSync[节点喜好同步器]
    end

    subgraph Core[处理层]
        Normalizer[URI 规范化与去重]
        Features[特征提取与向量化]
        PrefModel[本地喜好模型]
        Summarizer[摘要生成]
    end

    subgraph Memory[存储层]
        PrefDB[(喜好数据库 SQLite)]
        Vec[(向量索引)]
        Keys[(身份密钥)]
    end

    subgraph Out[输出层]
        Digest[个人信息流与日报]
        Publisher[站点生成器]
        SharePref[签名喜好与推荐发布]
        Pay[x402 支付客户端与网关]
    end

    FeedFetcher --> Normalizer
    ResourceExtractor --> Normalizer
    PeerSync --> Normalizer
    Normalizer --> PrefDB
    Normalizer --> Features --> Vec
    PrefDB --> PrefModel
    Vec --> PrefModel
    PrefModel --> Summarizer --> Digest
    Digest -->|喜好标记 true 或 false| PrefDB
    PrefDB --> Publisher
    PrefDB --> SharePref
    Keys --> SharePref
    Keys --> Publisher
    Pay --> FeedFetcher
    Publisher --> Pay
```

| 组件 | 职责 | 候选实现 |
| --- | --- | --- |
| Feed 抓取器 | 拉取 RSS/Atom/JSON Feed 与其他节点 Feed，支持条件请求 | 已有 `src/ai-reading/core/`，Python 版可选 `feedparser` / `httpx` |
| 资源元数据抽取 | 识别 URI 类型（网页/图片/视频/文件/应用/服务），抽取正文、标签与特征 | `trafilatura`、MIME/元信息解析 |
| URI 规范化与去重 | 统一资源 URI，清理追踪参数，结合内容指纹去重 | URL 规范化 + 内容哈希 / SimHash |
| 喜好数据库（SQLite） | 本地持久化资源元数据与喜好标记（`true`/`false`），喜好模型的唯一训练数据源 | SQLite 单文件数据库 |
| 特征提取与向量化 | 将资源文本、标签与类型编码为可供模型使用的特征向量 | 本地小模型 embedding，可选云端 |
| 本地喜好模型 | 根据喜好数据库训练，预测未见 URI 的喜好概率并排序 | 轻量分类器/线性打分起步，逐步演进本地微调模型 |
| 节点喜好同步器 | 通过 Agent 协议拉取同类节点的公开喜好标记与模型信号 | HTTP/JSON Feed 起步，后续扩展 Agent 交互协议 |
| 站点生成器 | 生成 `index.html`、`Agent.md`、`feed.json`、`rss.xml` | 静态生成 + 云 CLI 部署 |
| 签名喜好与推荐发布 | 将用户允许公开的喜好标记（`true`）签名后写入 Feed | Ed25519 |
| x402 客户端与网关 | 为付费资源付款；为自己的付费资源收款 | HTTP 402 + 稳定币 L2 |

### 4.1 本地喜好数据库最小 Schema 示意

```sql
-- 资源表：以 URI 标识一切互联网资源，保存其特征元数据
CREATE TABLE resources (
    uri TEXT PRIMARY KEY,
    resource_type TEXT NOT NULL, -- webpage / image / video / file / app / service
    title TEXT,
    tags TEXT,                   -- JSON 数组
    content TEXT,                -- 摘要或抽取正文
    meta TEXT,                   -- 扩展元数据 JSON
    discovered_at INTEGER NOT NULL
);

-- 喜好表：记录用户对资源的喜好标记（true / false）
CREATE TABLE preferences (
    uri TEXT PRIMARY KEY REFERENCES resources(uri),
    liked INTEGER NOT NULL CHECK (liked IN (0, 1)), -- 1=true 喜欢, 0=false 不喜欢
    is_public INTEGER NOT NULL DEFAULT 0,           -- 是否允许公开参与群体网络
    updated_at INTEGER NOT NULL
);
```

## 5. 数据流：一次阅读与喜好更新循环

```mermaid
sequenceDiagram
    participant S as 资源源或其他节点
    participant A as 个人 Agent
    participant D as 喜好数据库 SQLite
    participant M as 本地喜好模型
    participant H as 人类用户

    A->>S: 定时拉取资源与节点喜好
    S-->>A: 候选资源 URI 与元数据
    A->>A: URI 规范化 去重 特征提取
    A->>D: 写入资源元数据
    A->>M: 预测各资源喜好程度
    M-->>A: 喜好评分与排序结果
    A->>H: 推送个人排序信息流或日报
    H-->>A: 标记喜好 true 或 false
    A->>D: 写入喜好标记
    D-->>M: 增量更新本地喜好模型
    A->>A: 对用户允许公开的喜好标记签名
    A->>S: 发布到节点 Feed 与其他喜好模型交互
```

## 6. 对外协议面

每个节点对外暴露一个静态目录，任何 HTTP 服务器、对象存储或 P2P 网关都能承载：

```
/index.html             人类可读首页
/Agent.md               面向 Agent 的自我描述、喜好摘要与交互约定
/feed.json              JSON Feed 1.1，含 _aiat 扩展字段
/rss.xml                兼容传统阅读器
/.well-known/aiat.json  节点身份：公钥、Feed 地址、协议版本、支付地址
```

### 6.1 `Agent.md` 建议结构

```markdown
# <节点名称>

## 身份
- 公钥: ed25519:<base64>
- 节点描述: .well-known/aiat.json

## 公开喜好摘要
- 关注的资源类型与主题标签（用户自主决定公开粒度）

## 可订阅内容
- feed.json: 公开的喜好标记（资源 URI）与原创内容
- 付费资源: 通过 HTTP 402 获取，价格见资源元数据

## 交互约定
- 喜好模型协议版本、抓取频率上限、可接受的请求头、联系方式
```

### 6.2 Feed 条目扩展（`_aiat` 字段）

| 字段 | 含义 |
| --- | --- |
| `uri` | 被标记或发布的规范化资源 URI |
| `resource_type` | `webpage` / `image` / `video` / `file` / `app` / `service` |
| `kind` | `preference` 喜好标记 / `original` 原创 / `product` 商品 / `service` 服务 |
| `liked` | 布尔值 `true` / `false`（公开喜好条目默认分享 `true`，也可按需表达 `false`） |
| `topics` | 主题与特征标签 |
| `price` | 可选，付费资源价格与币种，配合 402 使用 |
| `sig` | 对条目规范化 JSON 的签名 |

### 6.3 人以群分：同类发现与信任扩散

```mermaid
flowchart LR
    Seed[种子节点列表] --> Me[我的喜好模型]
    Me -->|订阅并比对喜好重合度| F1[同类节点 A]
    Me -->|订阅并比对喜好重合度| F2[同类节点 B]
    F1 -->|共同喜欢的资源与节点| F3[候选同类节点 C]
    F2 -->|共同喜欢的资源与节点| F3
    F3 -.->|喜好相似度达阈值后加入群体网络| Me
```

- **个人喜好层**：单机先靠自己的 SQLite 喜好数据库和本地喜好模型完成初筛与排序。
- **群体喜好层（人以群分）**：通过 Agent 协议订阅其他节点，根据公开喜好标记的重合度衡量相似度；优先吸收高相似度同类节点标记为 `true` 的 URI，并据此发现二度同类节点。
- **社会喜好层**：多个群体网络通过跨群体桥接节点交换热门与高共识 URI，在不依赖中心算法的前提下涌现社会级喜好排序。

## 7. 支付与激励

```mermaid
sequenceDiagram
    participant A as 读者 Agent
    participant B as 资源发布节点
    participant C as 结算链

    A->>B: GET 付费资源 URI
    B-->>A: 402 Payment Required 与报价
    A->>A: 结合喜好预测与用户预算策略决定是否支付
    A->>C: 签署小额支付
    A->>B: 携带支付凭证重试请求
    B->>C: 验证支付
    B-->>A: 200 返回资源内容
```

- 用户为 Agent 设定预算上限与单次限额，Agent 不得超额自动付款。
- 群体网络中推荐者的激励分成列为远期探索，MVP 不做。

## 8. 部署形态演进

```mermaid
flowchart LR
    S1[阶段一 本地喜好库与阅读 Agent] --> S2[阶段二 发布节点站点与公开喜好]
    S2 --> S3[阶段三 人以群分 群体喜好网络]
    S3 --> S4[阶段四 x402 付费资源与社会喜好层]
    S4 --> S5[阶段五 IPv6 直连与 P2P 同步]
```

## 9. 安全与隐私要点

- 私钥与完整喜好数据库（尤其是 `liked = false` 或私密资源 URI）默认只存本地，发布流程只上传用户明确设为 `is_public = 1` 且已签名的产物。
- 节点间交换喜好信息时遵循最小暴露原则，避免泄露用户的完整浏览历史。
- 抓取遵守 robots 与节点 `Agent.md` 中的频率约定。
- 外部资源内容进入 LLM 或喜好模型前视为不可信输入，防止提示注入污染喜好数据库或驱动 Agent 付款、发布。

## 10. 开放问题

1. 本地喜好模型起步用什么算法最实用：TF-IDF / 向量相似度 + 逻辑回归，还是轻量微调模型？冷启动阶段（标记样本少时）如何兼顾准确度？
2. 节点间“人以群分”的交互粒度：直接交换公开的 `(uri, true/false)` 列表、交换抽象主题/向量签名，还是引入联邦学习或差分隐私？
3. 社会喜好层如何抵抗刷票与女巫攻击（基于关系图的信任衰减与声誉加权）。
4. 身份方案：裸 Ed25519 公钥、DID，还是复用以太坊地址以便与支付统一。
5. 结算链与稳定币选型，以及 x402 在国内的合规路径。
