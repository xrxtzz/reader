# 系统功能拆解

> 状态：Planning Backbone
>
> 目的：从初期产品目标出发，把 `xrxtzz_reader` 拆成可持续推进的系统能力面，并明确哪些能力已经成形、哪些只是部分实现、哪些仍是原始目标中尚未完成的缺口。

---

## 1. 文档定位

本文档不替代：

- `core-design.md`：产品定义和边界
- `roadmap.md`：里程碑顺序和阶段优先级
- `platform-contract.md`：面向多端的平台领域模型
- `interface-schema.md`：目标 payload / schema
- `server-architecture.md`：服务端运行时、存储和 ingest 约定
- `web-design.md`：Web reference client 的视觉和交互规则
- `checklist.md`：逐项功能状态和工作量估算

本文档回答另一个问题：

> 从“自托管私有阅读服务”的初期目标看，系统到底由哪些能力组成？每个能力当前处在什么成熟度？后续拆解应沿哪些方向继续补？

因此它适合作为后续较大实现任务的入口文档。具体任务是否已经完成，仍以 `checklist.md` 为准；具体先后顺序仍以 `roadmap.md` 为准。

---

## 2. 初期目标回放

项目最早的目标不是做一个单页 Web 阅读器，而是做一个多客户端私有阅读服务底座。

核心前提：

- 用户自托管 server
- 用户自备书籍、漫画、论文文件
- 平台不提供阅读材料资源
- 当前仓库维护 backend、Web reference client、Docker / 自托管部署形态和多端接口契约
- 未来 iOS、Android、电子阅读器客户端可以独立仓库推进

核心产品承诺：

- 把用户自备文件接入系统
- 自动扫描、识别、处理、派生资源
- 用外部 provider 增强 metadata，但本地覆盖优先
- 提供目录、详情、搜索、组织、阅读和进度延续
- 让 Web、未来原生端和 OPDS 客户端共享稳定的平台语义

---

## 3. 系统能力总览

当前系统可以拆成十个能力面：

1. 自托管运行时
2. 内容来源与内容库
3. Ingest / Processing 管线
4. Catalog / Browse / Detail
5. Metadata 管理
6. Search / Discovery
7. Reader / Reading Access
8. Reading Continuity
9. Organization
10. Operations / Admin / Multi-client Access

成熟度分为：

- **已成形**：当前实现已经能支撑真实使用，后续主要是打磨。
- **半成形**：核心链路存在，但产品体验、边界或多端语义仍明显不足。
- **未完成**：初期目标中有，但当前还没有可用实现。

---

## 4. 自托管运行时

### 目标

让用户可以在本机、NAS、家庭服务器或私有主机上运行自己的 reader 实例，并把用户自己的文件目录挂进系统。

### 已成形

- Go server 作为主服务入口
- Web reference client 可同仓构建和交付
- Docker / 本地运行形态
- runtime root 语义
- media roots 语义
- library path 必须落在允许挂载根内
- runtime data、用户媒体目录、派生资源之间已有基本边界

### 半成形

- Docker compose 已能表达 runtime 与 media mounts 分离，但典型 NAS / 家庭服务器操作说明仍不够完整。
- 本地调试和 Docker 路径语义基本一致，但用户级文档还没有覆盖足够多真实部署场景。

### 未完成

- 完整 NAS / 家庭服务器部署指南
- 生产级 secret / auth / backup / upgrade 指南
- 健康检查、备份恢复、迁移策略的正式文档

### 后续拆解

- 写清最小部署路径：runtime path、media path、port、admin 初始凭据、备份目录。
- 补 Docker / NAS 示例：只暴露必要配置，避免部署参数膨胀。
- 明确哪些目录必须备份，哪些目录可重建。

---

## 5. 内容来源与内容库

### 目标

Library 不只是文件夹列表，而是内容来源、权限边界、浏览上下文和运维对象。

### 已成形

- 支持书籍、漫画、论文三类 library
- 可以创建、查看、编辑、删除 library
- 可以配置 `scan_mode`
- 可以配置 `writable`
- 可以配置 `import_policy`
- 可以查看 mounted source 健康状态
- 可以拒绝非法路径、重复路径、父子重叠路径
- Web Workbench 已有 library 管理基线

### 半成形

- 当前一个 library 仍然绑定单一 source path。
- 权限模型后端有基础身份与角色，但 library 级访问管理 UI 和产品模型还不完整。
- Library summary 对普通用户和 admin 的信息边界仍需稳定。

### 未完成

- 一个 library 聚合多个来源目录
- 细粒度 library access 管理
- 面向普通用户的 library source 隐私边界
- library 级统计、最近扫描时间、最后错误等稳定 summary

### 后续拆解

- 把 `Library` 明确拆成用户可见 summary 和 admin-only ops detail。
- 为多 source library 预留 `IngestionSource[]` 模型，而不是继续扩大单一路径字段。
- 补 library access 管理，避免未来多用户场景只能靠全局 admin/user。

---

## 6. Ingest / Processing 管线

### 目标

把“文件变成可阅读内容”的过程显式建模，而不是散在 scan、upload、manual import 和 processing helper 中。

目标管线：

1. source registration
2. scan / upload / manual import
3. staging
4. identify / normalize
5. metadata extract / enrich
6. derivative generation
7. index / publish
8. failure / retry / quarantine

### 已成形

- 扫描 EPUB / PDF / MOBI / TXT 书籍
- 扫描 PDF 论文
- 扫描漫画目录和 `zip/cbz`
- 手动 scan 会生成 job
- 周期 scan 会生成 job
- watcher 触发重扫会生成 job
- upload / manual import 进入 jobs
- thumbnail / text extraction 进入 processing jobs
- basic quarantine 和 retry
- books / papers 按 `file_hash + file_size` 处理部分重复和 rename/move
- manga series directory fingerprint 已有基线
- 扫描会跳过常见生成目录和依赖缓存

### 半成形

- upload 支持单文件和部分漫画压缩包，但还不是完整批量导入体验。
- manual import 可用，但 source 预检、批量选择、失败恢复体验仍偏薄。
- watcher 是重扫基线，不是高精度局部 reconcile。
- fingerprint 已覆盖主要场景，但复杂格式、目录与压缩包互转、章节级冲突仍不完整。
- processing 已有 thumbnail / text extract，但缺任务编排、清理策略和更细粒度进度。

### 未完成

- 统一 intake pipeline
- resumable upload
- 多文件 / 目录上传
- batch import UX
- job cancel
- 派生资源 cleanup policy
- ingest pipeline 中的 normalize / identify 明确阶段
- quarantine 中的用户决策流，例如 replace / ignore / retry as new

### 后续拆解

- 把 scan、upload、manual import 抽象成同一套 `IntakeJob` 状态机。
- 明确 staging 文件生命周期：created、claimed、published、quarantined、deleted。
- 为 duplicate / conflict 设计用户可操作结果，而不是只失败。
- 把 processing 从“补任务”升级为可重跑、可清理、可观测的派生资源管线。

---

## 7. Catalog / Browse / Detail

### 目标

三类内容都遵循统一主路径：

`browse -> detail -> read`

Summary 用于列表、搜索、书架、continue reading；Detail 用于阅读入口、metadata、organization、access。

### 已成形

- 书籍 browse
- 漫画 browse
- 论文 browse
- 书籍 detail
- 漫画 detail
- 论文 detail
- 书籍和论文已拆成 detail -> dedicated reader route
- Web app shell、页面原语和视觉基线已统一过一轮
- detail 页面接入 metadata refresh panel

### 半成形

- Manga detail 仍带有旧式阅读入口和 chapter preview 逻辑，尚未完全进入统一 reader 模型。
- Detail 页面中的 resume / metadata / organization / access 还没有完全形成稳定模板。
- Search / shelf / dashboard 等 summary 仍受当前 payload 过薄影响。

### 未完成

- 统一 `ContentSummary` / `ContentDetail` envelope 的后端落地
- detail 中自然展示 tags / shelves / bookmark / reading state
- 漫画完全收敛到 `series detail -> chapter reader`
- 更完整的 access capabilities 表达

### 后续拆解

- 先稳定 content summary payload，减少列表和搜索补请求。
- 把 detail 页面拆成固定槽位：hero、resume、metadata、organization、access、activity。
- 漫画按 `CatalogItem = series`、`ReadingUnit = chapter` 的平台契约继续收敛。

---

## 8. Metadata 管理

### 目标

Metadata 管理应接近 Jellyfin 的思路：

- library 层选择默认 metadata source
- library 层选择 image source
- provider 按顺序 fallback
- 本地人工修正优先
- 用户能知道数据来自哪里、何时刷新、刷新会覆盖什么

### 已成形

- 书籍 provider：Google Books、Open Library、Douban
- 漫画 provider：Bangumi、MangaDex
- 论文 provider：Crossref、Semantic Scholar、arXiv
- library 级 metadata downloader order
- library 级 image fetcher order
- 实例级 provider enable / disable
- 手动 metadata refresh job
- 扫描后自动 metadata fetch
- metadata source 落库
- 远端 cover 下载到 managed thumbnail
- metadata lock 字段
- Douban 支持 ISBN、title search、噪声标题降噪、合集 EPUB 卷号范围聚合、评分、评分人数、subject ref
- provider 错误开始结构化，Douban 可区分连接失败、拒绝访问、限流

### 半成形

- UI 能看到来源和最近 refresh 状态，但还没有完整 refresh 历史。
- Metadata lock 基础存在，但字段级覆盖和刷新预览不足。
- Provider order 已经像 Jellyfin，但缺 provider 结果选择和手动匹配。
- Rating / external ref 目前主要先落在 book 侧，其他类型还未统一成完整 `MetadataState`。

### 未完成

- Metadata 编辑 UI
- 多候选搜索结果选择
- 手动 identify / rematch
- provider 结果预览
- 字段级覆盖策略
- refresh 历史详情
- provider health panel
- 批量刷新 / 批量识别
- metadata provenance 的统一 UI

### 后续拆解

- 做 `MetadataState` 详情面板：source、external id、rating、locked、last refreshed、last job。
- 做 identify flow：搜索候选、选择条目、预览差异、应用字段。
- 做字段级策略：只更新封面、只补空字段、覆盖全部、锁定本地字段。
- 做 provider health：限流、失败率、最近错误、当前启用状态。

---

## 9. Search / Discovery

### 目标

Search 不只是标题跳转，而是跨类型发现入口；Discovery 应覆盖 recent、continue reading、facet、tag、shelf 和全文。

### 已成形

- 跨类型搜索基线
- Dashboard recent additions
- Dashboard recent activity
- 书籍 continue reading 基线
- Search 页面接入统一视觉基线

### 半成形

- 搜索结果在打开前信息量不足。
- Search summary schema 过薄，导致 UI 很难展示进度、metadata、组织信息。
- Continue reading 主要覆盖书籍，尚未扩到漫画章节和论文。

### 未完成

- Facet / 条件过滤
- 全文搜索
- Tag-based browsing
- Shelf 作为 discovery surface
- 完整 activity history
- Search relevance 优化
- 结果排序策略

### 后续拆解

- 先扩 search result summary，而不是继续在前端补请求。
- 将 metadata、reading state、organization 摘要纳入 search payload。
- 增加 facet：type、library、format、author、tag、shelf、reading status。
- 把全文提取结果接入索引，而不是只生成派生文本文件。

---

## 10. Reader / Reading Access

### 目标

不同格式可以有不同渲染引擎，但应该拥有同一个产品级 reader shell 和相似操作模型。

### 已成形

- EPUB reader
- PDF reader
- TXT reader
- 漫画章节阅读
- 原始文件 download
- inline stream
- 书籍和论文进入 dedicated reader route
- EPUB 使用 archive buffer 打开
- EPUB 翻页走 `rendition.next()/prev()`
- EPUB reflow 跟随最新 CFI
- EPUB / TXT 支持主题、字号、行高、字体族等基本设置
- PDF 支持 page-based resume
- 共享 reader shell 已形成顶部 / 底部固定轨道和按需面板方向

### 半成形

- 书籍 EPUB / PDF / TXT 与论文 PDF 已较接近统一 reader shell。
- 漫画 reader 还没有完全收敛。
- Reader 的移动端、Safari、触摸手势仍需持续验收。
- 书签能力有后端和部分入口，但阅读器中的完整操作体验仍需统一。

### 未完成

- 高亮 / 笔记
- 阅读器内统一书签管理面板
- 漫画 reader shell 统一
- 多端 reader capability contract
- 电子阅读器平台阅读兼容验证
- 更完整的快捷键 / 手势文档和测试

### 后续拆解

- 固定 reader capability matrix：EPUB、PDF、TXT、Manga 分别支持哪些动作。
- 统一 reader panel：目录、书签、笔记、设置。
- 把漫画阅读移入共享 reader shell，而不是继续作为 detail 的局部 preview。

---

## 11. Reading Continuity

### 目标

阅读进度、书签、继续阅读应该跨格式、跨客户端稳定成立。

### 已成形

- Progress API
- 批量读取 progress
- Bookmark 创建 / 删除
- EPUB 使用 `epub_cfi`
- PDF 使用 `pdf_page`
- TXT 使用 `scroll_ratio`
- 书籍 detail 和 dashboard continue reading

### 半成形

- 不同格式的位置语义已有雏形，但还不是完整多端契约。
- Manga 的 reading state 应附着到 chapter，但 UI 和 API 表达仍需继续收敛。
- Paper continue reading 还不够完整。

### 未完成

- 跨类型 continue reading
- 跨客户端同步冲突策略
- Progress history
- Bookmark 列表 / 跳转 UI
- Notes / highlights 与 reading state 的关系模型

### 后续拆解

- 明确 `ReadingUnit` 与 `CatalogItem` 的差异，并落实到 API。
- 为所有 content detail 提供统一 resume block。
- 在 dashboard、detail、reader 三处统一 continue reading 入口和状态表达。

---

## 12. Organization

### 目标

Tags、shelves、metadata override 应成为主路径能力，而不是隐藏在后端的附属功能。

### 已成形

- 后端支持创建 tag
- 后端支持内容打 tag
- 后端支持创建 shelf
- 后端支持加入 / 移出 shelf

### 半成形

- Web 重构后，organization 功能没有自然接回 browse / detail / reader。
- Shelf / tag 还没有成为 discovery 入口。

### 未完成

- Web 端书架管理补回
- Shelf detail
- Detail 页面 shelf membership 动作
- Detail 页面 tag 动作
- Tag browsing
- Organization summary 进入 content summary / detail

### 后续拆解

- 先把 organization summary 接进 Book / Manga / Paper detail。
- 再把 shelf actions 接进 browse card 和 detail。
- 最后做 tag / shelf discovery 页面，避免先做孤立管理页。

---

## 13. Operations / Admin

### 目标

自托管用户需要知道系统正在做什么、为什么失败、如何恢复。

### 已成形

- Workbench
- Library 管理
- Source health
- Jobs list
- Scan jobs
- Upload / import jobs
- Metadata refresh jobs
- Thumbnail / text extract jobs
- Quarantine browser
- Retry failed jobs
- Error code / message / source path / target path / quarantine path 展示

### 半成形

- Workbench 已经像工作台，但还不是成熟运维控制台。
- Jobs 有状态和粗粒度 progress，但缺更细粒度 batch progress。
- Retry 存在，cancel 不存在。
- 用户管理 UI 缺失。

### 未完成

- Job cancel
- Batch job management
- User management
- Provider health
- Processing cleanup
- Admin audit / activity log
- 更完整失败排查路径

### 后续拆解

- 将 Workbench 拆成稳定分区：Libraries、Sources、Ingest、Processing、Metadata、Quarantine、Users。
- 为 job 增加 cancelability 和 batch group。
- 把 provider / source / processing health 做成可扫一眼的状态面板。

---

## 14. Multi-client / External Access

### 目标

当前仓库是 backend platform + Web reference client；未来客户端不应依赖 Web 私有实现。

### 已成形

- REST + JWT
- OPDS baseline
- Platform contract 文档
- Interface schema 文档
- Web reference client

### 半成形

- Summary / detail payload 仍在演进，尚不足以稳定支撑独立客户端开发。
- Reading continuity 语义已有方向，但还需要接口层收敛。
- OPDS 还只是基础目录，不是完整电子阅读器体验。

### 未完成

- OPDS search
- OPDS category navigation
- OPDS acquisition metadata 完善
- iOS readiness 验证
- Android readiness 验证
- E-reader compatibility 验证
- API 文档 / OpenAPI / SDK 级入口

### 后续拆解

- 先稳定 REST summary / detail / reading state。
- 再扩 OPDS browsing / search / acquisition。
- 最后基于真实客户端做 compatibility matrix，而不是只在文档里推演。

---

## 15. 当前最大缺口

按初期目标衡量，当前最大缺口不是“没有阅读器”或“没有 metadata provider”，而是这些能力还没有完全成为一个稳定系统。

### P0 级结构缺口

- 统一 intake pipeline 尚未完成
- Content summary / detail payload 仍偏薄
- Organization 没有接回主路径
- Metadata 管理缺 identify / preview / edit / provenance
- Search discovery 信息量不足
- Reader 的 manga / notes / bookmarks 尚未完全统一

### P1 级产品缺口

- 批量上传 / 批量导入
- Job cancel / batch progress
- Provider health
- User management
- Full-text search
- Tag / shelf browsing
- OPDS search / category

### P2 级完善缺口

- NAS 部署文档
- Backup / restore 指南
- API 文档或 OpenAPI
- 多端兼容验证
- 性能与缓存策略系统化

---

## 16. 建议的后续拆解顺序

这不是替代 roadmap，而是把功能拆解落到更具体的系统层。

### 第一组：平台 payload 稳定

目标：减少 Web 补请求，为未来客户端打底。

- `ContentSummary`
- `ContentDetail`
- `MetadataState`
- `ReadingState`
- `OrganizationSummary`
- `AccessCapabilities`

### 第二组：Metadata 管理产品化

目标：把当前 provider order 变成真正的媒体库元数据管理。

- identify / rematch
- provider candidate preview
- field-level apply policy
- metadata edit
- metadata history
- provider health

### 第三组：Organization 接回主路径

目标：让 tags / shelves 从后端能力变成用户每天会用的功能。

- detail organization panel
- shelf membership action
- tag assignment action
- shelf detail
- tag browsing

### 第四组：Ingest pipeline 收敛

目标：把 scan / upload / import / processing 从多条局部链路收成一条系统链路。

- unified intake state machine
- batch upload / import
- duplicate decision flow
- job cancel
- cleanup policy

### 第五组：Discovery 深化

目标：让搜索和首页变成有效发现入口。

- richer search summary
- facets
- full-text indexing
- cross-type continue reading
- activity history

### 第六组：Reader 统一深化

目标：把已有 reader 能力从可用推进到一致、可扩展。

- manga reader shell
- bookmark panel
- notes / highlights model
- mobile / Safari QA
- reading capability matrix

### 第七组：External client readiness

目标：让当前仓库真正成为后续客户端底座。

- OPDS search / category
- API contract hardening
- compatibility tests
- deployment / API docs

---

## 17. 维护规则

后续每完成一轮较大实现，需要同步检查：

1. `checklist.md` 是否需要更新状态和说明。
2. 本文档对应能力面的“已成形 / 半成形 / 未完成”是否需要移动。
3. 如果接口语义变化，是否需要更新 `platform-contract.md` 和 `interface-schema.md`。
4. 如果运行时、路径、导入、processing 变化，是否需要更新 `server-architecture.md`。
5. 如果 Web 页面模板、视觉语言或 reader 交互变化，是否需要更新 `web-design.md`。

不要把新的功能拆解写回 `todo.md`；`todo.md` 已退役。
