# xrxtzz_reader TODO

> 审计基线：2026-04-20
>
> 这份文件是当前重构阶段的执行清单，不再承担“愿景文档”和“功能流水账”两种职责。
>
> 参考文档：
>
> - `core-design.md`：产品核心设计与目标架构
> - `roadmap.md`：阶段路线图、范围与退出条件
> - `platform-contract.md`：平台领域模型与能力面
> - `interface-schema.md`：目标 payload / schema 草稿
> - `server-architecture.md`：自托管服务端的存储、挂载、处理链路

---

## 当前判断

项目已经具备可用的后端和 Web 前端，但产品层仍然是松散的：

- 页面模板不统一，重复实现很多
- 书籍和论文缺少完整的详情层
- 标签、书架、元数据、书签都做了，但没有整合成一套主路径
- 阅读器能力不少，但像四个独立工具，不像一个系统
- 管理、搜索、书库页面都更像“能工作”，还不是“设计完成”
- “当前仓库只维护 backend + web，但未来产品会有独立客户端” 这层边界还没有在文档和任务里写清楚
- 当前实现还不完整，不能把现有返回结构直接当成最终产品契约
- 自托管前提下的内容接入、存储、挂载、处理链路还没有被稳定定义

当前阶段的目标应该是提升一致性，而不是继续平铺新功能。

---

## Now

### P0. 设计系统与应用骨架

- [ ] 在 `web/src/index.css` 中建立语义化 design tokens
- [ ] 把到处散落的灰蓝色 Tailwind 类簇收敛成 token 驱动的模式
- [ ] 重做 `Layout`，把它从顶栏升级为真正的 app shell
- [ ] 建立共享页面原语：`PageContainer`、`PageHeader`、`SectionCard`、`FilterBar`、`ToolbarGroup`、`EmptyState`、`ErrorState`、`LoadingState`
- [ ] 建立共享浮层原语：`Modal`、`Drawer`、`ConfirmDialog`、`SidePanel`
- [ ] 统一按钮、输入框、下拉、徽标、标签页、表格样式
- [ ] 为所有路由统一加载态、空态、错误态规范
- [ ] 明确 shell、列表、表格、阅读器侧栏的响应式规则

### P0. 前端结构整理

- [ ] 把页面里的数据获取逻辑拆到领域 hooks 或 view-model helpers
- [ ] 抽离 `BookLibrary`、`MangaLibrary`、`PaperLibrary` 中重复的筛选、分页、刷新逻辑
- [ ] 统一 route 级数据加载模式
- [ ] 把展示组件和 API 编排逻辑拆开
- [ ] 规范 summary payload 与 detail payload 的前后端类型边界
- [ ] 系统性清理页面里重复的大段 Tailwind 样式字符串

### P0. 仓库边界与平台契约

- [ ] 在设计和文档中明确：当前仓库 = backend + web reference client
- [ ] 在设计和文档中明确：未来 iOS / Android / 阅读器客户端可以独立仓库推进
- [ ] 清理“只为当前 Web 页面成立”的接口和资源命名假设
- [ ] 明确哪些能力属于平台契约，哪些能力属于 Web 专属实现

### P0. 自托管内容接入与存储模型

- [ ] 在设计和文档中明确：平台只管理用户自备内容，不提供电子阅读材料资源
- [ ] 新增并维护服务端架构文档，写清楚 storage / mount / ingest / processing contract
- [ ] 约定 app-managed data root 与 user-provided library roots 的职责边界
- [ ] 约定 Docker / 本地部署下 library path 必须是 container-visible 路径
- [ ] 约定数据库里的内容定位优先使用 `library_id + relative_path + file fingerprint`
- [ ] 定义 upload / scan / manual import 的统一 intake pipeline
- [ ] 定义 staging、derived、quarantine、search、db 的目录职责
- [ ] 定义重复内容、冲突、失败重试、隔离区的基础策略

### P1. 内容信息架构

- [ ] 明确统一内容模型：`summary -> detail -> read`
- [ ] 新增 `BookDetail`，不要再让书籍从列表直接跳阅读器
- [ ] 新增 `PaperDetail`，不要再让论文从列表直接跳阅读器
- [ ] 保留 `MangaDetail`，但重构到同一套 detail 模板家族
- [ ] 定义统一 detail layout：hero、meta、actions、related、progress panels
- [ ] 明确哪些动作属于列表卡片、详情页、阅读器
- [ ] 建立跨内容统一动作模型：阅读、继续阅读、编辑元数据、标签、加入书架、下载

### P1. 书库浏览重做

- [ ] 把 `Home` 从“书库入口页”升级为 dashboard
- [ ] 统一三类书库页面的结构骨架，同时保留各自表现形式
- [ ] 建立可复用的筛选栏，并显式显示已应用筛选
- [ ] 为书籍、漫画、论文补齐排序能力
- [ ] 补充结果数、分页状态、重置筛选入口
- [ ] 区分空书库、无搜索结果、无权限三类空态
- [ ] 在列表和详情页中更稳定地展示阅读进度

### P1. 阅读器体验统一

- [ ] 定义统一 reader shell：标题、返回、进度、下载、工具动作
- [ ] 把 `BookmarkPanel` 真正接入支持的阅读器
- [ ] 定义阅读时标签和书架操作应该出现在什么位置
- [ ] 统一 reader -> detail -> library 的返回路径
- [ ] 为所有阅读器补齐持续可见的进度反馈
- [ ] 让阅读器工具栏在窄屏和键盘场景下都可用
- [ ] 收敛 EPUB、PDF、TXT、漫画阅读器重复的 toolbar 逻辑

### P1. 搜索与组织能力接入主路径

- [ ] 让标签成为一等浏览工具，而不是隐藏在编辑器里
- [ ] 在卡片和详情页中提供加入/移出书架动作
- [ ] 把搜索结果重构成带元信息的 typed cards
- [ ] 减少搜索结果页对单个详情接口的扇出请求
- [ ] 从 app shell 暴露最近搜索或常用入口
- [ ] 提升书架详情页的信息密度，至少展示摘要和进度

### P1. 管理与运维基础

- [ ] 把 `Admin` 从“原始 tab 切换页”重构为运维工作台
- [ ] 增加书库扫描状态、最近扫描时间、失败反馈
- [ ] 更清楚地展示书库配置，包括 `scan_mode` 和路径校验
- [ ] 给创建、更新、删除操作补充明确反馈
- [ ] 为上传 / 导入 / metadata / processing 任务提供统一运维面板
- [ ] 展示挂载可用性、目录校验、失败文件和隔离区入口

---

## Next

### P2. 元数据与搜索质量

- [ ] 为书籍补齐标签筛选的前后端闭环
- [ ] 把论文作者筛选 UI 接上已有后端能力
- [ ] 明确漫画列表到底是分页还是故意不分页
- [ ] 为 EPUB 和 TXT 建立全文提取与索引
- [ ] 为 PDF 建立文本提取与索引
- [ ] 提升搜索排序字段和结果摘要
- [ ] 在 UI 中补齐 metadata provenance 和手动锁定控制
- [ ] 增加元数据刷新成功/失败反馈，必要时加入刷新记录

### P2. 内容建模与 API 整理

- [ ] 引入明确的 summary DTO，减少列表场景过取数
- [ ] 只在真正需要时提供 detail endpoints
- [ ] 统一 books、manga、papers、search 的分页协议
- [ ] 重整前端的跨类型链接生成与内容跳转辅助
- [ ] 为内容编辑与组织动作补齐更稳的授权和错误边界
- [ ] 梳理 auth / progress / bookmark / content identity 的平台中立语义
- [x] 新增 `docs/platform-contract.md`，沉淀面向未来独立客户端的领域模型 / 能力面 / 平台契约草稿
- [x] 新增 `docs/interface-schema.md`，沉淀目标 payload / envelope / interface schema 草稿
- [ ] 把 Web 本地实现细节从通用接口约定中剥离出去

### P2. 扫描与导入链路

- [ ] 为扫描、元数据、缩略图、全文提取引入后台任务模型
- [ ] 不再只做 fire-and-forget，要有任务状态落库
- [ ] 落地 Web 端上传 / 导入流程
- [ ] 补齐重扫后的重复内容与冲突处理策略
- [ ] 优化 watcher 对嵌套目录和短时间频繁更新的处理
- [ ] 建立派生资源重建与垃圾回收策略

### P2. 视觉打磨与性能

- [ ] 对前端做分包，降低当前单大包体积
- [ ] 为卡片、表格、详情页补齐 skeleton states
- [ ] 为封面和漫画图片流建立缩略图或缓存策略
- [ ] 优化搜索页和书架页当前的多次补请求问题
- [ ] 排查阅读器渲染与大库列表性能瓶颈

### P2. 文档与开发体验

- [ ] 增加真正可用的 `README.md`
- [ ] 增加 API 文档或 OpenAPI 草稿
- [ ] 补充书籍、漫画、论文的扫描约定文档
- [x] 新增 `docs/server-architecture.md`，沉淀自托管服务端的 storage / mount / ingest / processing 设计
- [ ] 补充 metadata provider 行为和限流说明
- [x] 增加客户端接入文档，说明 Web / 原生客户端 / 阅读器平台的对接边界

---

## Later

### P3. 外部接口与生态边缘

- [ ] 将 OPDS 从基础目录扩展到可用形态
- [ ] 增加 OPDS 搜索
- [ ] 增加按书库、作者、标签导航的 OPDS 目录
- [ ] 验证 KOReader 等 OPDS 客户端兼容性
- [ ] 如有必要，补充书架、标签、进度的导入导出能力
- [ ] 明确未来独立仓库中的 iOS / Android / 阅读器客户端能力矩阵

### P3. 格式与处理能力扩展

- [ ] 提升 EPUB 元数据提取质量
- [ ] 增加 PDF 封面生成管线
- [ ] 明确 MOBI 是继续只下载，还是进入转换链路
- [ ] 增加 TXT 编码检测与规范化
- [ ] 建立缩略图生成与失效规则

### P3. 更深层产品能力

- [ ] 在 app shell 和首页中加入 continue reading 模块
- [ ] 增加阅读历史视图
- [ ] 只有在 metadata 质量足够后，再考虑推荐和相关内容
- [ ] 只有在单用户/admin 流程稳定后，再考虑协作或共享书库能力

---

## 明确延后

这些方向现在不是主线，不应该干扰当前重构阶段：

- [ ] 在当前仓库内维护原生 iOS app 代码
- [ ] 在当前仓库内维护原生 Android app 代码
- [ ] 把所有客户端代码强行塞进一个 monorepo
- [ ] 面向移动端的离线优先同步体系
- [ ] 插件生态或自动化市场
- [ ] 在信息架构稳定前继续堆新功能面

---

## 本轮重构的完成定义

- [ ] 应用拥有一致的 shell 与页面系统
- [ ] 书籍、漫画、论文都走通统一的 `browse -> detail -> read`
- [ ] 标签、书架、元数据、书签进入主路径
- [ ] 阅读器体验像一个产品，而不是四套分散工具
- [ ] 管理与扫描流程能清楚表达系统状态
- [ ] 后续功能开发不需要每次重新发明页面结构
- [ ] 当前仓库被清楚定义为“后端平台 + Web reference client”，不会阻塞未来独立客户端
- [ ] 自托管内容接入、处理和存储布局有稳定约定，不再只存在于代码细节里
