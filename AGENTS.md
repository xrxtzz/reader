# AGENTS.md

本文件是当前仓库的协作约定，面向后续在本项目中工作的 AI agent / 自动化协作者。

## 1. 仓库定位

`xrxtzz_reader` 是一个用户自托管的私人阅读与知识资产服务。它管理用户自己拥有的书籍、漫画和论文，并让内容、阅读进度、书签、标注和笔记能够在不同客户端之间延续。

当前仓库直接维护：

- Go backend
- Web reference client
- Docker / 自托管部署形态
- 用户自备内容的接入、存储、处理与运维
- 面向未来客户端的领域、接口与 Reading Memory 契约

当前仓库不直接维护：

- 原生 iOS app
- 原生 Android app
- 把所有客户端塞进同一 monorepo

未来客户端可以在独立仓库实现；本仓库负责稳定平台底座。

额外边界：

- 平台不提供电子阅读材料资源。
- 用户自己部署 server 并提供文件。
- Upload、Import、Scan、Processing 是核心产品面。
- Reading Memory 包括进度、位置、书签、高亮、笔记、PDF 批注、活动历史和跨设备同步。

## 2. 文档事实源

先阅读 [docs/README.md](docs/README.md)。文档之间不存在可以互相覆盖的全局优先级；每类事实只有一个所有者。

| 要回答的问题 | 唯一事实源 |
|---|---|
| 产品是什么、服务谁、明确不做什么 | `docs/product/definition.md` |
| 正式术语 | `docs/product/terminology.md` |
| 信息架构与核心用户旅程 | `docs/product/experience.md` |
| 目标产品能力地图 | `docs/product/capabilities.md` |
| 领域对象和关系 | `docs/contracts/domain-model.md` |
| 跨设备进度、书签、标注和同步 | `docs/contracts/reading-memory.md` |
| Payload、endpoint、envelope | `docs/contracts/api-schema.md` |
| Legacy Library 兼容与迁移 | `docs/contracts/legacy-compatibility.md` |
| 运行时、存储、挂载与配置 | `docs/architecture/server-runtime.md` |
| Scan、Upload、Import、Processing | `docs/architecture/ingestion-processing.md` |
| Web Reader 工程约束 | `docs/architecture/web-reader.md` |
| Web 视觉和页面模板 | `docs/design/web-system.md` |
| Reader 产品交互 | `docs/design/reader-experience.md` |
| 当前功能覆盖 | `docs/delivery/checklist.md` |
| 阶段顺序和退出条件 | `docs/delivery/roadmap.md` |
| 用户故事与验收 | `docs/delivery/qa/user-stories.md` |
| 实际测试证据 | `docs/delivery/qa/verification-log.md` |

发现冲突时，修改非事实源文档，让它链接事实源；不得在两处维护两套定义。

文档格式与变更路由见 `docs/CONTRIBUTING.md`。

## 3. 正式术语

### Collection / 馆藏

唯一正式产品与目标领域概念。

- 是内容归属、浏览、访问控制和默认策略边界。
- 一个 Collection 可以连接多个 Source。
- 当前仍保持 `book / manga / paper` 单一类型。
- 产品文案、新领域对象和新公共契约使用 Collection / 馆藏。

### Library

只表示现有代码、数据库和 v1 API 的 legacy 名称：

- `libraries`、`library_id`
- `/api/v1/libraries`
- Go / TypeScript 中现有 `Library*`

`Collection ID == legacy Library ID`。不得把它们当作两个实体，也不要求一次性重命名全部代码。

### Shelf / 书架

- 是 `user + collection` 范围内的有序内容子集。
- 只能包含所属 Collection 的 Catalog Item。
- 不是来源、访问边界或馆藏别名。
- 全局“我的书架”只能是跨馆藏聚合视图。

### CollectionSource 与 IntakeChannel

- CollectionSource 是持续存在的服务器目录配置，正式模式为 `watch_folder | managed_folder`。
- `scan | watcher | upload | manual_import` 是一次请求或 Job 的 IntakeChannel，不是 Source 类型。
- Collection 只提供默认 writable/import policy；Source 显式配置与实际文件系统能力决定能否写入。

### 页面模板

使用 `Dashboard / Browse / Detail / Reader / Workbench`。不要使用会与 Collection 实体混淆的 `Collection page`。

## 4. 当前产品原则

### 用户内容优先

只管理用户自备内容，不引入平台书城或公共内容目录假设。

### 馆藏是主容器

Source、Catalog、Shelf、Tag、Metadata policy 和 Access 都必须有清晰的 Collection 上下文。

### Browse → Detail → Reader

Book、Manga、Paper 保留类型差异，但共享同一决策路径。不要从列表直接绕过 Detail 进入 Reader。

### 阅读记忆跟随账号，不跟随设备

手机、电脑、iPad 和支持扩展接口的电子书客户端应依赖相同 Reading Unit、Locator、State、Bookmark 和 Annotation 语义。

### Web 是参考实现，不是平台真相

Web 可以最先消费全部能力，但 Web 路由、Local Storage 和页面拼装不得反向定义平台契约。

### 服务端运行时也是产品

Source health、Job、Staging、Quarantine、Retry、Cleanup、Backup 和 Restore 都需要被设计。

### 用界面表达逻辑

不要用大段 manifesto 或自我解释文案替代信息架构。说明文案只保留给空态、错误、危险操作和后台任务状态。

## 5. 目录说明

- `cmd/reader/main.go`：服务入口
- `internal/`：Go 后端核心实现
- `internal/server/`：HTTP 路由与 handlers
- `internal/scanner/`：扫描与 watcher
- `internal/metadata/`：metadata providers
- `internal/search/`：搜索
- `web/`：React + Vite Web reference client
- `docs/`：产品、契约、架构、设计、交付和决策文档
- `deploy/`：Dockerfile / compose

## 6. 修改代码时的约束

### 后端

- 新能力围绕 Collection、Source、Catalog Item、Reading Unit、Reading Memory、Discovery、Operations 建模。
- 扩展旧 `/libraries` 接口时明确它是 compatibility surface。
- 新公共模型优先使用 Collection；沿用 `library_id` 时在 compatibility 文档记录映射。
- Shelf 新能力必须以 Collection scope 为前提，并校验 item 属于同一 Collection。
- Summary 与 Detail 分层，避免 Search、Shelf、Dashboard 逐项补请求。
- Progress、Bookmark、Annotation 必须共享 typed Locator 语义。
- 跨设备写入考虑 revision、幂等 mutation、tombstone、cursor 和冲突恢复。
- PDF Annotation 需要 Content Revision；不得只存屏幕像素坐标。
- OPDS 是正式外部接口，但不能把仅有 feed 误报成完整 acquisition 或进度同步。
- 路径、挂载、导入和派生资源规则与架构文档保持一致。

### 前端

- 用户文案使用“馆藏”表示 Collection，使用“书架”表示 Shelf。
- 导航与页面标题不得继续把 `/collections` 称为“书架”。
- 新 UI 优先复用共享 shell、页面模板和原语。
- Book、Manga、Paper 共享 Browse → Detail → Reader，但保持合适的展示密度。
- Reader 的目录、书签、标注、设置使用稳定面板语义。
- 避免页面同时承担请求、领域状态机和大段排版；优先拆 feature 与共享基础设施。
- 当前项目主要使用单体 CSS，重点减少重复 class、覆盖规则和 one-off 页面样式。
- 任何错误都不能伪装成正常空态。

### 文档

- 改产品边界：更新 `docs/product/definition.md`。
- 改术语：更新 `docs/product/terminology.md`，重大变化增加 ADR。
- 改领域对象：更新 `docs/contracts/domain-model.md`。
- 改 Reading Memory：更新 `docs/contracts/reading-memory.md`。
- 改接口：更新 `docs/contracts/api-schema.md`。
- 改 legacy Library 行为：更新 `docs/contracts/legacy-compatibility.md`。
- 改功能覆盖：更新 `docs/delivery/checklist.md`。
- 改优先级：更新 `docs/delivery/roadmap.md`。
- 不创建新的综合型 TODO 或系统总览文档。

## 7. Checklist 维护

`docs/delivery/checklist.md` 是唯一功能覆盖 Tracker。

- 任何改变功能覆盖、多端 readiness 或产品状态的工作都要同步更新。
- 每轮较大实现完成后至少对账一次。
- 一行只表示一个清晰、可验证的交付项。
- 每项使用 `E1/E2/E3/E5/E8` 工作量。
- 分别记录“产品能力是否可用”和“legacy 命名是否迁移”，不得混为一项。
- QA 通过后必须回写 Checklist；只更新 Verification Log 不代表完成。

## 8. 验证命令

后端：

```bash
go test ./...
```

Web：

```bash
cd web
npm test -- --run
npm run build
npm run lint
```

只修改文档时可以不运行代码验证，但必须核对：

- 文档相对链接
- 正式术语
- Checklist 与 Roadmap 职责边界
- 是否仍有旧根目录文档引用

## 9. 默认工作方式

1. 先读 `docs/README.md` 和正式术语。
2. 再读任务对应的唯一事实源。
3. 对照 Checklist 确认实现状态。
4. 对照 Roadmap 确认是否属于当前阶段。
5. 优先修结构和契约，再扩功能。
6. 不把当前 Web 私有实现写成平台约束。
7. 不把未来原生客户端代码混入当前仓库。

## 10. 优先级来源

当前阶段、后续顺序与退出条件只在 `docs/delivery/roadmap.md` 维护。本文件不复制优先级列表；开始非小型任务前先核对 Roadmap，并用 Checklist 判断当前缺口。
