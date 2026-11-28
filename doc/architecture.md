# AIAT 技术架构草图

> 状态：草案。本文把 [README.md](../README.md) 中的理念与 [concepts.md](concepts.md) 中的核心概念（Attention Timing Token、时间价值标尺、资源 URI、以时间投入为核心的喜好模型与三层喜好网络）落到可实现的组件与协议上，具体技术选型均为候选，待 MVP 验证。

## 1. 设计原则

1. **时间即价值标尺（ATT）**：人类用生命标价一切，商品、服务与互联网资源都可以用注意力时间来衡量并货币化为 **Attention Timing Token (ATT)**。因为人的生命有限，时间货币的发行总量天然固定（例如以城市人均寿命作为该城市时间货币的发行总量，并受性别、年龄、职业、教育背景、经济状况等维度影响）。
2. **时间不可伪造**：钱可以被伪造，但人投入到某个资源或某个人身上的真实时间不可伪造。人越喜欢一个资源或一个人，就越愿意在其上花更多时间——真实时间投入是最核心的喜好信号。
3. **一切皆资源（URI）**：网页、图片、视频、文件、应用、服务（乃至人的节点）都以 URI 统一标识，RSS/Atom 只是资源发现的一种入口。
4. **喜好归用户所有**：喜好数据库（SQLite）、本地时间投入记录与本地喜好模型默认只存本地，不上传任何中心平台。
5. **开放协议优先**：复用 HTTP、URI、RSS/Atom、JSON Feed、Markdown、HTTP 402，不发明私有传输。
6. **人与 Agent 双读**：每个节点同时发布人类可读的网页和面向 Agent 的 `Agent.md` / 结构化 Feed。
7. **可签名、可验证**：公开的喜好信号、ATT 计量与推荐都用节点私钥签名，信任来自真实时间投入与关系图，而非平台。
8. **渐进去中心化**：先用本地节点加云托管静态站跑通，再逐步演进到 ATT 结算、IPv6 直连与 P2P。

## 2. 核心概念与三层喜好网络

对应 [concepts.md](concepts.md)，AIAT（系统）以 **ATT（Attention Timing Token）** 作为基于生命时间的价值标尺与货币化载体，以 URI 资源为对象、以不可伪造的时间投入驱动本地喜好模型，再通过 Agent 协议自底向上组成三层分布式喜好网络：

```mermaid
flowchart TB
    subgraph L1[个人喜好层 不可伪造的时间投入]
        U1[节点 A 喜好库 ATT 计量与模型]
        U2[节点 B 喜好库 ATT 计量与模型]
        U3[节点 C 喜好库 ATT 计量与模型]
        U4[节点 D 喜好库 ATT 计量与模型]
    end

    subgraph L2[群体喜好层 人以群分与时间共识]
        G1[群体网络 1]
        G2[群体网络 2]
    end

    subgraph L3[社会喜好层 时间价值网络]
        Soc[去中心化社会喜好与 ATT 结算网络]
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
| Attention Timing Token (ATT) | 时间标尺与固定总量货币体系 | 生命有限决定时间货币固定总量（如以城市人均寿命作为城市发行总量，并结合性别、年龄、职业、教育、经济等维度）；一切资源、商品与服务皆可用时间标尺衡量 |
| 资源（URI） | 统一主键 `uri` | 标识网页、图片、视频、文件、应用、服务及人/节点等任意对象 |
| 喜好（时间投入） | 注意力时长与显式辅助标记 | 越喜欢就越愿意花时间；钱可伪造而时间不可伪造，本地以真实有效时间投入为主信号，辅以收藏/跳过等显式标记 |
| 喜好数据库 | 本地 SQLite | 保存资源元数据（类型、标签、内容等特征）、时间投入记录、显式标记与 ATT 折算 |
| 喜好模型 | 本地机器学习模型 | 基于喜好数据库训练，预测用户对未见 URI 的喜好程度与预期愿意投入的注意力时间 |
| 人以群分 | Agent 协议与同类发现 | 节点间交换公开喜好结构，按时间偏好相似度形成群体连接，投入给某个节点的时间本身构成真实信任权重 |
| 喜好的分层 | 个人 → 群体 → 社会 | 个人模型决定私域排序，群体网络实现人以群分，跨群体汇聚形成社会喜好与时间价值网络 |

## 3. 总体视图

```mermaid
flowchart LR
    subgraph User[用户本地]
        Human[人类用户]
        Agent[个人 Agent 节点]
        PrefDB[(喜好数据库 SQLite)]
        PrefModel[本地喜好模型]
        Ledger[ATT 时间账本与密钥]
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

    Chain[ATT 发行与结算层]

    Human <-->|真实时间投入与喜好标记| Agent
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
        Ledger[(ATT 时间账本与密钥)]
    end

    subgraph Out[输出层]
        Digest[个人信息流与日报]
        Timer[有效注意力计时器]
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
    Digest --> Timer
    Timer -->|不可伪造的有效时间与标记| PrefDB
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
| 资源元数据抽取 | 识别 URI 类型（网页/图片/视频/文件/应用/服务/人），抽取正文、标签与特征 | `trafilatura`、MIME/元信息解析 |
| URI 规范化与去重 | 统一资源 URI，清理追踪参数，结合内容指纹去重 | URL 规范化 + 内容哈希 / SimHash |
| 有效注意力计时器 | 在阅读/观看/互动端统计有效活跃时长，过滤后台挂机与空闲时间 | 前端页面可见性 + 活跃心跳 / 本地客户端采集 |
| 喜好数据库（SQLite） | 本地持久化资源元数据、累计有效时间投入、回访频次、显式辅助标记与 ATT 折算 | SQLite 单文件数据库 |
| 特征提取与向量化 | 将资源文本、标签与类型编码为可供模型使用的特征向量 | 本地小模型 embedding，可选云端 |
| 本地喜好模型 | 根据时间投入与元数据训练，预测未见 URI 的喜好程度与预期注意力投入 | 轻量回归/排序模型起步，逐步演进本地微调模型 |
| ATT 时间账本与密钥 | 管理节点身份私钥与固定总量 ATT 的时间配额、支出记录 | SQLite 账本表 + Ed25519 / 钱包密钥 |
| 节点喜好同步器 | 通过 Agent 协议拉取同类节点的公开喜好信号 | HTTP/JSON Feed 起步，后续扩展 Agent 交互协议 |
| 站点生成器 | 生成 `index.html`、`Agent.md`、`feed.json`、`rss.xml` | 静态生成 + 云 CLI 部署 |
| 签名喜好与 ATT 发布 | 将用户允许公开的喜好记录及可选 ATT 权重（或时长分桶）签名后写入 Feed | Ed25519 |
| ATT 与 x402 结算网关 | 为付费资源支付 ATT/等价结算资产；为自己的资源按时间标尺定价并收款 | HTTP 402 + ATT 结算层 |

### 4.1 本地喜好数据库最小 Schema 示意

```sql
-- 资源表：以 URI 标识一切互联网资源（含内容、服务与人/节点），保存其特征元数据
CREATE TABLE resources (
    uri TEXT PRIMARY KEY,
    resource_type TEXT NOT NULL, -- webpage / image / video / file / app / service / person
    title TEXT,
    tags TEXT,                   -- JSON 数组
    content TEXT,                -- 摘要或抽取正文
    meta TEXT,                   -- 扩展元数据 JSON
    discovered_at INTEGER NOT NULL
);

-- 喜好表：以不可伪造的真实注意力时间投入为核心喜好信号，辅以可选显式标记
CREATE TABLE preferences (
    uri TEXT PRIMARY KEY REFERENCES resources(uri),
    attention_sec INTEGER NOT NULL DEFAULT 0,       -- 累计有效注意力时间（秒）
    sessions_count INTEGER NOT NULL DEFAULT 0,      -- 有效访问/回访次数
    att_amount REAL NOT NULL DEFAULT 0,             -- 按时间标尺折算的 ATT 数量
    explicit_mark INTEGER NOT NULL DEFAULT 0        -- 可选显式标记：1 收藏/喜欢, 0 未标, -1 跳过/屏蔽
        CHECK (explicit_mark IN (-1, 0, 1)),
    is_public INTEGER NOT NULL DEFAULT 0,           -- 是否允许公开参与群体网络
    updated_at INTEGER NOT NULL
);
```

> 后续扩展阶段可在同一 SQLite 中加入 `att_ledger` 表，按固定总量发行规则（如对应城市人均寿命与人口维度参数）记录时间货币的周期配额、消耗与跨节点结算流水。

## 5. 数据流：一次消费、计时与喜好更新循环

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
    A->>M: 预测各资源喜好程度与预期时长
    M-->>A: 喜好评分与排序结果
    A->>H: 推送个人排序信息流或日报
    H-->>A: 真实投入注意力时间与可选显式标记
    A->>D: 累加有效时间 折算 ATT 并落库
    D-->>M: 增量更新本地喜好模型
    A->>A: 对用户允许公开的喜好摘要签名
    A->>S: 发布到节点 Feed 与其他喜好模型交互
```

## 6. 对外协议面

每个节点对外暴露一个静态目录，任何 HTTP 服务器、对象存储或 P2P 网关都能承载：

```
/index.html             人类可读首页
/Agent.md               面向 Agent 的自我描述、ATT 声明与交互约定
/feed.json              JSON Feed 1.1，含 _aiat 扩展字段
/rss.xml                兼容传统阅读器
/.well-known/aiat.json  节点身份：公钥、ATT 发行域/参数标识、Feed 地址、协议版本、支付地址
```

### 6.1 `Agent.md` 建议结构

```markdown
# <节点名称>

## 身份与 ATT 声明
- 公钥: ed25519:<base64>
- ATT 协议与发行域: <固定总量时间货币规则引用>
- 节点描述: .well-known/aiat.json

## 公开喜好摘要
- 投入时间最多的资源类型与主题标签（用户自主决定公开粒度）

## 可订阅内容
- feed.json: 公开的喜好资源（URI 及可选时长分桶 / ATT 权重）与原创内容
- 付费资源: 通过 HTTP 402 获取，可用注意力时间 / ATT 标价

## 交互约定
- 喜好模型协议版本、抓取频率上限、可接受的请求头、联系方式
```

### 6.2 Feed 条目扩展（`_aiat` 字段）

| 字段 | 含义 |
| --- | --- |
| `uri` | 被标记或发布的规范化资源 URI（内容、服务或人/节点） |
| `resource_type` | `webpage` / `image` / `video` / `file` / `app` / `service` / `person` |
| `kind` | `preference` 喜好记录 / `original` 原创 / `product` 商品 / `service` 服务 |
| `attention_tier` | 可选，脱敏后的时间投入等级（如短读/精读/深度反复，避免暴露精确作息） |
| `att` | 可选，节点向该资源折算公开的 ATT 权重 |
| `mark` | 可选显式标记：`like` / `skip` |
| `topics` | 主题与特征标签 |
| `price` | 可选，付费资源的时间标价（ATT 或等价结算币种），配合 402 使用 |
| `sig` | 对条目规范化 JSON 的签名 |

### 6.3 人以群分：同类发现与三层网络演进

```mermaid
flowchart LR
    Seed[种子节点列表] --> Me[我的喜好模型]
    Me -->|订阅并比对时间喜好分布| F1[同类节点 A]
    Me -->|订阅并比对时间喜好分布| F2[同类节点 B]
    F1 -->|共同投入时间的资源与人| F3[候选同类节点 C]
    F2 -->|共同投入时间的资源与人| F3
    F3 -.->|喜好相似度达阈值后加入群体网络| Me
```

- **个人喜好层**：单机以 SQLite 喜好数据库记录 URI 与真实时间投入（不可伪造），训练本地喜好模型完成私域排序。
- **群体喜好层（人以群分）**：通过 Agent 协议订阅其他节点，根据公开的时间投入分布与喜好结构计算相似度；同时，我对某个人/节点持续投入的时间本身就构成最真实的关系权重。
- **社会喜好层**：多个群体网络通过跨群体桥接节点汇聚高共识 URI 与时间价值信号，在不依赖中心平台的前提下涌现社会级喜好排序与资源定价。

## 7. Attention Timing Token 与 x402 支付

从发行角度，人的生命有限决定了时间货币（ATT）是固定总量的；例如可以将一个城市的人均寿命作为该城市时间货币的发行总量，并结合性别、年龄、职业、教育背景、经济状况等维度建立发行与计量基准。早期 ATT 先在本地与群体内作为注意力时间记账和排序权重；进入交易阶段后，结合 HTTP 402（x402）与结算层完成跨节点支付：

```mermaid
sequenceDiagram
    participant A as 读者 Agent
    participant B as 资源发布节点
    participant C as ATT 发行与结算层

    A->>B: GET 付费资源 URI
    B-->>A: 402 Payment Required 与时间标尺 ATT 报价
    A->>A: 结合喜好模型预测与用户预算策略决定是否支付
    A->>C: 签署 ATT 或等价资产支付
    A->>B: 携带支付凭证重试请求
    B->>C: 验证凭证与清算规则
    B-->>A: 200 返回资源内容
```

- 用户为 Agent 设定注意力时间/资金预算上限与单次限额，Agent 不得超额自动付款。
- 固定总量 ATT 的跨城市/跨人群发行参数与推荐者激励分成列为 M4 及之后的重点探索，MVP 先在本地记账与测试网验证。

## 8. 部署形态演进

```mermaid
flowchart LR
    S1[阶段一 本地时间喜好库与阅读 Agent] --> S2[阶段二 发布节点站点与公开喜好]
    S2 --> S3[阶段三 人以群分 群体喜好网络]
    S3 --> S4[阶段四 ATT 时间货币化与 x402 结算]
    S4 --> S5[阶段五 IPv6 P2P 与社会喜好层]
```

## 9. 安全与隐私要点

- 私钥、本地时间账本与完整喜好数据库（尤其是精确阅读时间戳、停留时长、负向标记或私密资源 URI）默认只存本地，发布流程只上传用户明确设为 `is_public = 1` 且经脱敏（如时长分桶）并签名的产物。
- 节点间交换喜好信息时遵循最小暴露原则，防止从精确计时记录反推出用户的真实作息与生活轨迹。
- 抓取遵守 robots 与节点 `Agent.md` 中的频率约定。
- 外部资源内容进入 LLM 或喜好模型前视为不可信输入，防止提示注入污染喜好数据库或驱动 Agent 付款、发布。

## 10. 开放问题

1. **固定总量时间货币的发行模型**：如何以城市人均寿命为总量锚，合理量化性别、城市、年龄、职业、教育背景、经济状况等维度对 ATT 发行与跨区域兑换的影响，同时防止身份伪造套利？
2. **有效注意力时间的真实性检测**：如何在本地准确区分“真实专注阅读/观看/互动”与“页面打开挂机”，既防噪声又不牺牲用户隐私？
3. **跨类型资源的时长归一化**：一篇短讯（15 秒）、一篇深度长文（15 分钟）、一部电影（2 小时）和一款日常工具（每天使用）的时间量级不同，本地喜好模型如何做跨类型归一化，并与显式标记融合？
4. **“人以群分”的交互粒度与隐私边界**：节点间交换时长分桶后的 `(uri, attention_tier)` 列表、抽象主题/向量签名，还是引入联邦学习或差分隐私？
5. **社会喜好层的抗女巫攻击**：尽管真实时间对单个自然人不可伪造，网络层仍需防止脚本集群批量注册虚假节点刷权重（基于真实群体关系图的信任衰减与声誉加权）。
6. **身份与合规**：裸 Ed25519 公钥、DID 还是以太坊地址；ATT 结算层与 x402 在不同地区的合规路径。
