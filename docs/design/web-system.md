---
status: normative
scope: target
owner: web
last_verified: "2026-07-10"
supersedes:
  - docs/web-design.md
---

# Web 视觉与交互系统

## 1. 文档职责

本文档定义 Web 客户端的视觉语言、页面模板、交互模式、响应式规则和无障碍基线。

本文档不定义：

- 产品边界、用户价值或能力范围；见 [产品文档](../product/)。
- Collection、Shelf、Reading Unit 等领域语义；见 [正式术语](../product/terminology.md)。
- 当前实现完成度；见 [产品 Checklist](../delivery/checklist.md)。
- Reader 的专项体验；见 [Reader 体验规范](reader-experience.md)。
- Reader 引擎与位置持久化细节；见 [Web Reader 架构](../architecture/web-reader.md)。

当设计规则与产品事实冲突时，应回到相应事实源修正文档，不在本文档复制另一套产品定义。

## 2. 设计方向

Web 端采用 `Quiet Workstation` 方向：安静、结构清楚、需要时有足够信息密度，并且适合长时间使用。

三个设计母题：

1. `Quiet`：内容优先，装饰退后，减少无意义提示和常驻控件。
2. `Structured`：导航、页面层级、对象状态和动作位置稳定可预测。
3. `Operable`：用户看得懂系统状态，也能在对象附近找到下一步动作。

避免以下方向：

- 在线书城式营销首页。
- 通用 SaaS 后台式卡片墙。
- 霓虹、玻璃拟态或大面积模糊主导的装饰界面。
- 依靠说明文解释页面结构。
- 用低对比、小字号或过细字重制造“精致感”。

## 3. 页面模板的 Web 呈现

页面家族、导航节点与角色入口由 [产品体验](../product/experience.md) 定义。Web 只负责把其中五类产品模板稳定呈现出来；Auth 使用独立工具性 shell：

| 模板 | 回答的问题 | 典型结构 |
|---|---|---|
| `Dashboard` | 我现在最值得继续什么？ | 首要行动、近期对象、简洁摘要 |
| `Browse` | 当前范围里有什么，怎样定位？ | 上下文、筛选、结果、分页或连续加载 |
| `Detail` | 这是什么，状态如何，现在能做什么？ | 对象摘要、主动作、状态与关联信息 |
| `Reader` | 怎样专注并连续地阅读？ | 共享 chrome、阅读表面、按需面板 |
| `Workbench` | 系统正在做什么，哪里需要处理？ | 状态总览、主列表、检查器与恢复动作 |

术语约束：

- `Collection / 馆藏` 是领域实体，不是页面模板。
- 展示 Collection 内容的页面使用 `Browse` 模板，不使用 “Collection page” 作为新模板名。
- `Shelf / 书架` 具有 Collection scope；界面必须保留所属 Collection 上下文。
- `Library` 只在 legacy API、代码或兼容说明中出现，不进入新的用户文案。
- Search、Shelf detail、Tag result 等都可复用 `Browse` 模板，不再各造一套页面骨架。

## 4. App Shell 与导航

### 4.1 大屏

大屏默认由四个区域组成：

- 左侧一级导航。
- 顶部紧凑工具栏。
- 中央主内容区。
- 仅在任务需要时出现的检查器、侧栏或抽屉。

规则：

- 长期导航不超过两层。
- 当前入口始终可见；Collection-scoped 页面显示当前馆藏，Dashboard、Search 和跨馆藏 Organization 聚合则让每个结果明确显示所属馆藏。
- 全局动作只承载真正跨页面的能力；页面动作留在页面内。
- 不展示没有行为的图标、状态灯、计量条或快捷键提示。

### 4.2 小屏

小屏保留相同信息架构，改用：

- 顶部 compact bar。
- 可关闭的导航抽屉。
- 单列主内容流。
- 覆盖式检查器或底部面板。

不能仅把完整桌面 sidebar 堆到正文上方。响应式变化应保留当前上下文、主动作和返回路径。

## 5. 视觉语言

### 5.1 主题

- App shell 默认使用中性偏冷的浅色工作台主题。
- 深色只作为 Reader 的可选阅读面，不支配全站。
- 视觉层级优先依靠 spacing、排版和 surface 差异，其次才是颜色与阴影。

### 5.2 Surface

Surface 最多使用三层：

1. `canvas`：页面背景。
2. `panel`：稳定分区。
3. `elevated`：抽屉、对话框、浮动检查器。

Panel 以细边框和轻微色阶区分为主。阴影只用于确实浮起的元素和短暂交互反馈。

### 5.3 语义 token

至少定义并统一消费以下 token 族：

- `canvas / panel / elevated / interactive`
- `text-primary / text-secondary / text-muted / text-inverse`
- `border / border-strong / focus-ring`
- `accent / accent-hover / accent-muted`
- `success / warning / danger / info`
- spacing、radius、shadow、type scale、motion duration

状态色只表达状态，不能替代文本、图标或结构信息。

### 5.4 排版

- UI 正文以清晰的 sans 字体为主。
- 标题可少量使用 serif 气质，但不能降低扫描效率。
- 正文默认左对齐，不使用两端对齐。
- 长文本控制在约 `40 CJK / 75 Latin` 的可读行长。
- UI 正文行高不低于 `1.5`；阅读正文由 Reader 规范单独定义。
- 关键操作和状态不依赖 12px 或更小文字。

### 5.5 色彩与对比度

- 正常文本至少满足 WCAG AA `4.5:1`。
- 大字与非文本界面元素至少满足相应 `3:1` 要求。
- 阅读正文、关键状态和主动作应使用更稳健的对比度。
- 禁止用“故意做灰”代替信息层级。

## 6. 页面模板

### 6.1 Dashboard

Dashboard 的视觉顺序应是：

1. 简短的页面定位与首要行动。
2. 最值得继续的对象。
3. 近期发生变化的对象。
4. 低优先级摘要与通往 Workbench 的入口。

继续对象和近期对象必须以真实内容对象呈现；系统运维信息不能占据首屏视觉中心。

### 6.2 Browse

Browse 由以下稳定槽位组成：

- Collection 或查询上下文。
- 结果数量与当前范围。
- 可见、可清除、可回退的筛选与排序。
- 与内容类型匹配的结果表现。
- 分页、连续加载或明确的结果结束状态。
- loading、empty、error 与 partial failure。

默认表现：

- 书籍适合封面网格。
- 漫画适合系列网格。
- 论文适合信息密度更高的列表或表格。
- Shelf 和 Tag 结果应保留所属 Collection 上下文。

### 6.3 Detail

Detail 的稳定槽位：

- 对象身份与摘要。
- 一个明确主动作和少量次动作。
- 阅读记忆或其他核心状态。
- metadata、organization、access 等分区。
- 与对象相关的结构或活动。

主动作靠近对象摘要。管理动作不得压过阅读或理解对象的任务。

### 6.4 Reader

Reader 使用独立、沉浸式页面模板，不套普通内容页 panel。它与全站保持品牌和语义连续，但允许更低噪音的 chrome。

具体主题、布局、面板、输入方式和无障碍规则见 [Reader 体验规范](reader-experience.md)。

### 6.5 Workbench

Workbench 使用比消费页面更高的信息密度，默认结构为：

- 可扫读的 summary strip。
- 稳定分区或局部导航。
- 主表格 / 列表。
- 对象检查器、失败详情和恢复动作。

状态、原因、影响和下一步必须同时可见。长流程采用分步结构，不用连续弹窗完成主任务。

## 7. 共享组件模式

### 7.1 基础原语

共享层至少提供：

- Button 与 icon button
- Input、Select、Checkbox、Search field
- Tabs、segmented control、filter chip
- Badge、status indicator、progress
- Panel、list row、table、content cover
- Drawer、dialog、inspector
- Loading、Empty、Error、Success、Processing state

页面不得通过临时 class 重新发明同类控件。

### 7.2 动作层级

- 每个区域最多一个 primary action。
- Secondary action 不与 primary 使用相同视觉重量。
- Destructive action 必须说明结果，并与普通动作拉开距离。
- 图标按钮必须有可访问名称；不可识别动作应同时显示文本。

### 7.3 筛选与工具栏

工具栏遵循：

- 左：上下文与结果摘要。
- 中：筛选、排序和视图切换。
- 右：与当前对象或结果集相关的主动作。

已应用条件必须可见、可逐项移除，并能一键重置。

## 8. 状态与反馈

主要页面必须区分：

- `loading`：正在等待什么。
- `empty-first-use`：为什么为空，如何开始。
- `empty-filtered`：哪些条件导致为空，如何清除。
- `error`：失败原因、影响范围与重试动作。
- `partial`：哪些部分可用、哪些失败。
- `processing`：任务仍在运行，如何查看进度。
- `success`：动作已完成，结果在哪里。

错误不得伪装成空结果，后台任务不得在提交后失去可见性。状态变化使用 `aria-live` 或等价机制通知辅助技术，但避免重复播报高频进度。

## 9. 响应式与输入方式

- 所有核心任务必须支持键盘、指针和触屏。
- 触控目标建议不小于 44×44 CSS px；紧凑桌面控件也要保留足够命中区。
- 表格在窄屏优先重排为分组行或允许受控横向滚动，不截断关键动作。
- hover 只能作为增强，不能承载唯一信息。
- 动画尊重 `prefers-reduced-motion`，状态变化不依赖大幅位移。

## 10. 无障碍基线

- 页面具有唯一、清楚的一级标题和合理 heading 顺序。
- 焦点样式始终可见，不以 `outline: none` 后无替代样式结束。
- Tabs、drawers、dialogs、progress 等使用正确语义和状态属性。
- 打开覆盖式界面后焦点进入其内部，关闭后回到触发控件。
- 错误与字段建立程序化关联。
- 信息不只依赖颜色、位置或图标表达。
- 图片拥有与任务匹配的替代文本；纯装饰图片从辅助技术隐藏。

## 11. 文案与视觉资产

- 标题直接说明对象或任务，不写营销口号。
- 说明文字只保留给空态、错误、危险动作和复杂状态。
- 功能图标使用一套一致的矢量语言。
- 位图只承担背景、封面、插画或其他真正的图像角色。
- 不使用 emoji、文本符号或一次性手绘图形冒充功能图标。

## 12. 设计一致性检查

- 产品内容与管理页面是否明确属于 Dashboard、Browse、Detail、Reader、Workbench 之一，Auth 是否保持独立工具性 shell？
- 是否误把 Collection 当成页面模板，或让 Shelf 脱离 Collection 上下文？
- 主对象和主动作是否一眼可见？
- loading、empty、error、partial、processing 是否被准确区分？
- 大屏、小屏、键盘和触屏是否保持同一任务结构？
- 是否复用了 token 和共享原语？
- 是否存在无行为的图标、状态或快捷键提示？
- 对比度、焦点、语义和动态通知是否达到无障碍基线？

## 13. 参考

- [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [W3C Understanding Visual Presentation](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html)
