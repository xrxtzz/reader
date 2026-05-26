# Web Design Guide

> 状态：Draft v2
>
> 目的：定义 `xrxtzz_reader` Web reference client 的设计风格准则，约束后续页面重写、组件抽象和视觉参考筛选。

---

## 1. 文档定位

这份文档不是当前页面实现说明，也不是单纯的 UI 灵感板。

它的职责是：

- 以**目标产品**为中心，定义 Web 端应该呈现出的风格、氛围和界面语言
- 把外部最佳实践转成当前项目可执行的页面准则、布局准则和交互准则
- 作为后续设计资源筛选和 UI 实现的判断基线
- 约束后续前端重写，不再回到“页面各写各的”状态

这里的判断以产品需求为先，当前实现只作为参考，不作为边界。

这份文档优先回答三类问题：

- 这个产品在视觉上应该给人什么感觉
- 页面结构和设计语言应该如何统一
- 后续找到的设计参考图，哪些可以借鉴，哪些不该借鉴

---

## 2. 外部参考与结论

这份设计约定主要参考了几类更稳定的来源：

- Apple Human Interface Guidelines
  - Typography
  - Sidebars
  - Split views
  - Layout
- W3C WCAG
  - SC 1.4.3 Contrast (Minimum)
  - SC 1.4.8 Visual Presentation
- NCBI Web Design Standards: Typography

这些来源共同指向几个稳定结论：

1. 阅读型产品必须优先保证**可读性**，而不是先追求个性化造型。
2. 内容密集应用在大屏上更适合使用**sidebar / split-view / pane** 的信息组织，而不是纯单栏跳页。
3. 长文本阅读需要控制**行长、行距、对齐方式和对比度**。
4. 导航和运维信息应该保持清楚，但不能挤占主内容的注意力。

基于这些来源，再结合本项目是“自托管阅读服务”而不是“在线书城”的定位，我的结论是：

`xrxtzz_reader` 的 Web 端应采用“Quiet Workstation”风格。

这是一种混合取向：

- 有阅读产品的安静和专注
- 有自托管工具的秩序和可观察性
- 不走通用 SaaS 后台风格
- 不走花哨书城或内容社区风格

这是在上述来源基础上的**产品化推断**。

---

## 3. 风格总原则

### 3.1 产品气质

Web 端应同时服务两种任务：

- 消费内容：浏览、了解、继续阅读、管理书签和进度
- 管理系统：配置来源、扫描、查看任务、理解系统状态

因此整体气质应是：

- 冷静
- 清晰
- 节制
- 长时间使用不累
- 有一点“个人知识资产工作台”的感觉

不应是：

- 紫色发光的 AI 工具站
- 充满大卡片的营销型书城
- 只强调表格和 CRUD 的企业后台

### 3.2 视觉关键词

- Editorial
- Workstation
- Self-hosted
- Dense when needed
- Calm by default

### 3.3 核心设计母题

后续页面设计应始终围绕这三个母题展开：

1. `Quiet`
   内容优先、低噪音、可长时间停留
2. `Structured`
   信息层级清楚，浏览、详情、阅读、运维各有稳定模板
3. `Operable`
   用户能理解系统正在做什么，也能找到下一步操作

如果一个设计参考很好看，但破坏了这三个母题之一，就不应直接采用。

### 3.4 默认主题方向

默认主题应是**浅色工作台**，而不是默认深色。

原因：

- 长时间浏览和阅读元数据时，浅色更接近纸面语义
- 管理页和列表页在浅色下更容易做层级
- 深色更适合作为阅读器中的可选模式，而不是整个产品的默认心智

因此建议：

- App shell：中性偏冷的浅灰 / 米白
- Panels：略深一层的冷白或雾灰
- Reader：支持 `paper / sepia / night` 三种阅读面

### 3.5 页面应传达的感觉

整体感受应更接近：

- 个人图书馆工作台
- 学术资料整理台
- 自托管媒体服务的阅读分支

而不应接近：

- 在线书城首页
- 通用 SaaS 仪表盘
- 赛博发光风 AI 工具站

---

## 4. 信息架构模式

### 4.1 页面家族

Web 端统一收敛到 5 类页面：

1. `Dashboard`
   首页，回答“我现在最值得做什么”
2. `Collection`
   内容库浏览页，回答“这个库里有什么”
3. `Detail`
   内容详情页，回答“这是什么、读到哪、现在能做什么”
4. `Reader`
   阅读器页，回答“让我专注读”
5. `Workbench`
   运维工作台，回答“系统现在在做什么”

后续页面都应尽量归到这 5 类之一，而不是继续发明 one-off 页面。

### 4.2 页面模板的核心问题

每类页面都必须回答一个稳定问题：

- `Dashboard`：我现在最应该继续什么、处理什么
- `Collection`：这个内容域里有哪些对象，如何筛选和定位
- `Detail`：这个对象是什么、状态如何、现在能做什么
- `Reader`：我怎样不被打扰地继续读
- `Workbench`：服务端现在在做什么、是否健康、哪里出问题了

### 4.3 导航模式

大屏默认使用：

- 左侧 sidebar：一级导航
- 顶部 compact toolbar：全局搜索、少量全局状态入口
- 中央内容区：当前页面主体
- 必要时右侧辅助区：detail side panel / inspector / job detail

这符合 Apple 对 sidebar 和 split view 的建议：适合内容层次较多、信息密度较高的应用。

约定：

- sidebar 中不展示超过两层的长期层级
- 选择态要持续可见，帮助用户理解当前在哪个上下文
- detail 或工作台中的附加信息尽量走二级 pane，而不是到处弹窗

小屏默认使用：

- 顶部 compact bar
- 抽屉式导航
- 单列内容流

即：信息架构相同，导航呈现自适应，不做两套产品。

---

## 5. 设计语言

### 5.1 版式基调

页面布局默认追求：

- 稳定分区，而不是花哨拼贴
- 横向结构清楚，而不是所有信息挤成一列
- 控制留白，而不是靠大面积空白制造“高级感”

整体密度应是：

- 浏览和运维页：中高密度，但层级清楚
- detail 页：中密度，突出内容对象
- reader 页：低噪音，高专注

### 5.2 Surface 语言

Surface 应尽量克制，优先使用：

- 色阶差异
- 细边框
- 稳定圆角
- 很弱的阴影

不应过度依赖：

- 玻璃拟态
- 大面积模糊
- 夸张浮层
- 层层卡片嵌套

建议方向：

- 页面基底更像纸面工作台
- 内容区和面板区通过 surface 分层，而不是靠强对比硬切
- 同一页面内 surface 层级不超过 3 档

### 5.3 圆角、边框与阴影

为了避免页面风格飘忽，约定：

- 圆角统一偏小到中等，不走大圆角卡片风
- 边框默认细且清楚，用来表达结构边界
- 阴影只作为补充，不作为主要层级工具

倾向：

- collections / tables / panels：以边框和背景层差为主
- dialog / drawer / floating controls：允许轻微阴影

### 5.4 图标与插画语气

图标应偏功能型，不偏品牌型。

约定：

- 优先简洁、规则、可扫描的图标体系
- 管理动作和状态图标要稳定复用
- 空状态插画如果需要，应低饱和、低叙事感，不抢内容对象风头
- 当前 Web 基线的功能图标统一使用 `lucide-react`，不要再写 emoji、文本符号或临时手绘 SVG
- 缺失封面统一走共享 `ContentCover` 原语，使用低饱和背景、内容类型标签和 lucide 图标，不在页面内各自 hardcode 纯文本占位
- 只有页面级视觉资产、品牌背景、空状态插画、封面类占位等需要位图质感的场景才走 Image Gen 生成；小尺寸功能图标保持矢量图标体系，确保 stroke、对齐和可访问语义一致

不要为了“活泼”加入与阅读场景不匹配的大量拟物插画。

### 5.4.1 当前生成式视觉基线

当前前端翻新的概念源是：

- `artifacts/design/reader-redesign-board.png`
  覆盖登录、Dashboard、馆藏 / 搜索、详情页、Reader、Workbench 六个主要页面族
- `web/public/generated/login-forest.png`
  登录页左侧背景资产

这轮落地后的设计语言固定为：

- `Quiet Workstation`：冷白工作台，不走暖米色书城，也不走通用 SaaS 后台
- 基底：`#f4f6f2` / `#f8faf6`
- 面板：`#ffffff`，用 `#dfe5dc` 细边框表达结构
- 主动作与选中态：深绿 `#1f6b49`，hover / emphasis 使用 `#13442f`
- 次级强调：静态蓝 `#315c9a`
- 状态色：成功绿、琥珀 warning、砖红 danger，只表达状态，不做装饰
- 圆角：基础面板、列表、输入、按钮默认 `8px`；不要回到大圆角卡片堆叠
- 阴影：只在 hover、登录卡片、reader chrome 等少数需要浮起的地方出现
- Reader chrome：阅读器允许使用深色顶部 / 底部轨道，但不把深色主题扩散到全站

后续改 UI 时，优先继承这些 token 和组件规则；如果要换方向，先重新生成整组页面概念并更新本节。

### 5.5 文案语气

文本语气要体现“阅读工作台”，而不是“营销 landing page”。

约定：

- 标题克制，少用夸张大字
- 描述文字直接、信息型，不堆修辞
- 不用大段说明文替代产品结构；如果一个页面需要靠解释性段落告诉用户“这里为什么这样排”，通常说明布局和优先级还不够清楚
- metadata、状态、辅助说明通过层级区分，不靠故意做灰
- 重要动作文案应明确表达结果，例如“开始扫描”“刷新元数据”“继续阅读”

---

## 6. 版式与可读性

### 6.1 正文宽度

W3C 对视觉呈现的建议是：

- 不超过 80 个 Latin 字符
- CJK 不超过 40 个字形

因此本项目约定：

- 长文本正文默认控制在 `40 CJK / 75 Latin` 左右的可读宽度
- metadata、表格、过滤栏不套这个限制
- detail 页面中的摘要、说明、长描述都应有阅读宽度上限

### 6.2 对齐方式

正文、说明和列表文本默认：

- 左对齐
- 不使用两端对齐

原因很直接：

- W3C 和 NCBI 都明确不推荐 justification 用在这类阅读文本上
- CJK + Latin 混排下，两端对齐更容易造成不稳定间距

### 6.3 行距与段距

约定：

- UI 正文：`line-height >= 1.5`
- 阅读型正文：目标 `1.6` 到 `1.75`
- 段间距明显大于行距

如果一个页面让人感觉“挤”，先调 spacing 和 line-height，不先加阴影或换颜色。

### 6.4 字体策略

Apple 的建议很明确：优先保证 legibility，避免过细字重，层级靠大小/字重/颜色共同表达。

因此这里定下：

- UI 主字体：中性、稳重、可读的 sans
- 标题或长内容的强调部分：允许少量 serif 气质，但不能影响信息密度页面
- 避免 Light / Thin 字重
- 小字号信息不能用太轻的字重硬撑层级

建议实现方向：

- UI：`IBM Plex Sans` / `Noto Sans SC` 一类
- 内容型标题：可评估 `Noto Serif SC` 或等价 serif，仅限 detail / hero / quote
- reader 内的长文本格式至少要允许用户在一组衬线栈和一组黑体栈之间切换；优先使用 `Source Han` / `Noto` 这一类可自由分发的字族，不要把阅读字体硬写死成单一系统字体

### 6.5 最小文字层级

产品默认目标：

- 主正文：16px 起
- 主要列表与表格正文：15px 到 16px
- 说明和 meta：13px 到 14px
- 不要依赖 12px 文本承载关键操作或关键状态

这是结合 Apple 的 legibility 原则和当前产品信息密度做出的**实现推断**。

---

## 7. 色彩与对比度

### 7.1 对比度要求

W3C WCAG AA 的最低要求是：

- 正常文本至少 `4.5:1`
- 大字至少 `3:1`

本项目约定：

- UI 正文和关键数据默认按 `4.5:1` 以上设计
- 阅读正文、关键状态和重要操作目标尽量接近 `7:1`
- 不使用“看起来高级但明显发灰”的低对比正文

### 7.2 色彩角色

整个产品只定义少量稳定的语义色角色：

- `canvas`
- `panel`
- `elevated panel`
- `text primary`
- `text secondary`
- `border`
- `accent`
- `success`
- `warning`
- `danger`
- `info`

不要继续让页面自己直接决定“这块是 gray-800 还是 gray-700”。

### 7.3 产品主配色方向

建议方向：

- Base：雾白、石灰白、冷灰、石墨
- Accent：深蓝灰或墨蓝，不要高饱和亮蓝
- Success：苔绿
- Warning：琥珀
- Danger：砖红

整体应该像“图书馆工作台”，不是“游戏启动器”。

### 7.4 推荐色彩心智

后续实现时，颜色的职责建议这样分配：

- 中性色：承担绝大多数页面结构
- 强调色：只用于主要操作、选中态、当前上下文
- 状态色：只表达状态，不参与品牌装饰
- 阅读主题色：限制在 reader 内，不外溢到整个 app shell

判断标准：

- 颜色首先服务结构和状态
- 其次才服务品牌感

---

## 8. 页面模板与组件模式

### 8.1 默认展示模式

不是所有内容都该用卡片。

约定：

- 书籍：封面网格为主
- 漫画：系列网格为主
- 论文：表格 / 列表为主
- admin / jobs：列表、表格、状态面板为主

卡片只用于需要强调封面、预览和快速感知时，不应成为全站唯一布局工具。

### 8.2 页面骨架

统一页面骨架建议是：

- 顶部：页面标题、上下文说明、主动作
- 中段：筛选、排序、次级动作
- 主体：列表 / 网格 / 详情 / 阅读内容 / 任务表
- 辅助区：状态、说明、检查器、相关对象

无论具体页面如何变化，都尽量不要跳出这套骨架。

### 8.2.1 Dashboard 模板

Dashboard 不应再只是“几个入口卡片”或“把运维模块搬到首页”。

首页应优先回答两个问题：

- 我现在最值得继续读什么
- 最近有什么新内容值得打开

因此 Dashboard 的默认模板应是：

- 首屏欢迎区：一句明确欢迎语 + 简短说明，不抢主体
- 统计条带：用少量核心数字概括总量、在读、已读、内容库、后台任务
- 主内容双列：左侧 `continue reading`，右侧 `recent additions`
- 次级洞察区：阅读状态摘要、分类分布、最近打开内容
- 系统状态：只保留一条低优先级 summary strip 或进入 Workbench 的入口

约束：

- 继续阅读必须是首页最醒目的可操作对象之一
- “最近加入”“最近打开”优先用内容对象本身表达，而不是管理型列表
- jobs / mounts / index 等系统信息不能再占首页主视觉中心
- 首页可以提供全局搜索入口，但搜索结果页仍然是独立页面，不把首页变成搜索管理台
- Dashboard 不应再写 manifesto 式说明文案来解释自己的设计意图；首页逻辑要靠模块顺序、动作位置和内容对象本身表达

### 8.3 面板风格

基础面板应强调：

- 明确边界
- 适度留白
- 弱阴影或仅边框
- 状态信息先靠层级，不先靠炫技

默认优先级：

1. spacing
2. type hierarchy
3. surface contrast
4. motion
5. decoration

### 8.4 Filter / Toolbar

过滤栏不是临时拼出来的输入框集合。

应收敛成固定模式：

- 左：标题 / result summary
- 中：筛选和排序
- 右：主操作

筛选被应用后，应可见、可清除、可回退。

### 8.5 空状态与占位

空状态要表达三件事：

- 现在为什么是空的
- 用户下一步可以做什么
- 这个空状态是正常、首次使用还是异常结果

不应只写一句“暂无数据”就结束。

约定：

- 首次使用空状态：可稍微友好，强调下一步动作
- 筛选结果为空：强调回退和清空筛选
- 异常空状态：提示排查方向

### 8.6 状态表达

所有主要页面都必须有统一的：

- loading
- empty
- error
- success / completed
- processing

尤其是自托管产品，processing 和 partial failure 不应继续隐身。

### 8.7 交互原则

交互应满足以下原则：

- 重要动作靠近对象，不要逼用户频繁跳管理页
- 高风险动作给清楚后果，不故作轻松
- 长流程用分步结构，不用弹窗堆栈
- 后台处理中要持续可见，不能点击后失踪
- 当前上下文要始终能被感知，例如当前 library、当前筛选、当前阅读位置

---

## 9. Reader 专项约定

阅读器不是普通页面。

Reader 页面必须满足：

- chrome 可以退后，让内容成为视觉中心
- 进度、目录、书签、下载等动作稳定可达
- 返回路径明确
- 允许较强的专注模式

### 9.1 Reader 主题

至少支持三种阅读面：

- `paper`
- `sepia`
- `night`

其中：

- `paper` 作为默认
- `night` 只在阅读器中使用，不反向支配整个产品默认主题

### 9.2 Reader 宽度与留白

阅读型正文不要横向铺满。

约定：

- 长文本 reader 使用受控列宽
- 大屏通过 margin 和 max-width 形成稳定阅读窗
- reader 页面自身应尽量固定在 viewport 内，不依赖整页纵向滚动；需要滚动时由正文容器或侧向浮窗各自处理
- EPUB 这类 reflowable 文本在桌面宽屏下可以自动进入双页 spread，但应以可用宽度和每栏最小宽度为主判断，宽高比只作辅助条件
- reader 需要提供 `Auto / Single / Double` 这类手动覆盖入口，避免把布局判断写死成不可控的纯响应式行为
- EPUB 这类 reflowable 文本不应把章节内派生页码伪装成稳定的全书页码，进度表达优先使用 percent / location / chapter
- 不把导航和控制直接塞进正文阅读列里

### 9.3 Reader 内部控件

Reader 内的控件应满足：

- 进入阅读后不会长时间压住正文
- 正文保持主视觉；顶部标题栏和底部状态栏是固定轨道，不做上下浮窗
- 顶栏默认结构收敛为：左侧返回、中间书名与作者、右侧目录 / 笔记 / 书签 / 设置；不要把格式 badge、下载、全屏等次级动作重新塞回头部
- 目录、进度、章节跳转、书签、返回入口稳定可达
- 左右信息区在阅读态默认收起，由显式入口点击后出现；顶部和底部保持常驻，不用上下浮窗
- 左右边栏可以独立展开，不要求互斥；用户应能在需要时同时看到目录和右侧信息栏
- 左侧边栏优先承载目录 / 章节跳转，右侧边栏优先承载摘要、书签、笔记与设置；论文 PDF 可读取文件自带 outline 作为目录，缺失时保留页码跳转
- 左右边栏应尽量贯通正文内容区的全高；必要时允许覆盖正文，不要求把正文整体重新排版成后台式三栏
- reader 内的按钮、标签切换和侧栏项避免大圆角 marketing-card 语言；优先使用低半径的 pane / list / tab 结构，更接近书页边注和目录，而不是后台胶囊按钮墙
- 控件层级简单，不出现多层悬浮工具箱
- 在桌面端和触屏端都容易命中
- 桌面端把键盘交互当作一等公民，至少要支持显隐控件、前后翻页/翻屏和常用设置入口

底部导航进一步约定：

- 前后翻页按钮保持紧凑，不要让大按钮比进度信息更抢眼
- 中间优先使用进度条 + 百分比，而不是大块文字 badge
- 进度表达可以随着格式变化，但视觉上仍应保持同一条底部轨道

### 9.3.1 EPUB Reader 实现约束

EPUB 这类 reflowable reader 有一组已经反复踩过、不能再忘的实现约束：

- 打开 EPUB 时优先把完整 archive buffer 交给阅读引擎，不依赖浏览器去解析内部相对资源
- 在 stage 没有拿到非零像素尺寸前，不要 mount `epub.js`；不要用不稳定的 `100%` 初始尺寸去赌分页结果
- 分页翻页动作必须委托给引擎的 `rendition.next()` / `rendition.prev()`，不要重新引入基于“页码”“位置跨度”或自算 target CFI 的翻页逻辑
- 字号、分栏、窗口尺寸变化触发 reflow 时，必须跟随最新 relocated CFI，而不是回退到初始打开位置
- EPUB iframe 内的键盘事件不能假设会天然冒泡回外层 reader；共享快捷键至少要覆盖 iframe 内 `keydown` 转发，并在内容拿到焦点后主动把 reader 级键盘焦点收回到可见、稳定的外层 reader shell，而不是依赖隐藏 sink 之类在 Safari 中不稳定的焦点节点
- 这类 iframe focus / keydown 桥接不能只靠手工验证；至少要有回归测试固定“正文内 `Space` / `ArrowLeft` / `ArrowRight` 仍能驱动共享翻页逻辑”
- 这几条约束需要同时被代码和测试固定住；如果只写成实现注释，很容易在后续 UI 调整里被无意破坏

### 9.4 Reader 与浏览页的关系

Reader 是 `browse -> detail -> read` 的最后一层，不是替代 detail。

因此：

- 书籍和论文最终都应补 detail，再进 reader
- reader 内的元数据和组织动作只放最需要的最小集
- 大量组织和说明仍应回到 detail 或 side panel

---

## 10. Admin / Workbench 专项约定

这部分不是“另一个后台皮肤”，而是产品的一半。

Workbench 页面应该具备：

- 来源可见
- 扫描可见
- jobs 可见
- 状态可见
- 失败可见

它的视觉要求是：

- 比阅读页更高信息密度
- 但仍保留清楚层级
- 切忌做成密集无层次表格墙

Workbench 推荐模式：

- 顶部 summary strip
- 中部 primary table / list
- 右侧或下方 detail pane

---

## 11. 设计参考筛选规则

后续如果引入 Dribbble、Behance、Awwwards、开源产品截图或其他设计参考，应先用下面的标准筛一遍。

### 11.1 可以借鉴的参考

优先找这些特征：

- 内容型产品的稳定排版
- 自托管工具的清楚导航和状态表达
- 适合大屏 workspace 的 sidebar / split-view / inspector 模式
- 书籍、资料、媒体管理类应用里成熟的 collection/detail 结构

### 11.2 不建议直接借鉴的参考

- 纯营销落地页
- 纯社区内容流
- 靠视觉噱头成立的概念稿
- 不考虑长时间阅读和管理密度的轻展示页

### 11.3 评估问题

任何设计参考进入实现前，都应至少回答：

1. 它更像阅读工作台，还是更像内容商店 / SaaS 后台？
2. 它能否同时容纳 browse、detail、read、workbench 四类核心任务？
3. 它是否适合 books / manga / papers 三类内容共存？
4. 它是否支持大屏 sidebar + pane 的结构？
5. 它在浅色默认主题下是否仍成立？
6. 它是否对长时间阅读和较高信息密度友好？

如果其中有两项以上回答是否定，就不应直接采用。

---

## 12. 生成式设计工作流

当前项目允许用生成式视觉作为设计输入，但必须沉淀为可维护的代码和文档，不把截图当 UI。

标准流程：

1. 先从当前产品信息架构出发生成整组页面概念，不只生成单个 hero。当前至少覆盖登录、Dashboard、Collection / Search、Detail、Reader、Workbench。
2. 抽取 token：背景、面板、边框、文字、主动作、状态色、圆角、阴影、字体、列表密度、阅读器 chrome。
3. 抽取组件族：app shell、topbar、sidebar、button、badge、panel、stat card、list row、cover card / `ContentCover`、filter rail、reader bar、workbench status row。
4. 抽取图标策略：功能图标使用统一矢量库；禁止 emoji、文本符号、一次性手绘 SVG；位图资产只用于背景、插画、封面占位等图像角色。
5. 实现时先更新 shared primitives 和 CSS tokens，再逐页落地，避免页面各写各的。
6. 每轮视觉落地必须跑 `cd web && npm run build` 和 `cd web && npm run lint`；涉及组件行为或文案断言时同步更新测试。
7. 浏览器验收必须覆盖主要路径：登录、Dashboard、书架、搜索、详情、Reader、Workbench；截图放到 `artifacts/redesign-qa/`。
8. 最终交付前用 `view_image` 同时检查概念图和最新浏览器截图，记录明显偏差并修掉可修项。

当前已验证的截图基线：

- `artifacts/redesign-qa/login-desktop.png`
- `artifacts/redesign-qa/dashboard-desktop.png`
- `artifacts/redesign-qa/collections-desktop.png`
- `artifacts/redesign-qa/search-desktop.png`
- `artifacts/redesign-qa/book-detail-desktop.png`
- `artifacts/redesign-qa/reader-desktop.png`
- `artifacts/redesign-qa/workbench-desktop.png`
- `artifacts/redesign-qa/login-mobile.png`

---

## 13. 明确禁止的风格与模式

后续实现中，以下方向默认不采用：

- 默认深色全站主题
- 紫色 / 霓虹色主导的“AI 工具站”风格
- 充满玻璃拟态和大模糊的装饰型界面
- 用大量卡片代替清晰的信息结构
- 两端对齐正文
- 过细字重和低对比度正文
- 用弹窗堆出主要工作流

---

## 14. 实现约束

后续前端重写时，应先落实这些基础设施：

1. 全局 tokens
2. app shell
3. page primitives
4. collection templates
5. detail templates
6. workbench templates

不要先逐页美化，再回头补体系。

---

## 15. 参考链接

以下来源用于支撑上述原则：

- Apple HIG Typography  
  https://developer.apple.com/design/human-interface-guidelines/typography
- Apple HIG Sidebars  
  https://developer.apple.com/design/human-interface-guidelines/sidebars
- Apple HIG Split Views  
  https://developer.apple.com/design/human-interface-guidelines/split-views
- Apple HIG Layout  
  https://developer.apple.com/design/human-interface-guidelines/layout
- W3C WCAG Understanding SC 1.4.3 Contrast (Minimum)  
  https://w3c.github.io/wcag21/understanding/contrast-minimum
- W3C WCAG Understanding SC 1.4.8 Visual Presentation  
  https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html
- NCBI Web Design Standards: Typography  
  https://www.ncbi.nlm.nih.gov/style-guide/basics/typography/
