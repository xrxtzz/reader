# xrxtzz_reader 核心设计 v2

> 更新于 2026-04-20，基于当前仓库中的 Go + React 实现整理。

---

## 1. 产品定义

`xrxtzz_reader` 是一个 browser-first 的个人阅读系统，服务三类内容：

- 书籍
- 漫画
- 论文

它不应该只是一个文件浏览器，也不应该只是一个阅读器。这个产品的核心应该落在三件事的交叉点上：

- 导入与组织
- 元数据增强
- 长时间阅读与进度延续

它的核心承诺很简单：

用户可以扫描本地书库、整理内容，并且在不同格式之间持续阅读而不丢失上下文。

---

## 2. 这个产品应该是什么感觉

当前代码已经有不少功能，但整体体验还是“按功能堆起来”的。下一阶段的设计应该明确追求以下特性。

### 内容优先

页面的第一目标应该是突出阅读对象本身，而不是让筛选器、管理动作和技术能力抢走视觉中心。

### 一个产品，三套模板

书籍、漫画、论文不应该被粗暴做成同一种卡片或表格，但它们必须遵循同一套交互模型：

- 浏览
- 进入详情
- 阅读或继续阅读
- 组织与标注

### 延续性优先于花哨功能

进度、书签、书架、标签、元数据编辑、搜索，这些能力必须像同一系统的不同部件，而不是各自独立的开关。

### 本地覆盖优先于外部元数据

外部 metadata 很有价值，但本地人工修正必须永远有更高优先级。用户需要清楚知道数据来自哪里、当前是否锁定、刷新会影响什么。

### 自托管场景下的务实可运维性

扫描、元数据刷新、失败恢复、目录管理都应该可理解、可追踪，而不是依赖隐形后台逻辑。

---

## 3. 当前实现的真实情况

当前项目已经具备以下基础：

- Go 后端，涵盖 auth、扫描、metadata、search、progress、tags、shelves、OPDS baseline
- React Web 前端，涵盖登录、书库、阅读器、搜索、书架、管理页
- 四套阅读器实现：EPUB、PDF、TXT、漫画
- 三类内容的差异化浏览页

当前最主要的问题不是“功能还没做”，而是“产品形态还没稳定”：

- 页面结构不统一，重复实现很多
- 样式几乎全靠 route 内部的 utility class 直接堆
- 书籍和论文从列表直接跳阅读器，缺少详情层
- 标签、书架、书签、元数据能力存在，但没有形成统一动作系统
- 搜索页和书架页通过大量额外请求补标题，数据建模不合理
- 管理页与扫描链路是可用的，但还不是成熟的运维工作台

结论很明确：

下一步最重要的不是继续铺功能，而是先把产品模型稳定下来。

---

## 4. 核心产品模型

后续设计应该围绕以下领域对象展开。

### Library

Library 不只是一个目录路径，它也是：

- 导入根
- 权限边界
- 浏览上下文
- 运维对象

每个 library 在产品层至少要能表达：

- 类型
- 名称
- 扫描状态
- 内容数量
- 最近变更

### Content Summary

所有内容类型都应该有一个轻量 summary，用于：

- 列表页
- 搜索结果
- 书架
- continue reading 模块

最小 summary 字段建议包括：

- id
- type
- title
- cover 或 preview
- 次级元信息
- 阅读进度
- 快捷动作

### Content Detail

所有内容在进入阅读器前，都应该有一个更丰富的 detail surface。

详情页至少需要回答：

- 这是什么内容
- 为什么值得点进去
- 上次读到哪里
- 目前可以做哪些动作
- 它是如何被组织起来的

### Reading State

阅读状态不应只是一个百分比。它应该由以下几部分组成：

- progress
- position
- finished state
- bookmarks
- last-opened context

### Organization State

组织状态至少包括：

- tags
- shelves
- 搜索可见性
- metadata provenance

### Metadata State

metadata 在产品上必须支持：

- 来源可见
- 本地可编辑
- 锁定状态
- 手动刷新

---

## 5. 信息架构

整个产品应该稳定在这样一条主路径上：

`Home / Search / Shelf -> Library Browse -> Content Detail -> Reader`

### App Shell

App shell 应该成为整个产品的稳定框架，包含：

- 主导航
- 书库入口
- 全局搜索入口
- 当前用户状态
- 管理入口

这意味着现在的轻量顶栏需要升级成真正的 workspace shell。

### Home

Home 不应只是“书库列表页”。它应该回答：

- 我接下来应该继续读什么
- 最近有什么变化
- 我有哪些书库
- 我下一步应该点哪里

### Library Browse Pages

三类内容应保留各自最适合的表现形式：

- 书籍：封面网格
- 漫画：系列网格
- 论文：信息密度更高的表格或列表

但它们必须共享同一套页面骨架：

- page header
- filter / sort bar
- result summary
- list / grid / table body
- pagination 或连续翻页
- empty / error states

### Content Detail Pages

这是当前最明显缺失的一层，尤其是书籍和论文。

目标页面家族应该是：

- `BookDetail`
- `MangaDetail`
- `PaperDetail`

三者共享同一套 detail skeleton：

- hero summary
- primary actions
- metadata block
- organization block
- progress / continue-reading block
- related structures

类型特化信息：

- 书籍：版本、格式、作者、出版社
- 漫画：章节列表、系列状态
- 论文：摘要、作者、期刊/会议、引用

### Reader Pages

阅读器页面应该继续保持全屏，但必须让用户感知到它们属于同一个系统，而不是四套完全独立的工具。

共享 reader shell 需要承担：

- 标题和返回路径
- 进度展示
- 书签入口
- 组织动作入口
- 下载 / 打开文件动作
- 一致的键盘与面板行为

阅读内核可以保持差异，但 reader chrome 应该收敛。

### Search

Search 不应该只是一个 query box 和结果列表，它应该成为一个真正的 discovery surface，支持：

- typed result cards
- 元信息摘要
- 继续阅读动作
- 与其他页面一致的筛选行为

### Shelves

Shelves 应该是轻量 curated collections，而不是一个需要靠额外请求把 ID 重新翻译成人类可读信息的二级列表。

每个 shelf 至少应该展示：

- 内容 summary
- 阅读进度
- 必要时的类型分组
- 快速移除与快速打开动作

### Admin

Admin 应该是运维工作台，负责：

- libraries
- users
- scans
- metadata jobs
- 未来的系统健康信息

它不应该继续停留在“一个普通内容页 + 两个 tab”的形态。

---

## 6. 视觉语言

当前 UI 是功能性的深灰界面。下一阶段不一定要彻底换风格，但必须从“灰色拼装”升级为有意图的视觉系统。

### 方向

目标气质应该是：

- 冷静
- 在需要时高信息密度
- 更接近编辑台，而不是通用后台
- 能支撑长时间阅读

### 基本规则

- 用语义化 token 替代到处散落的灰色 class
- 区分 canvas、panel、raised panel、interactive surface、reader chrome
- accent color 只用于状态和动作优先级
- 高对比处理只保留给阅读状态、警告、危险操作
- 用 spacing 和 typography hierarchy 拉开“内容”和“控件”的层次

### 必备 Design Tokens

至少需要：

- background tokens
- panel tokens
- border tokens
- text tokens
- accent tokens
- success / warning / error tokens
- spacing scale
- radius scale
- shadow scale

### 必备 Primitive Components

- buttons
- inputs / selects
- tabs
- badges
- stat chips
- cards
- tables
- drawers / modals
- empty / error / loading states

如果没有这些原语，后续任何页面重写都会继续退化为局部拼装。

---

## 7. 前端架构方向

当前前端是 route 驱动的，但页面过重。很多页面同时混合了：

- 数据获取
- mutation 逻辑
- 状态编排
- 页面布局
- 样式实现

下一阶段应该把这些职责拆开。

### 建议的结构

- `features/app-shell`
- `features/libraries`
- `features/books`
- `features/manga`
- `features/papers`
- `features/readers`
- `features/search`
- `features/shelves`
- `features/admin`

每个 feature 至少分成三层：

- API-facing hooks / service helpers
- 可复用 view components
- route-level composition

### 判断规则

如果一个页面同时满足以下两点：

- 有多段 fetch / mutation effects
- 又包含大量重复 UI 结构

那它在继续加功能前就应该先拆。

### 跨 feature 基础设施

后续需要补上的共享基础包括：

- query state helpers
- 筛选 / 排序 / 分页状态同步
- content link helpers
- mutation feedback patterns
- async state rendering helpers

---

## 8. 后端设计方向

后端的能力面已经够支撑下一阶段产品重构，但有几条设计规则需要明确。

### 稳定的资源边界

后端应该继续围绕这些主资源：

- auth
- libraries
- content summaries / details
- readers / files
- metadata
- search
- organization features

### Summary 与 Detail 的分层

不是每个页面都需要完整详情数据。API 应该逐渐走向：

- 列表 / 搜索场景使用轻量 summary payload
- 真正需要时再请求 richer detail payload

这样才能减少当前 search 和 shelf 页面的大量补请求问题。

### 后台工作模型

扫描、metadata refresh、全文提取、缩略图生成、未来导入等能力，应该逐步进入可见的 job model。纯粹的 silent async work 不适合继续扩展。

### Search

Search 最终应该逐步覆盖：

- titles
- authors
- descriptions / abstracts
- tags
- extracted full text

但重点不是“字段越多越好”，而是可解释的结果质量。

---

## 9. 产品优先级

接下来的顺序应该是：

1. 稳定信息架构
2. 建立可复用 UI 原语
3. 把已有能力接入主路径
4. 再提升搜索、metadata、运维质量
5. 最后才考虑新客户端和更大面积的能力扩展

这意味着以下方向都不应该排在前面：

- 原生移动端
- 复杂格式转换管线
- 更大的生态化扩展

只有当 Web 产品不再显得结构松散时，这些方向才值得投入。

---

## 10. 质量门槛

一轮重构只有在满足以下条件时才算完成：

- 页面符合共享的信息架构
- loading / empty / error / success states 明确
- 主动作清晰可见且一致
- 阅读进度与组织能力被接入相关页面
- 路由在桌面和移动宽度下都可用
- 实现真正减少重复，而不是把重复挪位置
