# xrxtzz_reader 路线图

> 更新于 2026-04-22。此路线图基于当前仓库中的真实代码状态整理，而不是沿用旧的愿望清单。

---

## 1. 总体策略

项目当前最不缺的是“可以继续加的功能点”，最缺的是稳定的产品形态。

同时要明确仓库边界：

- 当前仓库负责 backend + web reference client
- 未来 iOS / Android / 电子阅读器客户端可以放在独立仓库
- 但当前仓库需要提前提供稳定的平台接口，而不是把后端做成 Web 私有实现

因此接下来的顺序应该是：

1. 先修产品结构
2. 再稳定自托管服务端的内容接入、存储与处理基线
3. 再统一页面与阅读器模型
4. 再把已有能力接入主路径
5. 最后再深化搜索、metadata 和外部接口

这和旧规划最大的不同是：

不能再把所有“还没做的东西”都视为同一种任务。

路线图也不应被当前实现反向限定。当前代码只代表“已落地的第一版”，不是目标产品边界。

---

## 2. 当前状态快照

### 已经真实存在的能力

- auth 与多用户后端
- 书籍 / 漫画 / 论文扫描
- mounted source -> library 的手动导入基线
- EPUB / PDF / TXT / 漫画阅读器
- 统一 app shell、dashboard recent additions / activity、全局搜索入口
- 书籍与论文的 `browse -> detail -> read` 基线，以及共享 immersive reader shell
- metadata refresh 服务
- shelves、tags、progress、bookmarks
- search index 与搜索页
- workbench、导入 jobs 与 OPDS baseline
- `scan_mode=auto/manual` 与 recursive watcher 基线

### 当前仍然结构性薄弱的部分

- 页面架构
- 设计系统
- detail page 策略
- 搜索结果的数据模型
- tags / shelves / bookmarks 在主路径中的接入
- admin 与 scan state 的表达能力
- 面向未来独立客户端的接口边界与文档表达
- 自托管场景下的 upload / staging / quarantine / fingerprint / processing 约定

### 最近验证过的约束

- reader chrome 现在应保持固定的顶部 / 底部轨道，避免回到上下悬浮浮层、胶囊按钮墙或把正文继续挤回 detail page 的旧结构
- EPUB 阅读器的稳定性不能靠“自己算页”：需要用 fetched archive buffer 打开、等待非零 viewport 再 mount、翻页走 `rendition.next()/prev()`、reflow 跟随最新 relocated CFI
- 上述 reader 约束已经开始通过单测固化，而不是只依赖人工回忆上次怎么修过

---

## 3. 里程碑

### M0. 计划重置

#### 目标

建立一套与当前代码一致、能指导后续重构的规划基线。

#### 交付物

- 重写 `docs/todo.md`
- 新增 `docs/core-design.md`
- 新增 `docs/roadmap.md`
- 新增 `docs/README.md`
- 新增 `docs/platform-contract.md`
- 新增 `docs/interface-schema.md`
- 新增 `docs/server-architecture.md`

#### 退出条件

- 计划能准确反映当前实现
- 优先级明确
- 后续工作可以按 track 和 milestone 推进

---

### M1. 产品骨架与设计系统

#### 目标

把当前这套“能跑的页面集合”收敛成一个一致的应用外壳。

#### 范围

- app shell 重做
- semantic tokens
- page primitives
- 共享异步状态
- 响应式规范

#### 关键任务

- 重做 `Layout`
- 把视觉 token 集中到全局样式层
- 抽取共享页面骨架
- 统一常用控件
- 清理 route 内部重复布局和样式

#### 当前进度

- 统一 app shell、dashboard、collection/detail 模板和全局搜索入口已经完成第一版
- 最近一轮 ReaderShell 收口也进一步把阅读器从普通页面模板里剥离出来，开始形成稳定的 reader chrome

#### 退出条件

- 所有主路由使用统一 shell 与状态规范
- 大量重复的 Tailwind-heavy 页面结构被真正削减
- 阅读器之外的 UI 拥有明确层次

---

### M2. 服务端内容接入与存储基线

#### 目标

把“用户自备内容如何进入系统、如何被处理、如何在 Docker / 自托管环境中被消费”从隐式实现提升为稳定架构。

#### 范围

- 内容来源模型
- Docker / 本地部署挂载约定
- app-managed data root 设计
- upload / import / scan intake pipeline
- 基础 job state

#### 关键任务

- 明确平台不提供内容，所有内容都来自用户挂载或上传
- 定义 library roots、staging、derived、search、db、quarantine 的目录 contract
- 约定 library path 使用 container-visible 路径，而不是宿主机随意路径
- 约定数据库中的内容定位使用 `library + relative path + fingerprint`
- 为 scan / upload / import / processing 建立统一 job flow

#### 当前进度

- runtime root、media roots、library path 校验已落地
- server-side manual import 已有第一版闭环
- `scan_mode=auto/manual` 和 recursive watcher 已落地为 ingest 基线的一部分
- Workbench single-file upload + `staging/uploads` 已补第一版闭环
- upload quarantine / retryability 与 file-based fingerprint conflict 已补第一版闭环
- manual import retry、manga series directory fingerprint 和 dedicated quarantine browser 已补进来
- processing v1 已补上 `thumbnail` / `text_extract` job、`derived/text` / managed thumbnails，以及 scan 后的自动派生补任务
- metadata 现在已有 library 级 metadata downloader / image fetcher 配置，书籍 / 漫画的远端 cover 也会下载到 managed thumbnail 路径
- 但 cancel、processing 的更细粒度控制、派生资源清理策略和更完整批量 ingest 仍未完成

#### 退出条件

- 自托管部署和 Docker 挂载约定可以被文档准确描述
- 内容接入和处理不再依赖读代码猜路径
- 服务端具备清晰的一阶 ingest / storage 语义

---

### M3. 内容主路径统一

#### 目标

为书籍、漫画、论文建立统一的 `browse -> detail -> read` 模型。

#### 范围

- 新增 `BookDetail`
- 新增 `PaperDetail`
- 重构 `MangaDetail`
- 建立统一 quick-action 模型
- 重做首页 / dashboard 入口

#### 关键任务

- 定义 summary 与 detail 的数据边界
- 建立可复用 detail page template
- 把“列表直接跳阅读器”的路径调整到更合理的详情层
- 稳定 continue-reading 与 organization 动作的位置

#### 退出条件

- 三类内容都有清晰的详情层
- 首页能指向真实任务，而不是只列书库入口
- 用户可以从自然位置完成组织动作，而不是到处找入口

---

### M4. 阅读器系统统一

#### 目标

保留各格式独立渲染能力，但让阅读体验属于同一个产品。

#### 范围

- 统一 reader chrome
- 书签能力接入
- 共享面板行为
- 一致的进度控制
- 更清晰的返回路径

#### 关键任务

- 定义统一 reader toolbar contract
- 把 bookmarks 接入支持的阅读器
- 对齐 EPUB / PDF / TXT / 漫画阅读器的核心动作
- 校验窄屏和键盘场景

#### 当前进度

- 书籍 EPUB/PDF/TXT 与论文 PDF 已进入共享 reader shell，detail 与 read 已解耦
- reader chrome 已收口到固定的顶部 / 底部轨道 + 左右按需边栏，PDF 与 TXT 的进度、书签和设置已较稳定；论文 PDF 已开始使用 PDF outline 作为左侧目录导航
- EPUB 这条目前已修过 archive open、非零 viewport mount、`next()/prev()` 翻页、“reflow 追最新 CFI”、iframe 键盘转发和 reader shell 焦点回收这几类核心问题，并补了回归测试
- EPUB / TXT 已支持在衬线和黑体阅读字体栈之间切换，避免把长文本阅读字体硬写死在单一系统字体上
- 剩余主要是 reader 交互打磨、paper/manga 的完整验收，以及 EPUB 刷新链路的持续稳定性验证

#### 退出条件

- 阅读器共享可识别的交互模型
- 书签和进度能力在阅读时可稳定访问
- 阅读与浏览上下文之间的跳转是可预期的

---

### M5. 搜索与组织能力重构

#### 目标

让 search、tags、shelves 成为一等发现工具，而不是附属页面。

#### 范围

- 搜索结果重做
- typed result cards
- tag-based browsing
- shelf actions 接入内容页
- 更丰富的 shelf detail 展示

#### 关键任务

- 降低搜索结果依赖 N 次详情补请求的问题
- 在 browse / detail 场景下真正露出 tags
- 允许从内容页直接管理 shelf membership
- 在 shelf / search 卡片里展示进度和关键 metadata

#### 退出条件

- 搜索结果在打开前就足够有信息量
- 标签和书架进入主信息架构
- 组织动作不再只存在于孤立页面

---

### M6. 管理、扫描与导入链路

#### 目标

把 admin 从原始 CRUD 界面升级为运维工作台。

#### 范围

- admin workspace 重做
- scan state 可见化
- job state 基础模型
- ingest / upload / import / processing 观测面

#### 关键任务

- 展示扫描状态和时间戳
- 提升创建 / 删除 / 更新动作反馈
- 建立后台任务模型和失败反馈
- 展示上传 / 导入 / processing 的进度与结果
- 提供路径校验、挂载检查、隔离区入口

#### 当前进度

- workbench 已能表达 mounted roots、library config、manual import、single-file upload 和 jobs，并开始显示 job stage / progress / source / target 运行态
- 它现在也能显示 quarantine path、dedicated quarantine browser，并对 retryable failed jobs 提供 retry
- processing jobs 现在已和 ingest jobs 分开展示，覆盖 `thumbnail` / `text_extract` 的 source / target、stage / progress 和 retry
- 但它还不是完整运维工作台：cancel、派生资源清理策略、job 历史摘要和更细粒度的 batch ingest 观测仍未接入

#### 退出条件

- 管理员能看到系统正在做什么
- scan 与 metadata 动作具备明确状态
- upload / import / processing 进入可运维 job flow

---

### M7. 多端接入准备

#### 目标

在不把原生客户端代码塞进当前仓库的前提下，让这个仓库成为未来多端产品的稳定平台底座。

#### 范围

- auth / progress / bookmark / search 契约整理
- API summary / detail 边界稳定化
- OPDS 扩展方向明确
- client-facing 文档补齐

#### 关键任务

- 梳理 Web 专属假设与平台通用契约的边界
- 文档化 auth、progress、bookmark、content identity 的语义
- 产出并维护 `docs/platform-contract.md`
- 产出并维护 `docs/interface-schema.md`
- 让未来 iOS / Android / 阅读器客户端不必通过读 Web 代码猜接口
- 明确 OPDS 与自定义 API 在客户端生态中的分工

#### 退出条件

- 当前仓库可以被描述为“后端平台 + Web 参考实现”
- 独立仓库中的客户端可以基于文档和稳定接口启动开发
- 关键资源模型不再只对当前 Web 页面成立

---

### M8. Metadata 与 Search 深化

#### 目标

在产品结构稳定后，再提升发现质量和 metadata 能力。

#### 范围

- 全文提取
- 更丰富的索引
- metadata lock / provenance UX
- 排序与搜索质量优化

#### 关键任务

- 为 EPUB / TXT / PDF 做文本提取
- 补齐跨内容类型筛选能力
- 增强 metadata 状态表达与刷新反馈
- 优化 search relevance 和结果 payload

#### 退出条件

- 搜索不仅能按标题工作
- metadata 工作流更可信、更可解释；provider 失败、限流和无匹配需要作为结构化状态进入 jobs / detail / workbench，而不是只在日志里消失
- UI 能表达数据来源及变化方式

---

### M9. 外部接口与整体打磨

#### 目标

在核心产品形态稳定后，再处理生态边缘和文档完善。

#### 范围

- OPDS 扩展
- 文档补完
- 部署体验优化
- 性能收尾

#### 关键任务

- 扩展 OPDS 浏览与搜索
- 补写 README 与 API 文档
- 回看 Docker / 部署体验
- 处理 bundle 与重请求热点

#### 退出条件

- 外部客户端可以浏览的不再只是扁平目录
- 开发者和运维能快速理解项目结构与启动方式
- 性能优化针对真实瓶颈，而不是凭感觉调

---

## 4. 明确不在近期主线上的方向

- 在当前仓库内直接编写原生 iOS app
- 在当前仓库内直接编写原生 Android app
- 离线优先同步体系
- 在主路径稳定前就铺开复杂格式转换管线
- 绕开设计系统和页面重构直接扩展新功能面

这些方向不是无价值，而是不应该和当前重构阶段争抢优先级。未来独立仓库中的客户端实现应建立在当前仓库平台契约稳定之后。

---

## 5. 排序规则

以后每加一个用户可见功能前，先问三个问题：

1. 它是否符合统一产品模型
2. 它是否进入主信息架构
3. 它是否可以基于共享原语实现，而不是再写一页 one-off 代码

如果答案是否定的，它就应该留在 backlog，而不是插进当前 milestone。
