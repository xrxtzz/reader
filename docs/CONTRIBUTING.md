---
status: normative
scope: documentation-governance
owner: project
last_verified: "2026-07-10"
supersedes: []
---

# 文档协作规范

## 1. 基本原则

每类事实只能有一个正式所有者。其他文档可以摘要和链接，但不得复制一套独立定义、状态或优先级。

文档修改应先回答三个问题：

1. 这次改变的是目标、契约、实现状态、优先级还是验证证据？
2. 对应事实源是哪一份文档？
3. 其他文档是否只需要更新链接或一句摘要？

## 2. Front matter

除历史外部材料外，仓库内 Markdown 文档必须使用以下 front matter：

```yaml
---
status: normative | draft | tracker | evidence | archive | proposed | accepted | superseded
scope: target | implementation | navigation | documentation-governance | decision | evidence
owner: product | platform | server | web | delivery | quality | project
last_verified: "YYYY-MM-DD"
supersedes: []
---
```

含义：

- `normative`：当前正式约束。
- `draft`：方向性草案，不能被实现当作已承诺契约。
- `tracker`：持续更新的状态或计划。
- `evidence`：测试和审计证据。
- `archive`：只保留历史，不代表当前事实。
- `proposed | accepted | superseded`：仅供 ADR 使用，分别表示提议中、已接受和已被后续决策取代。

## 3. 内容边界

### Product

只定义用户、价值、术语、体验和目标能力，不写“当前已经实现”。Terminology 可以标明 legacy alias 与 canonical term 的关系，但不维护实现完成度。

### Contracts

只定义稳定对象、传输语义和兼容边界，不复制 Roadmap 或实现完成度；Current v1 事实只在 [Legacy Compatibility](contracts/legacy-compatibility.md) 维护。

### Architecture

只定义运行时、处理链路和工程约束。具体功能是否完成由 Checklist 判断。

### Design

只定义视觉、交互、页面模板和无障碍要求。Reader 引擎实现细节放到 Architecture。

### Delivery

- Checklist：唯一功能覆盖状态。
- Roadmap：唯一阶段顺序。
- User Stories：验收标准。
- Verification Log：实际运行证据。

Contracts、Architecture 与 Design 可以维护 contract test、测试矩阵或规范一致性检查，但不得另建一套端到端用户验收状态。

### Decisions

ADR 只记录重要选择的背景、决定和后果，不替代当前规范。

## 4. 术语约束

- 正式产品概念使用 `Collection / 馆藏`。
- `Library` 只用于现有代码、数据库、v1 API 和兼容说明。
- 新产品文案、新领域对象和新公共契约不得继续创建 `Library*` 名称。
- `Shelf / 书架` 必须具有 Collection scope 和用户所有权。
- `Tag / 标签` 必须具有 Collection context，并区分 `personal | collection_shared`。
- `Source / 来源` 不是 Collection，也不是 Shelf。
- 页面模板使用 `Browse`，不使用 `Collection page`。
- `Bookmark.note` 不能被描述为完整 Annotation 或 TextNote 模型。

## 5. 变更路由

| 变更类型 | 必须更新 |
|---|---|
| 产品边界、用户、非目标 | [product/definition.md](product/definition.md) |
| 正式术语 | [product/terminology.md](product/terminology.md)，重大变化增加 ADR |
| 信息架构或用户旅程 | [product/experience.md](product/experience.md) |
| 目标能力范围 | [product/capabilities.md](product/capabilities.md) |
| 领域对象和关系 | [contracts/domain-model.md](contracts/domain-model.md) |
| 进度、书签、批注、同步 | [contracts/reading-memory.md](contracts/reading-memory.md) |
| Payload、endpoint、envelope | [contracts/api-schema.md](contracts/api-schema.md) |
| v1 Library 兼容行为 | [contracts/legacy-compatibility.md](contracts/legacy-compatibility.md) |
| 路径、挂载、配置 | [architecture/server-runtime.md](architecture/server-runtime.md) |
| Scan、Upload、Import、Processing | [architecture/ingestion-processing.md](architecture/ingestion-processing.md) |
| Reader 引擎约束 | [architecture/web-reader.md](architecture/web-reader.md) |
| Web 视觉实现、组件或布局模式 | [design/web-system.md](design/web-system.md) |
| Reader 交互 | [design/reader-experience.md](design/reader-experience.md) |
| 功能覆盖变化 | [delivery/checklist.md](delivery/checklist.md) |
| 优先级变化 | [delivery/roadmap.md](delivery/roadmap.md) |
| 验收标准或测试证据 | `delivery/qa/*` |

## 6. 链接与命名

- 文档内部使用相对 Markdown 链接。
- 文件名使用小写 kebab-case。
- 不为已删除的旧规范保留 redirect stub；仓库内引用应一次性更新。
- 历史文件名、旧截图名和代码符号不做无意义的批量替换。
- `Open Library` provider 等专有名词不受 Collection 术语迁移影响。

## 7. 提交前核对

- 是否修改了正确的事实源？
- 是否在其他文档复制了同一份状态或优先级？
- 是否错误地把目标能力写成已实现？
- 是否仍把 Library 当作新的正式产品概念？
- Shelf 是否明确具有 Collection scope？
- Checklist 是否需要更新？
- Roadmap 是否真的发生了排序变化？
- 所有相对链接是否存在？
