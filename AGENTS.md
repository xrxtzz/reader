# AGENTS.md

本文件是当前仓库的协作约定，面向后续在本项目中工作的 AI agent / 自动化协作者。

---

## 1. 仓库定位

`xrxtzz_reader` 的长期产品形态是一个多客户端的私有阅读服务，但**当前仓库直接维护的范围**是：

- Go backend
- Web reference client
- Docker / 自托管部署形态
- 用户自备内容的接入、存储、处理与运维约定
- 面向未来客户端的接口与同步契约

不要把这个仓库当成“只服务当前 Web 页面”的网站仓库，也不要默认把未来的 iOS / Android / 电子阅读器客户端代码放进来。

未来客户端可以独立仓库推进；当前仓库的责任是成为稳定的平台底座。

额外边界：

- 平台不提供电子阅读材料资源
- 用户自己部署 server，并提供自己的书籍 / 漫画 / 论文文件
- upload / import / cleaning / processing 是核心产品面，不是边缘工具链

---

## 2. 文档优先级

产品、规划与执行类判断以 `docs/` 为准：

- `docs/core-design.md`
  产品定义、仓库边界、信息架构、设计方向
- `docs/roadmap.md`
  里程碑顺序、范围、退出条件
- `docs/platform-contract.md`
  平台领域模型、能力面、多端契约
- `docs/interface-schema.md`
  平台目标 schema、payload 结构、envelope 设计
- `docs/server-architecture.md`
  自托管服务端的 storage、mount、ingest、processing、Docker 约定
- `docs/web-design.md`
  Web reference client 的设计风格准则、交互模式、页面模板和设计参考筛选约定
- `docs/checklist.md`
  当前项目唯一的整体功能 checklist，按端 / 模块维护状态和工作量
- `docs/todo.md`
  退役说明文件，不再作为主任务跟踪文档
- `docs/README.md`
  文档索引

如果代码改动改变了产品边界、接口语义、路线图判断或执行优先级，必须同步更新对应文档。

新的规划类文档优先放在 `docs/`，不要散落到仓库根目录。

---

## 3. 当前项目原则

### 平台契约优先

后端接口、进度语义、书签模型、内容标识、summary/detail payload 等设计，应优先考虑未来多端接入，而不是只为当前 React 页面成立。

### 用户内容优先于平台内容假设

默认前提是 BYO content。设计上传、扫描、导入、派生资源和文件访问时，不要引入“平台自带内容目录”假设。

### Web 是参考实现，不是唯一真相

当前 Web 很重要，但不要把 Web 本地实现细节沉淀成平台层约束。

### 服务端运行时也要被设计

不要只梳理 client-facing API。library roots、app data root、Docker mounts、staging、derived assets、quarantine、job flow 都属于当前仓库的核心设计面。

### 减少重复，避免继续堆页面

前端当前的主要问题是页面模板不统一、Tailwind 类重复、交互碎片化。新增功能前，优先抽象共享骨架和原语。

### 用界面表达逻辑，不靠解释性文案

不要用大段 manifesto、设计自我说明或“为什么这样排”的文案替代产品结构。

首页、搜索、详情页应主要通过以下方式表达优先级：

- 内容对象本身
- 模块顺序
- 主动作位置
- 稳定页面模板

解释性文案只保留给必要的空态、错误、危险操作和后台任务状态。

### 不在当前仓库里做的事

以下方向默认不应直接落到当前仓库：

- 原生 iOS app 代码
- 原生 Android app 代码
- 把所有客户端强行塞进 monorepo

如果任务明显属于未来独立客户端实现，应在文档中说明接口契约，而不是直接在本仓库开工写客户端代码。

---

## 4. 目录说明

- `cmd/reader/main.go`
  服务入口
- `internal/`
  Go 后端核心实现
- `internal/server/`
  HTTP 路由与 handlers
- `internal/scanner/`
  扫描与 watcher
- `internal/metadata/`
  metadata providers
- `internal/search/`
  Bleve 搜索
- `web/`
  React + Vite 前端
- `docs/`
  产品、路线图、执行文档
- `deploy/`
  Dockerfile / compose

---

## 5. 修改代码时的具体约束

### 后端

- 优先保持资源模型清晰：`auth`、`libraries`、`content summaries/details`、`readers/files`、`metadata`、`search`、`organization`
- 新接口默认要考虑是否属于平台通用契约，而不是只供 Web 内部消费
- 需要区分 summary payload 和 detail payload，避免继续放大 search / shelf 这类页面的补请求问题
- `progress`、`bookmark`、`content identity` 的语义要稳定，修改时要考虑未来客户端兼容性
- OPDS 不只是兼容性边角料，它是未来阅读器平台的重要接口层
- 自托管场景下的路径、挂载、导入、派生资源规则要与 `docs/server-architecture.md` 保持一致
- Web 端视觉、导航、页面模板和设计参考筛选的判断要与 `docs/web-design.md` 保持一致

### 前端

- 优先减少页面级重复代码
- 新 UI 能基于共享页面骨架和原语实现时，不要继续 route 内 hardcode 一套新样式
- 如果改动影响信息架构，应遵循 `browse -> detail -> read`
- 不要继续强化“书籍/论文从列表直接跳阅读器”的旧路径
- 对当前 Web 专属状态管理、路由跳转、局部展示逻辑的假设，不要反向污染通用 API 设计
- 避免在页面里加入自我解释式文案；如果需要靠一段话说明布局意图，优先回头改结构

### 文档

- 只要产品判断、仓库边界、路线图或 backlog 发生变化，就同步修改 `docs/`
- 文档更新优先写清“为什么”，不要只写结果列表

### Checklist 需要定期维护

`docs/checklist.md` 是当前项目唯一的整体 checklist，后续 agent 必须维护它。

维护要求：

- 任何会改变功能覆盖、模块状态或多端 readiness 的工作完成后，都要同步更新 checklist
- 每一轮较大实现完成后，至少做一次 checklist 对账
- 在提交 commit 前，如果本次改动涉及产品能力变化，应检查 checklist 是否需要更新
- checklist 的粒度要尽量均匀，一行只表示一个清晰、可验证的交付项
- checklist 中每项都应带工作量估算，使用文档里定义的 `E1/E2/E3/E5/E8`

---

## 6. 验证命令

后端基础验证：

```bash
go test ./...
```

前端基础验证：

```bash
cd web
npm run build
```

前端 lint：

```bash
cd web
npm run lint
```

如果某次改动只涉及文档，可以不跑这些命令，但要在结果说明中明确指出。

---

## 7. 对 agent 的默认期望

- 先读 `docs/` 再动手
- 优先修结构问题，再加功能
- 不要把当前仓库写成 Web-only 后端
- 不要把未来独立客户端代码混进当前仓库
- 不要把整体任务状态重新散落回旧 TODO；统一维护 `docs/checklist.md`
- 如果发现任务和 `docs/core-design.md` / `docs/roadmap.md` 冲突，先更新文档再实现

---

## 8. 当前高优先级方向

按当前文档，近期重点是：

1. 统一 app shell 与设计系统
2. 稳定自托管服务端的 ingest / storage / processing 基线
3. 统一 `browse -> detail -> read` 内容路径
4. 整合 tags / shelves / metadata / bookmarks 到主路径
5. 补平台契约文档，为未来独立客户端做准备

如果任务不在这条主线上，先确认它是否真的应该进入当前阶段。
