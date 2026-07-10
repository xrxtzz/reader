---
status: normative
scope: implementation
owner: web
last_verified: "2026-07-10"
supersedes: []
---

# Web Reader 架构与工程约束

## 1. 文档职责

本文档定义 Web Reader 的组件边界、引擎适配、位置模型、持久化、PDF layers、焦点与输入事件、生命周期和测试约束。

本文档不定义产品旅程或视觉样式：

- 产品级阅读交互见 [Reader 体验规范](../design/reader-experience.md)。
- 跨设备进度、书签、标注与冲突语义见 [Reading Memory 契约](../contracts/reading-memory.md)。
- HTTP payload 见 [API Schema](../contracts/api-schema.md)。
- legacy `Library` 与 v1 兼容边界见 [Legacy Compatibility](../contracts/legacy-compatibility.md)。

实现完成度只由 Checklist 记录，本文档描述目标工程约束。

## 2. 分层

Web Reader 分为六层：

1. `ReaderRoute`：加载对象、能力和 Reading Memory，选择格式 adapter。
2. `ReaderShell`：共享 top / stage / bottom 结构、面板与输入委派。
3. `ReaderAdapter`：把统一导航、位置和设置映射到格式引擎。
4. `RenderSurface`：EPUB、PDF、TXT、Manga 的渲染表面。
5. `ReadingMemoryClient`：读取、合并和持久化 progress、bookmark、annotation。
6. `FileAccessClient`：获得受权文件流与派生资源，不向 UI 泄漏存储路径。

Route 不直接操作引擎内部对象；Shell 不理解 CFI、PDF viewport 或漫画页路径；Adapter 不决定产品文案和布局。

Adapter 至少提供以下能力：

```ts
interface ReaderAdapter<Position, Settings> {
  mount(target: HTMLElement): Promise<void>
  restore(position?: Position): Promise<void>
  getPosition(): Position | null
  previous(): Promise<void>
  next(): Promise<void>
  applySettings(settings: Settings): Promise<void>
  subscribe(listener: (event: ReaderEvent<Position>) => void): () => void
  destroy(): Promise<void> | void
}
```

不支持的动作通过 capability 明确关闭，不用空函数或永远可点的按钮伪装。

## 3. 统一位置 envelope

Web Reader 不再定义第二套可持久化位置类型。Adapter 直接消费和产生 [API Schema](../contracts/api-schema.md) 的 `ReadingLocator`，并遵守 [Reading Memory 契约](../contracts/reading-memory.md)的定位与同步语义：

```ts
type ReaderPosition = ReadingLocator
```

因此所有持久化位置都必须包含：

- `schema_version`
- `content_revision_id`
- `kind`
- 对应正式 locator 的字段

正式类型分别是 `EpubLocator`、`PdfLocator`、`TextLocator` 和 `MangaPageLocator`。PDF 使用结构化 `point / rect / quad_points`，TXT 使用 `text_offset / char_offset / quote`；客户端不得另写 `version`、`text_anchor`、平铺 `x/y` 等私有变体。

阅读模式、面板开关和临时缩放属于 `ReaderViewState`，不是 ReadingLocator：

```ts
interface ReaderViewState {
  manga_mode?: 'paged' | 'strip'
  pdf_zoom?: number
  active_panel?: 'contents' | 'bookmarks' | 'annotations' | 'settings'
}
```

约束：

- 位置是领域数据，不是某个 React 组件的临时 state 结构。
- 解析器接受明确记录的 legacy position，序列化器只写当前版本。
- Adapter 在写入前附带当前 ReadingUnit 的 `content_revision_id`，不能假设同一内容 ID 永远对应同一文件版本。
- 无效位置回退到安全起点并记录诊断，不能让 Reader 崩溃。
- 百分比是辅助摘要，不代替可恢复的 canonical position。
- Annotation target 使用比 progress 更精确的 selector，不把百分比当标注锚点。

## 4. EPUB Adapter

### 4.1 打开与挂载

- 优先取得完整 EPUB archive buffer 后交给引擎，避免内部相对资源依赖浏览器 URL 解析。
- 阅读 stage 获得非零像素宽高后才能 mount 引擎。
- mount、book ready、navigation ready 和首次 display 是不同阶段，必须分别处理取消与错误。
- 组件卸载或资源变化时销毁 rendition、book、observer、iframe listener 与未完成任务。

### 4.2 CFI 与恢复

- EPUB canonical position 使用 `epub_cfi`。
- `relocated` 事件是位置更新事实源；保存 `start.cfi`，并附带 href、location、percentage 作为摘要或回退线索。
- 首次恢复优先 display 已验证 CFI；CFI 无效时依次回退 href、起点，并保留可诊断错误。
- 不根据 DOM 索引、可见文字或推算页码生成替代 CFI。

### 4.3 翻页与 reflow

- 翻页必须委托给引擎的 `next()` / `prev()`，不能自行计算 target CFI 或位置跨度。
- 字号、字体、分栏、viewport 或方向变化触发 reflow 时，以最近一次 relocated CFI 为恢复目标。
- 初始 CFI 只用于首次 display，不能在后续设置变化时反复覆盖当前阅读位置。
- 分栏判定以有效宽度和每栏最小宽度为主，宽高比只作辅助；用户显式选择优先于自动策略。
- 引擎尚未报告边界时，导航能力使用 unknown 状态，不永久宣称前后都可用。

### 4.4 iframe 输入桥

EPUB 内容位于 iframe 时，不能假设键盘、焦点和 pointer 事件自然进入外层 Shell：

- 为每个 contents document 注册受控的 keydown bridge。
- 只转发 Reader 认可的快捷键，并保留修饰键与 `defaultPrevented`。
- 输入框、链接、按钮、可编辑内容和选区操作不得被外层快捷键劫持。
- 内容区发生非交互点击后，可把 Reader 级焦点回收到可见 Shell；不能依赖隐藏 focus sink。
- iframe 更新或销毁时必须移除 document、window 与 frame element listener。

## 5. PDF Adapter

### 5.1 Layer 结构

完整 PDF 页面至少包含同步 viewport 的四层：

1. render layer：canvas 或 SVG 页面视觉。
2. text layer：可选择、复制、搜索并被辅助技术读取的文本 DOM。
3. PDF annotation layer：文件内链接、表单与原生注释交互。
4. app annotation overlay：用户高亮、区域标注和选区反馈。

Canvas 的 aria-label 不能替代 text layer。缺少 text layer 或 annotation layer 时，Adapter 必须报告 capability degradation，UI 明确说明受影响能力。

### 5.2 坐标与缩放

- 四层共享同一 PDF viewport、rotation 和 CSS 尺寸。
- device pixel ratio 只影响 render buffer，不改变 CSS 坐标系。
- 用户 Annotation target 以页号和归一化几何 / text selector 表达，不持久化屏幕像素。
- 缩放、容器变化和旋转后重算显示矩阵，标注不得漂移。

### 5.3 文档与页面生命周期

- worker 初始化与 document loading 可取消、可重试。
- 新页面渲染前取消旧 render task；取消不是用户可见错误。
- outline destination 解析失败只影响对应条目，不应使整份文档失败。
- 页面 cache 有明确上限；切换文档后释放 page proxy、render task、object URL 和 observer。
- 加密、损坏、权限不足、range 请求失败分别映射为可操作错误。

### 5.4 位置与标注

- progress canonical position 使用 1-based `pdf_page`。
- 精确 Annotation target 可附带页内几何或 text selector，但不得污染普通 progress payload。
- 文档搜索基于 text content / text layer，不从 canvas OCR 假装得到稳定文本。
- 内部链接和 outline 跳转通过 Adapter 进入统一位置更新与持久化链路。

## 6. TXT Adapter

- 解码失败、编码不确定和空文件是不同错误状态。
- 阅读表面使用独立滚动容器，不依赖 document scroll。
- canonical position 使用 `TextLocator(kind = text_offset)` 的 `char_offset`；`quote` 用于轻微清洗或换行变化后的辅助重定位。
- `scroll_ratio` 只用于旧数据或主锚点失效后的降级恢复，不能成为新写入的唯一位置。
- scroll 事件只更新本地位置；网络保存必须合并与限频。
- 字体、字号、行高和栏宽变化后重新解析锚点，不能直接沿用旧像素 scrollTop。

## 7. Manga Adapter

- Catalog Item 与 Reading Unit 分离；章节是 Reading Unit。
- canonical position 包含 chapter id、0-based page index 和可选页内 offset；阅读模式属于 `ReaderViewState`，不写入 MangaPageLocator。
- 页式与条带式切换按 page identity 恢复，不按旧 scrollTop 猜测。
- 图片按需加载并虚拟化长章节；只预取有限的相邻页或下一章首屏。
- 单页失败可独立重试，不能阻断其他页面。
- 进入上一章 / 下一章时先提交当前章节位置，再建立新 Reading Unit session。

## 8. Progress 持久化与冲突

- 高频位置事件先在本地合并，按时间与语义阈值限频写入。
- 翻页、章节切换、面板跳转、visibility change、pagehide 和显式退出是重要 flush 边界。
- 不在每个 scroll 或 relocated 回调中无约束发起请求。
- 每次同步写入携带 `client_mutation_id`；更新/删除还必须携带 `base_revision`，ReadingState 首次创建显式传 `base_revision = null`。服务端成功后签发新 revision；`updated_at` 只用于展示，客户端本地 sequence 只用于请求发出前合并事件，两者都不能替代 revision 冲突判断。
- UI 可以乐观更新，但连续保存失败必须进入可恢复状态，不能静默把本地进度当成已同步。
- Adapter 销毁前尝试 flush，但不能依赖卸载请求作为唯一保存机制。

## 9. Bookmark 与 Annotation

- Bookmark 与 Annotation 使用各自契约和存储模型；TextNote 是 `Annotation.kind = text_note`，不是第三类独立资源。
- `Bookmark.note` 只表示书签的轻量备注，不得被 Adapter 转换为完整 Annotation。
- Highlight、TextNote 和 Ink 都通过 Annotation CRUD 与同步链路读写。
- Annotation 与其 locator 必须显式记录 `content_revision_id`，并能在同一 ContentRevision 中重新定位；fingerprint 只用于服务端建立 revision，不能代替公共契约中的 revision identity。
- EPUB 标注使用 CFI `LocatorRange` 与必要文本 quote；PDF 使用 `PdfLocator` 或对应范围；TXT 使用 `TextLocator` / `LocatorRange`；Manga 使用 `MangaPageLocator` 与页面区域。
- 内容版本变化导致 selector 无法恢复时，保留 orphaned 状态并允许用户重新关联，不静默删除。

## 10. Shell 焦点与事件路由

### 10.1 单一事件入口

- Reader 快捷键只通过一个顶层委派入口处理，避免 document、window 和 iframe 多重注册产生重复动作。
- 事件先经过格式 Adapter 的专属处理，再进入 Shell 通用导航。
- 被输入控件、链接、按钮、可编辑节点或 modal 消费的事件不得继续触发阅读动作。

### 10.2 焦点规则

- Shell 根节点可程序化聚焦，并具有清晰可见的 focus 样式。
- 非交互阅读表面被点击后可回收 Shell 焦点；与文本选择冲突时不得强制夺焦点。
- 打开面板后将焦点移到面板标题或首个合理控件。
- 关闭面板后焦点回到触发按钮。
- 桌面非模态 side panel 不强制 focus trap；移动端 modal drawer 必须约束焦点。
- Escape 只关闭最上层覆盖物，不意外退出 Reader。

### 10.3 手势

- swipe 只在明确页式模式且无冲突面板时启用。
- 使用方向与距离阈值区分水平翻页和垂直滚动。
- pointer、touch 与 iframe listener 都必须可撤销。
- 浏览器原生缩放、文本选择和滚动优先于自定义手势。

## 11. 生命周期、性能与资源

- 路由切换、content id 变化和格式变化都建立新的 Adapter 生命周期。
- 所有异步加载支持 abort 或 stale-result guard。
- ResizeObserver、事件监听、render task、object URL、worker 和引擎实例都有对称 cleanup。
- EPUB location generation、PDF text extraction 和大章节图片加载不得阻塞首个可读画面。
- 预取只覆盖下一步高概率资源，并受内存、网络和节流策略限制。
- Settings 变化做最小增量更新，避免无必要重建整个引擎。

## 12. 错误与可观测性

错误至少区分：

- metadata / progress 加载失败。
- 文件授权或网络失败。
- 格式解析失败。
- 引擎 mount 失败。
- 单页 / 单资源渲染失败。
- 位置恢复失败。
- progress / bookmark / annotation 保存失败。
- capability degradation。

日志携带 content type、content id、reading unit id、adapter、stage 和稳定错误码；不得记录 access token、全文选区或私密笔记正文。

## 13. 测试矩阵

### 13.1 Position contract

- 各格式 position parse / serialize / legacy migration。
- 无效值、边界值和版本升级。
- Annotation selector 的恢复与 orphaned 状态。

### 13.2 EPUB

- 完整 archive buffer 打开与非零 viewport mount。
- `next()` / `prev()` 驱动翻页。
- reflow 跟随最新 relocated CFI。
- iframe 内 Space / Arrow key 只触发一次。
- 输入、链接、文本选择不被快捷键桥劫持。
- listener 与引擎 cleanup。

### 13.3 PDF

- render、text、PDF annotation、app annotation 四层对齐。
- 缩放、rotation、DPR 和 resize 后标注不漂移。
- 文本选择、复制、搜索、键盘链接和读屏读取。
- render cancellation、损坏文件和 capability degradation。

### 13.4 TXT 与 Manga

- TXT 文本锚点优先恢复与 scroll ratio 回退。
- scroll 保存合并，不产生请求风暴。
- Manga 章节 / 页位置、模式切换、图片局部失败和虚拟化。

### 13.5 Shell 与 Reading Memory

- 返回路径、面板开关、焦点进入与返回。
- 快捷键忽略交互控件，modal drawer 正确约束焦点。
- 保存限频、flush 边界、乱序响应和离线恢复。
- 桌面、触屏、移动 viewport 和 reduced motion。

## 14. 工程一致性检查

- Shell、Adapter、RenderSurface 和 ReadingMemoryClient 是否保持边界？
- canonical position 是否可恢复、可版本化且不依赖像素？
- EPUB 是否以 relocated CFI 为事实源并通过引擎翻页？
- PDF 是否具备同步的 text / annotation layers，而不只是 canvas？
- 高频事件是否合并，失败是否可见，离开时是否有可靠 flush？
- iframe、面板、文本选择和快捷键之间是否没有焦点竞争？
- 所有 listener、observer、worker、render task 和引擎实例是否对称清理？
- 自动化测试是否覆盖位置、reflow、layers、焦点、手势与跨设备同步边界？
