---
status: normative
scope: navigation
owner: project
last_verified: "2026-07-10"
supersedes: []
---

# xrxtzz_reader 文档中心

本目录采用“每类事实只有一个所有者”的结构。文档之间不存在可以互相覆盖的全局优先级；遇到冲突时，应修改非事实源文档，让它引用对应事实源，而不是在多处复制同一结论。

## 推荐阅读顺序

1. [正式术语](product/terminology.md)
2. [产品定义](product/definition.md)
3. [产品体验与核心旅程](product/experience.md)
4. 与任务相关的契约、架构或设计文档
5. [产品 Checklist](delivery/checklist.md)
6. [Roadmap](delivery/roadmap.md)
7. 必要时查看 QA 证据

## 事实源索引

| 要回答的问题 | 唯一事实源 |
|---|---|
| 产品是什么、服务谁、明确不做什么 | [product/definition.md](product/definition.md) |
| Collection、Shelf、Reading Unit 等词是什么意思 | [product/terminology.md](product/terminology.md) |
| 用户怎样完成任务，Web 如何组织入口 | [product/experience.md](product/experience.md) |
| 目标产品需要哪些完整能力 | [product/capabilities.md](product/capabilities.md) |
| 领域对象、关系与不变量 | [contracts/domain-model.md](contracts/domain-model.md) |
| 跨设备进度、书签、标注和同步语义 | [contracts/reading-memory.md](contracts/reading-memory.md) |
| HTTP payload、envelope 与资源 schema | [contracts/api-schema.md](contracts/api-schema.md) |
| 为什么代码和 v1 API 仍使用 Library | [contracts/legacy-compatibility.md](contracts/legacy-compatibility.md) |
| 服务端目录、挂载、配置与资源访问 | [architecture/server-runtime.md](architecture/server-runtime.md) |
| Scan、Upload、Import、Processing 与 Job 生命周期 | [architecture/ingestion-processing.md](architecture/ingestion-processing.md) |
| Web Reader 的引擎与工程约束 | [architecture/web-reader.md](architecture/web-reader.md) |
| Web 视觉系统、页面模板和响应式规则 | [design/web-system.md](design/web-system.md) |
| Reader 的产品级交互与无障碍要求 | [design/reader-experience.md](design/reader-experience.md) |
| 当前到底实现到哪里 | [delivery/checklist.md](delivery/checklist.md) |
| 接下来先做什么 | [delivery/roadmap.md](delivery/roadmap.md) |
| 用户故事与验收标准 | [delivery/qa/user-stories.md](delivery/qa/user-stories.md) |
| 最近实际运行了哪些验证、结果如何 | [delivery/qa/verification-log.md](delivery/qa/verification-log.md) |
| 为什么采用 Collection / 馆藏 | [decisions/0001-collection-terminology.md](decisions/0001-collection-terminology.md) |
| 为什么把 Reading Memory 提升为核心域 | [decisions/0002-reading-memory-as-core-domain.md](decisions/0002-reading-memory-as-core-domain.md) |

## 目录结构

```text
docs/
├── README.md
├── CONTRIBUTING.md
├── product/
│   ├── definition.md
│   ├── terminology.md
│   ├── experience.md
│   └── capabilities.md
├── contracts/
│   ├── domain-model.md
│   ├── api-schema.md
│   ├── reading-memory.md
│   └── legacy-compatibility.md
├── architecture/
│   ├── server-runtime.md
│   ├── ingestion-processing.md
│   └── web-reader.md
├── design/
│   ├── web-system.md
│   └── reader-experience.md
├── delivery/
│   ├── roadmap.md
│   ├── checklist.md
│   └── qa/
│       ├── user-stories.md
│       └── verification-log.md
└── decisions/
    ├── 0001-collection-terminology.md
    └── 0002-reading-memory-as-core-domain.md
```

## 当前核心术语决定

- `Collection / 馆藏` 是正式产品与领域概念。
- 当前代码、数据库和 v1 API 中的 `Library` 是同一实体的 legacy 名称，不是另一个产品对象。
- `CollectionSource` 是持久化来源配置；`scan | watcher | upload | manual_import` 是单次接入的 `IntakeChannel`。
- `Shelf / 书架` 是 `user + collection` 范围内的有序内容子集，只能包含所属馆藏中的内容。
- `Tag / 标签` 必须处于单一 Collection context，并区分 `personal` 与 `collection_shared`。
- 页面模板使用 `Browse`，不再使用会与领域实体混淆的 `Collection page`。
- Reading Memory 包括进度、位置、书签、高亮、笔记、PDF 批注、活动历史以及跨设备同步语义。

具体定义见 [正式术语](product/terminology.md) 和 [领域模型](contracts/domain-model.md)。

## 维护规则

- 规范文档描述目标和约束，不记录易过期的实现快照。
- 功能状态只在 Checklist 中维护。
- 阶段顺序只在 Roadmap 中维护。
- 测试运行结果只写入 Verification Log。
- 重大术语或架构取舍用 ADR 记录原因。
- 不再创建新的综合型 `core-design`、`todo` 或“功能总表”文档。
- 新增或修改文档前先阅读 [文档协作规范](CONTRIBUTING.md)。
