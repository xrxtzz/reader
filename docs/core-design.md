# xrxtzz_reader 核心设计 v2

> 更新于 2026-04-22，基于当前仓库中的 Go + React 实现整理。

---

## 1. 产品定义

`xrxtzz_reader` 不是一个只服务浏览器的阅读网站，而是一个自托管的私有阅读服务，服务三类内容：

- 书籍
- 漫画
- 论文

它的部署前提也需要写清楚：

- 用户自己在本机、NAS、家庭服务器或私有主机上运行 server
- 各类客户端连接用户自己的实例使用
- 平台不提供任何电子阅读材料资源，所有内容都由用户自行提供

它不应该只是一个文件浏览器，也不应该只是一个阅读器。这个产品的核心应该落在三件事的交叉点上：

- 导入、清洗、处理与组织
- 元数据增强
- 长时间阅读与进度延续

它的核心承诺很简单：

用户可以把自己的电子书、漫画和论文接入到本地 server 中，由系统完成扫描、清洗、提取、组织，并且在不同客户端之间持续阅读而不丢失上下文。

### 内容来源边界

这个产品不是内容提供方，也不是在线书城。

- 不提供电子书、漫画、论文下载目录
- 不承担版权内容分发
- 不预置“平台资源库”
- 只管理用户自己拥有或自己整理的文件

因此产品设计里的“内容获取”，主要不是去抓站外资源，而是：

- 挂载本地目录
- 通过 Web 或其他客户端上传文件
- 在 server 所在机器上做手动导入
- 对导入后的文件做识别、清洗、提取和派生处理

### 导入与处理链路是核心产品面

导入链路不应被视为边缘运维功能。对这个产品来说，它和阅读体验本身一样重要。

这里至少包括：

- 文件接入
- 扫描与 watcher
- 文件识别与格式判断
- 命名清洗与元数据初提取
- 封面、缩略图、全文、页图等派生资源生成
- 重复内容处理、失败恢复、隔离区管理
- 最终把可读内容发布到 catalog / detail / reader / OPDS

### 当前仓库的职责

当前仓库直接维护的范围应明确为：

- Go backend
- 嵌入式或同仓交付的 Web reference client
- Docker / 自托管部署形态
- 服务端文件接入、存储、处理和挂载约定
- 面向未来客户端的接口与同步契约

### 未来客户端策略

长期产品形态不止于 Web。后续完全可以出现放在独立仓库中的客户端：

- iOS app
- Android app
- 基于 OPDS 或自定义 API 的电子阅读器平台客户端

这些客户端不需要和当前仓库强行放在一起，但当前仓库必须从一开始就避免把自己设计成“只供 Web 内部消费”的后端。

---

## 2. 这个产品应该是什么感觉

当前代码已经有不少功能，但整体体验还是“按功能堆起来”的。下一阶段的设计应该明确追求以下特性。

### 内容优先

页面的第一目标应该是突出阅读对象本身，而不是让筛选器、管理动作和技术能力抢走视觉中心。

### 用界面表达逻辑，不靠解释性文案

页面首先要通过模块顺序、对象优先级和动作位置回答“现在最值得继续什么”，而不是靠一段说明文解释“为什么这里这样排”。

解释性文案只应保留给必要场景：

- 空态
- 错误
- 危险操作
- 后台任务状态

如果一个页面需要靠大段说明文、宣言式 quote 或自我解释来让用户理解结构，通常说明布局本身还不够清楚。

### 一个产品，三套模板

书籍、漫画、论文不应该被粗暴做成同一种卡片或表格，但它们必须遵循同一套交互模型：

- 浏览
- 进入详情
- 阅读或继续阅读
- 组织与标注

### 延续性优先于花哨功能

进度、书签、书架、标签、元数据编辑、搜索，这些能力必须像同一系统的不同部件，而不是各自独立的开关。

### 本地覆盖优先于外部元数据

外部 metadata 很有价值，但本地人工修正必须永远有更高优先级。用户需要清楚知道数据来自哪里、当前是否锁定、刷新会影响什么。

### 自托管场景下的务实可运维性

扫描、上传、导入、元数据刷新、失败恢复、目录管理都应该可理解、可追踪，而不是依赖隐形后台逻辑。

### 平台中立，但保留 Web 参考实现

Web 是当前仓库最重要的直接交付物，但它不应该成为唯一真相来源。后端接口、进度语义、书签模型、文件访问方式，都应该服务未来的多端接入，而不是只围绕当前 React 页面写死。

---

## 3. 当前实现的真实情况

当前项目已经具备以下基础：

- Go 后端，涵盖 auth、扫描、metadata、search、progress、tags、shelves、OPDS baseline
- React Web reference client 已重置为更干净的基线，当前覆盖登录、dashboard、collections、detail、search、workbench
- Web 已有统一 app shell、全局搜索入口、dashboard recent additions / activity，以及书籍 continue reading 的首页入口
- 自托管 runtime 语义已落到代码，包括 runtime root、media roots、目录选择、manual import、scan jobs 和 `scan_mode=auto/manual`
- watcher 已有第一版 real-time monitoring 基线：递归 watch `auto` library，并对 create/write/remove/rename 触发重扫
- 书籍、漫画、论文已经有统一方向上的 browse / detail 基线，其中书籍与论文已拆出独立 reader route，detail 与 read 不再耦合
- 书籍 EPUB/PDF/TXT 与论文 PDF 已进入同一套 immersive reader shell，EPUB 也已有可用的分页、目录、主题、字体选择和 CFI-based resume 基线

当前最主要的问题不是“功能还没做”，而是“产品形态还没稳定”：

- Web 端虽然已经从旧页面堆叠状态中收口出来，但仍然只是“新壳 + 最小主路径”，不是完整产品
- 书籍与论文 detail 已补上，但 browse -> detail -> read 还没有彻底闭环
- 阅读 continuity、organization、metadata editing、library permissions 等能力仍未重新嵌回新壳
- search 仍然受限于当前后端 summary schema 过薄的问题
- workbench 已能表达 mounted roots、libraries、`scan_mode`、manual import、single-file upload、jobs、dedicated quarantine browser，以及 library 级 metadata / image fetcher 配置，但离成熟运维工作台还有距离
- upload / staging / quarantine / retry 已有 v1 baseline，manual import retry 和 manga series directory fingerprint 也已进入 ingest 主路径；processing 现在有 `thumbnail` / `text_extract` 的稳定 v1，但 cancel、cleanup policy 和更细粒度编排仍未完成
- 当前仓库里大量旧前端实现已经被移除，这是一种刻意的收敛，而不是功能完成

最近一轮 reader 收口也明确了几条实现约束：

- reader shell 需要维持稳定的 `top -> read -> bottom` 结构，顶部与底部是全宽但低噪音的固定轨道，不再回到上下浮窗式 chrome
- 目录 / 书签 / 笔记 / 设置应通过显式入口打开左右边栏，避免常驻后台式三栏，也避免把所有动作塞回正文上方
- EPUB 这类 reflowable reader 的正确性高度依赖底层阅读引擎：分页必须交给引擎的 `next()/prev()`，reflow 必须跟随最新 relocated CFI，而不是自己推算“页码”或跳转目标
- 共享 reader 的键盘焦点应回收到可见、稳定的外层 shell；不要再依赖隐藏 focus sink 这类在 Safari 中不稳定的节点
- 这些约束已经不只是经验，应该通过测试和设计文档一起固定下来，避免后续 session 在 UI 或交互收口时把 reader 行为改回去

结论很明确：

下一步最重要的不是把旧页面逐个补回来，而是继续沿着稳定模板和平台模型，把缺失能力重新接回这套新骨架。

同时要强调：

当前实现只能被视为第一版底座，不是目标产品的上限。未来多端契约、内容 detail 结构、搜索结果模型、组织能力嵌入方式，都应该按目标产品反推，而不是被当前 handler 的返回形态限制住。

---

## 4. 核心产品模型

后续设计应该围绕以下领域对象展开。

### Library

Library 不只是一个目录路径，它也是：

- 导入根
- 用户内容来源的挂载边界
- 权限边界
- 浏览上下文
- 运维对象

每个 library 在产品层至少要能表达：

- 类型
- 名称
- 扫描状态
- 内容数量
- 最近变更

### Ingestion Pipeline

平台需要把“文件变成可消费内容”的过程显式建模出来，而不是散在扫描器和 handler 里。

这个管线至少包含：

- source registration
- scan / upload intake
- staging
- identify / normalize
- metadata extract / enrich
- derivative generation
- index / publish
- failure / retry / quarantine

未来无论内容来自挂载目录、上传入口还是手动导入，都应尽量走同一套处理语义。

### Content Summary

所有内容类型都应该有一个轻量 summary，用于：

- 列表页
- 搜索结果
- 书架
- continue reading 模块

最小 summary 字段建议包括：

- id
- type
- title
- cover 或 preview
- 次级元信息
- 阅读进度
- 快捷动作

### Content Detail

所有内容在进入阅读器前，都应该有一个更丰富的 detail surface。

详情页至少需要回答：

- 这是什么内容
- 为什么值得点进去
- 上次读到哪里
- 目前可以做哪些动作
- 它是如何被组织起来的

### Reading State

阅读状态不应只是一个百分比。它应该由以下几部分组成：

- progress
- position
- finished state
- bookmarks
- last-opened context

### Organization State

组织状态至少包括：

- tags
- shelves
- 搜索可见性
- metadata provenance

### Metadata State

metadata 在产品上必须支持：

- 来源可见
- 本地可编辑
- 锁定状态
- 手动刷新

---

## 5. 信息架构

在当前 Web reference client 中，主路径应该稳定在这样一条路径上：

`Home / Search / Shelf -> Library Browse -> Content Detail -> Reader`

未来的原生客户端和电子阅读器平台不一定复用 Web 的页面路径，但必须复用同一套内容模型、进度模型和组织语义。

### App Shell

App shell 应该成为整个产品的稳定框架，包含：

- 主导航
- 书库入口
- 全局搜索入口
- 当前用户状态
- 管理入口

这意味着现在的轻量顶栏需要升级成真正的 workspace shell。

### Home

Home 不应只是“书库列表页”。它应该回答：

- 我接下来应该继续读什么
- 最近有什么变化
- 我有哪些书库
- 我下一步应该点哪里

### Library Browse Pages

三类内容应保留各自最适合的表现形式：

- 书籍：封面网格
- 漫画：系列网格
- 论文：信息密度更高的表格或列表

但它们必须共享同一套页面骨架：

- page header
- filter / sort bar
- result summary
- list / grid / table body
- pagination 或连续翻页
- empty / error states

### Content Detail Pages

这是当前最明显缺失的一层，尤其是书籍和论文。

目标页面家族应该是：

- `BookDetail`
- `MangaDetail`
- `PaperDetail`

三者共享同一套 detail skeleton：

- hero summary
- primary actions
- metadata block
- organization block
- progress / continue-reading block
- related structures

类型特化信息：

- 书籍：版本、格式、作者、出版社
- 漫画：章节列表、系列状态
- 论文：摘要、作者、期刊/会议、引用

### Reader Pages

阅读器页面应该继续保持全屏，但必须让用户感知到它们属于同一个系统，而不是四套完全独立的工具。

共享 reader shell 需要承担：

- 标题和返回路径
- 进度展示
- 书签入口
- 组织动作入口
- 下载 / 打开文件动作
- 一致的键盘与面板行为

阅读内核可以保持差异，但 reader chrome 应该收敛。

同时要注意：Web 阅读器只是参考实现。未来 iOS / Android / 电子阅读器客户端可能采用完全不同的 UI，但它们应共享：

- auth 语义
- progress / bookmark 语义
- 文件访问与内容标识方式
- 组织动作的资源模型

### Search

Search 不应该只是一个 query box 和结果列表，它应该成为一个真正的 discovery surface，支持：

- typed result cards
- 元信息摘要
- 继续阅读动作
- 与其他页面一致的筛选行为

### Shelves

Shelves 应该是轻量 curated collections，而不是一个需要靠额外请求把 ID 重新翻译成人类可读信息的二级列表。

每个 shelf 至少应该展示：

- 内容 summary
- 阅读进度
- 必要时的类型分组
- 快速移除与快速打开动作

### Admin

Admin 应该是运维工作台，负责：

- libraries
- users
- scans
- metadata jobs
- 未来的系统健康信息

它不应该继续停留在“一个普通内容页 + 两个 tab”的形态。

---

## 6. 视觉语言

当前 UI 是功能性的深灰界面。下一阶段不一定要彻底换风格，但必须从“灰色拼装”升级为有意图的视觉系统。

### 方向

目标气质应该是：

- 冷静
- 在需要时高信息密度
- 更接近编辑台，而不是通用后台
- 能支撑长时间阅读

更具体的 Web 视觉语言、版式、导航和页面模式，见 `docs/web-design.md`。

### 基本规则

- 用语义化 token 替代到处散落的灰色 class
- 区分 canvas、panel、raised panel、interactive surface、reader chrome
- accent color 只用于状态和动作优先级
- 高对比处理只保留给阅读状态、警告、危险操作
- 用 spacing 和 typography hierarchy 拉开“内容”和“控件”的层次

### 必备 Design Tokens

至少需要：

- background tokens
- panel tokens
- border tokens
- text tokens
- accent tokens
- success / warning / error tokens
- spacing scale
- radius scale
- shadow scale

### 必备 Primitive Components

- buttons
- inputs / selects
- tabs
- badges
- stat chips
- cards
- tables
- drawers / modals
- empty / error / loading states

如果没有这些原语，后续任何页面重写都会继续退化为局部拼装。

---

## 7. 前端架构方向

当前前端是 route 驱动的，但页面过重。很多页面同时混合了：

- 数据获取
- mutation 逻辑
- 状态编排
- 页面布局
- 样式实现

下一阶段应该把这些职责拆开。

### 建议的结构

- `features/app-shell`
- `features/libraries`
- `features/books`
- `features/manga`
- `features/papers`
- `features/readers`
- `features/search`
- `features/shelves`
- `features/admin`

每个 feature 至少分成三层：

- API-facing hooks / service helpers
- 可复用 view components
- route-level composition

### 判断规则

如果一个页面同时满足以下两点：

- 有多段 fetch / mutation effects
- 又包含大量重复 UI 结构

那它在继续加功能前就应该先拆。

### 跨 feature 基础设施

后续需要补上的共享基础包括：

- query state helpers
- 筛选 / 排序 / 分页状态同步
- content link helpers
- mutation feedback patterns
- async state rendering helpers

---

## 8. 后端设计方向

后端的能力面已经够支撑下一阶段产品重构，但有几条设计规则需要明确。

### 稳定的资源边界

后端应该继续围绕这些主资源：

- auth
- libraries
- content summaries / details
- readers / files
- metadata
- search
- organization features

### Summary 与 Detail 的分层

不是每个页面都需要完整详情数据。API 应该逐渐走向：

- 列表 / 搜索场景使用轻量 summary payload
- 真正需要时再请求 richer detail payload

这样才能减少当前 search 和 shelf 页面的大量补请求问题。

### 后台工作模型

扫描、metadata refresh、全文提取、缩略图生成、未来导入等能力，应该逐步进入可见的 job model。纯粹的 silent async work 不适合继续扩展。

### 内容接入与存储边界

后端必须明确自己管理的是“用户提供的内容”，不是平台提供的资源目录。

- library path 应表达为 server / container 可见路径
- 内容标识不应直接绑定宿主机绝对路径
- 数据库存储应优先使用 `library_id + relative_path + file fingerprint`
- 普通客户端不应依赖文件系统细节

### Docker / 自托管约定

目标上需要稳定两类路径：

- app-managed data root：数据库、索引、缓存、派生资源、staging、quarantine
- user-provided library roots：用户挂载进容器供扫描或导入的内容目录

更具体的路径布局、挂载规则和文件生命周期，见 `docs/server-architecture.md`。

### 导入与处理链路

扫描、上传、手动导入应该逐步收敛到统一的 intake pipeline：

- 接收文件或发现文件
- 进入 staging / job system
- 完成识别、清洗、提取、派生生成
- 产出稳定 content record 与 assets
- 失败时进入可见的重试或隔离流程

### Search

Search 最终应该逐步覆盖：

- titles
- authors
- descriptions / abstracts
- tags
- extracted full text

但重点不是“字段越多越好”，而是可解释的结果质量。

### 多端契约要求

如果当前仓库未来要支撑独立仓库中的客户端，后端必须额外满足这些要求：

- auth / refresh 语义不能绑定 Web 本地存储实现
- progress 与 bookmark 的 position schema 需要稳定且可文档化
- content summary / detail payload 要尽量平台中立，而不是为某个页面硬编码
- OPDS 不应只被视为兼容性附属物，而是面向阅读器生态的重要接口层
- Web 专属假设应尽量留在 Web client，而不是沉到通用 API 契约里

更细的领域模型、平台能力面和客户端约束，见 `docs/platform-contract.md`。

---

## 9. 产品优先级

接下来的顺序应该是：

1. 稳定信息架构与平台契约
2. 建立可复用 UI 原语
3. 把已有能力接入 Web 主路径
4. 再提升搜索、metadata、运维质量
5. 最后再展开更多客户端和更大面积的能力扩展

这意味着以下方向都不应该排在前面：

- 在当前仓库内直接实现原生移动端代码
- 把服务端内容接入与存储设计继续留在隐式状态
- 更大的生态化扩展

只有当当前仓库作为“服务平台 + Web 参考实现”的结构稳定后，这些方向才值得投入。

---

## 10. 质量门槛

一轮重构只有在满足以下条件时才算完成：

- 页面符合共享的信息架构
- loading / empty / error / success states 明确
- 主动作清晰可见且一致
- 阅读进度与组织能力被接入相关页面
- 路由在桌面和移动宽度下都可用
- 实现真正减少重复，而不是把重复挪位置
- 当前 backend + web 的设计不会阻塞未来独立客户端接入
