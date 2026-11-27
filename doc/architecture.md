# AIAT 技术架构草图

> 状态：草案。本文把 [README.md](../README.md) 中的理念与 [concepts.md](concepts.md) 中的核心概念（Attention Token、资源 URI、个人货币系统、喜好模型与三层喜好网络）落到可实现的组件与协议上，具体技术选型均为候选，待 MVP 验证。

## 1. 设计原则

1. **注意力时间即价值（ATT）**：货币本质是对人类生命时间的计数；每个用户都可以拥有以自身注意力时间为锚的个人货币系统（Attention Token, ATT），对资源投入喜好与注意力就是以 ATT 标价和投票。
2. **一切皆资源（URI）**：网页、图片、视频、文件、应用、服务都以 URI 统一标识，RSS/Atom 只是资源发现的一种入口。
3. **喜好归用户所有**：喜好数据库（SQLite）、个人 ATT 账本与本地喜好模型默认只存本地，不上传任何中心平台。
4. **开放协议优先**：复用 HTTP、URI、RSS/Atom、JSON Feed、Markdown、HTTP 402，不发明私有传输。
5. **人与 Agent 双读**：每个节点同时发布人类可读的网页和面向 Agent 的 `Agent.md` / 结构化 Feed。
6. **可签名、可验证**：公开的喜好标记、ATT 分配与推荐都用节点私钥签名，信任来自关系图与群体共识，而非平台。
7. **渐进去中心化**：先用本地节点加云托管静态站跑通，再逐步演进到链上/x402 结算、IPv6 直连与 P2P。

## 2. 核心概念与三层喜好网络

对应 [concepts.md](concepts.md)，AIAT（系统）以 **ATT（Attention Token）** 作为注意力价值的计量与货币化载体，以 URI 资源为对象、以本地喜好模型为节点，通过 Agent 协议自底向上组成三层分布式喜好网络：

```mermaid
flowchart TB
    subgraph L1[个人喜好层 个人 ATT 货币系统]
        U1[节点 A 喜好库 个人 ATT 与模型]
        U2[节点 B 喜好库 个人 ATT 与模型]
        U3[节点 C 喜好库 个人 ATT 与模型]
        U4[节点 D 喜好库 个人 ATT 与模型]
    end

    subgraph L2[群体喜好层 人以群分与价值互认]
        G1[群体网络 1]
        G2[群体网络 2]
    end

    subgraph L3[社会喜好层 注意力价值网络]
        Soc[去中心化社会喜好与结算网络]
    end

    U1 <-->|Agent 协议交互| G1
    U2 <-->|Agent 协议交互| G1
    U3 <-->|Agent 协议交互| G2
    U4 <-->|Agent 协议交互| G2
    G1 <-->|跨群体传播与价值聚合| Soc
    G2 <-->|跨群体传播与价值聚合| Soc
```

| 概念 | 架构落点 | 说明 |
| --- | --- | --- |
| Token（ATT） | 个人 ATT 账本与计量单位 | 以人的注意力时间为本质计量的货币表达；每个人都可以拥有自己的个人货币系统 |
| 资源（URI） | 统一主键 `uri` | 标识网页、图片、视频、文件、应用、服务等任意互联网资源，均可用注意力时间标价 |
| 喜好（`true` / `false`） | 喜好标记与 ATT 分配 | 定性表示是否喜欢某个 URI，货币化表达即向该资源分配或拒绝分配个人 ATT |
| 喜好数据库 | 本地 SQLite | 保存资源元数据（类型、标签、内容等特征）、喜好标记及个人 ATT / 注意力时间记录 |
| 喜好模型 | 本地机器学习模型 | 基于喜好数据库训练，预测用户对未见 URI 的喜好程度与值得投入的注意力价值 |
| 人以群分 | Agent 协议与同类发现 | 节点间交换公开喜好与特征，按喜好相似度形成群体连接与群体内 Token 互认 |
| 喜好的分层 | 个人 → 群体 → 社会 | 个人模型主导私域分配，群体网络实现人以群分，跨群体汇聚形成社会喜好与流通市场 |

## 3. 总体视图

```mermaid
flowchart LR
    subgraph User[用户本地]
        Human[人类用户]
        Agent[个人 Agent 节点]
        PrefDB[(喜好数据库 SQLite)]
        PrefModel[本地喜好模型]
        Ledger[个人 ATT 账本与密钥]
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

    Chain[区块链与跨节点结算层]

    Human <-->|阅读 喜好标记与 ATT 分配| Agent
    Agent <--> PrefDB
    PrefDB --> PrefModel
    Agent <--> PrefModel
    Agent <--> Ledger
    Res --> Agent
    RSS --> Agent
    Peers <-->|Agent 协议| Agent
    Agent --> Static
    Agent --> AgentMd
    AgentMd --> Peers
    Ledger <--> Chain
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
        Ledger[(个人 ATT 账本与密钥)]
    end

    subgraph Out[输出层]
        Digest[个人信息流与日报]
        Publisher[站点生成器]
        SharePref[签名喜好与 ATT 发布]
        Pay[ATT 与 x402 结算网关]
    end

    FeedFetcher --> Normalizer
    ResourceExtractor --> Normalizer
    PeerSync --> Normalizer
    Normalizer --> PrefDB
    Normalizer --> Features --> Vec
    PrefDB --> PrefModel
    Vec --> PrefModel
    PrefModel --> Summarizer --> Digest
    Digest -->|喜好标记与注意力时间| PrefDB
    PrefDB --> Ledger
    PrefDB --> Publisher
    PrefDB --> SharePref
    Ledger --> SharePref
    Ledger --> Publisher
    Ledger --> Pay
    Pay --> FeedFetcher
    Publisher --> Pay
```

| 组件 | 职责 | 候选实现 |
| --- | --- | --- |
| Feed 抓取器 | 拉取 RSS/Atom/JSON Feed 与其他节点 Feed，支持条件请求 | 已有 `src/ai-reading/core/`，Python 版可选 `feedparser` / `httpx` |
| 资源元数据抽取 | 识别 URI 类型（网页/图片/视频/文件/应用/服务），抽取正文、标签与特征 | `trafilatura`、MIME/元信息解析 |
| URI 规范化与去重 | 统一资源 URI，清理追踪参数，结合内容指纹去重 | URL 规范化 + 内容哈希 / SimHash |
| 喜好数据库（SQLite） | 本地持久化资源元数据、喜好标记（`true`/`false`）与注意力时间/ATT 计量 | SQLite 单文件数据库 |
| 特征提取与向量化 | 将资源文本、标签与类型编码为可供模型使用的特征向量 | 本地小模型 embedding，可选云端 |
| 本地喜好模型 | 根据喜好数据库训练，预测未见 URI 的喜好概率与建议注意力投入 | 轻量分类器/线性打分起步，逐步演进本地微调模型 |
| 个人 ATT 账本与密钥 | 管理节点身份私钥与个人 ATT 发行/支出记录，以个人时间预算为锚 | SQLite 账本表 + Ed25519 / 钱包密钥 |
| 节点喜好同步器 | 通过 Agent 协议拉取同类节点的公开喜好标记与模型信号 | HTTP/JSON Feed 起步，后续扩展 Agent 交互协议 |
| 站点生成器 | 生成 `index.html`、`Agent.md`、`feed.json`、`rss.xml` | 静态生成 + 云 CLI 部署 |
| 签名喜好与 ATT 发布 | 将用户允许公开的喜好标记及可选 ATT 分配签名后写入 Feed | Ed25519 |
| ATT 与 x402 结算网关 | 为付费资源支付 ATT/稳定币；为自己的资源按注意力时间标价并收款 | HTTP 402 + 个人账本 / L2 结算层 |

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

-- 喜好表：记录用户对资源的喜好标记（true / false）与注意力时间 / 个人 ATT 计量
CREATE TABLE preferences (
    uri TEXT PRIMARY KEY REFERENCES resources(uri),
    liked INTEGER NOT NULL CHECK (liked IN (0, 1)), -- 1=true 喜欢, 0=false 不喜欢
    attention_sec INTEGER NOT NULL DEFAULT 0,       -- 实际投入的注意力时长（秒）
    att_amount REAL NOT NULL DEFAULT 0,             -- 货币化表达：分配给该资源的个人 ATT 数量
    is_public INTEGER NOT NULL DEFAULT 0,           -- 是否允许公开参与群体网络
    updated_at INTEGER NOT NULL
);
```

> 个人 ATT 货币系统的发行与流转（如按个人生命时间周期铸造上限、向其他节点转账或跨货币兑换）后续可在同一 SQLite 中扩展独立的 `att_ledger` 账本表，并与链上结算层对齐。

## 5. 数据流：一次阅读、标记与 ATT 记账循环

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
    H-->>A: 标记喜好 true 或 false 并消耗注意力时间
    A->>D: 写入喜好标记与个人 ATT 分配
    D-->>M: 增量更新本地喜好模型
    A->>A: 对用户允许公开的喜好与 ATT 记录签名
    A->>S: 发布到节点 Feed 与其他喜好模型交互
```

## 6. 对外协议面

每个节点对外暴露一个静态目录，任何 HTTP 服务器、对象存储或 P2P 网关都能承载：

```
/index.html             人类可读首页
/Agent.md               面向 Agent 的自我描述、个人 ATT 声明与交互约定
/feed.json              JSON Feed 1.1，含 _aiat 扩展字段
/rss.xml                兼容传统阅读器
/.well-known/aiat.json  节点身份：公钥、个人 ATT 标识、Feed 地址、协议版本、支付地址
```

### 6.1 `Agent.md` 建议结构

```markdown
# <节点名称>

## 身份与个人货币
- 公钥: ed25519:<base64>
- 个人 Token: <个人 ATT 标识与发行说明>
- 节点描述: .well-known/aiat.json

## 公开喜好摘要
- 关注的资源类型与主题标签（用户自主决定公开粒度）

## 可订阅内容
- feed.json: 公开的喜好标记（资源 URI 及可选 ATT 权重）与原创内容
- 付费资源: 通过 HTTP 402 获取，可用注意力时间 / ATT 或稳定币标价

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
| `att` | 可选，节点向该资源分配的个人 ATT 数量或注意力时间计量 |
| `topics` | 主题与特征标签 |
| `price` | 可选，付费资源价格与币种（个人 ATT / 通用 ATT / 稳定币），配合 402 使用 |
| `sig` | 对条目规范化 JSON 的签名 |

### 6.3 人以群分：同类发现与三层网络演进

```mermaid
flowchart LR
    Seed[种子节点列表] --> Me[我的喜好模型]
    Me -->|订阅并比对喜好重合度| F1[同类节点 A]
    Me -->|订阅并比对喜好重合度| F2[同类节点 B]
    F1 -->|共同喜欢的资源与节点| F3[候选同类节点 C]
    F2 -->|共同喜欢的资源与节点| F3
    F3 -.->|喜好相似度达阈值后加入群体网络| Me
```

- **个人喜好层**：单机以 SQLite 喜好数据库记录 URI、喜好标记与个人 ATT 分配，训练本地喜好模型完成私域筛选。
- **群体喜好层（人以群分）**：通过 Agent 协议订阅其他节点，根据公开喜好标记与 ATT 权重的重合度衡量相似度；优先吸收高相似度同类节点认可的 URI，并逐步形成群体内的 Token 互认。
- **社会喜好层**：多个群体网络通过跨群体桥接节点交换高共识 URI 与价值信号，在不依赖中心平台的前提下涌现社会级喜好排序与注意力价值发现。

## 7. ATT 货币化与 x402 支付

每个人都可以发行自己的个人 ATT（以自身有限的生命与注意力时间为天然防通胀锚）。早期 ATT 仅作为本地与群体内的记账和权重计量；进入交易阶段后，结合 HTTP 402（x402）与结算层完成跨节点清算：

```mermaid
sequenceDiagram
    participant A as 读者 Agent
    participant B as 资源发布节点
    participant C as ATT 与结算层

    A->>B: GET 付费资源 URI
    B-->>A: 402 Payment Required 与注意力时间或 ATT 报价
    A->>A: 结合喜好模型预测与用户预算策略决定是否支付
    A->>C: 签署个人 ATT 或等价结算支付
    A->>B: 携带支付凭证重试请求
    B->>C: 验证凭证与清算规则
    B-->>A: 200 返回资源内容
```

- 用户为 Agent 设定注意力/资金预算上限与单次限额，Agent 不得超额自动付款。
- 跨人个人货币之间的兑换（群体信用互认、流动性池或稳定币锚定）与推荐者分成列为 M4 及之后的重点探索，MVP 先在本地记账与测试网验证。

## 8. 部署形态演进

```mermaid
flowchart LR
    S1[阶段一 本地喜好库与个人 ATT 记账] --> S2[阶段二 发布节点站点与公开喜好]
    S2 --> S3[阶段三 人以群分 群体喜好网络]
    S3 --> S4[阶段四 ATT 货币化与 x402 结算]
    S4 --> S5[阶段五 IPv6 P2P 与社会喜好层]
```

## 9. 安全与隐私要点

- 私钥、个人 ATT 账本与完整喜好数据库（尤其是 `liked = false`、真实停留时长或私密资源 URI）默认只存本地，发布流程只上传用户明确设为 `is_public = 1` 且已签名的产物。
- 节点间交换喜好与 ATT 信号时遵循最小暴露原则，避免泄露用户的完整作息与浏览历史。
- 抓取遵守 robots 与节点 `Agent.md` 中的频率约定。
- 外部资源内容进入 LLM 或喜好模型前视为不可信输入，防止提示注入污染喜好数据库或驱动 Agent 付款、发币、发布。

## 10. 开放问题

1. **个人货币的发行与跨人结算**：个人 ATT 如何以人的生命/注意力时间为锚设定发行上限？不同用户的个人 Token 之间如何定价与兑换（群体信用互认、双边信用线，还是通过公共结算层/稳定币桥接）？
2. **二值喜好与定量 ATT 的融合**：`true`/`false` 标记与连续的注意力时长 / `att_amount` 在本地喜好模型训练中如何组合权重？
3. **本地喜好模型冷启动**：标记样本较少时，起步采用 TF-IDF / 向量相似度 + 逻辑回归，还是轻量微调模型？
4. **“人以群分”的交互粒度**：节点间直接交换公开的 `(uri, liked, att)` 列表、交换抽象主题/向量签名，还是引入联邦学习或差分隐私？
5. **抗刷票与抗女巫攻击**：个人货币系统下，如何防止恶意节点伪造大量身份刷高社会喜好层的权重（基于真实群体关系图的信任衰减与声誉加权）？
6. **身份与合规**：裸 Ed25519 公钥、DID 还是以太坊地址；结算链、稳定币与 x402 在不同地区的合规路径。
