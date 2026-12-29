---
status: tracker
scope: implementation
owner: delivery
last_verified: "2026-12-29"
supersedes:
  - docs/checklist.md
---

# Product Checklist

本文件是当前项目**唯一的功能覆盖状态事实源**，按目标产品需求维护实现状态和预计工作量。

---

## 1. 使用规则

这份文档只回答客观问题：

1. 目标产品从需求角度需要哪些能力。
2. 这些能力当前是否可用、部分可用或不可用。
3. 每项能力补齐到可用状态的大致工作量是多少。

维护原则：

- checklist 以**目标产品功能与需求**为中心，不以当前代码结构、数据库表、页面文件、现有接口形态或当前仓库实现边界为中心。
- 一行只表示一个清晰、可验证的产品能力或需求点。
- 如果后端已有、某端未接入，状态统一记为 `[-]`。
- 如果只是重构实现、不改变产品能力覆盖，只更新状态或备注，不新增伪需求。
- 本文档保持客观，不承担“当前建议先做什么”的职责。
- 阶段顺序与优先级判断以 [Roadmap](roadmap.md) 为准。
- 当前实现只用于判断**状态**和补充**备注**，不用于决定 checklist 的拆分方式。
- 正式产品术语以 [Terminology](../product/terminology.md) 为准；表格说明中的 `library` 表示现有代码和 v1 API 的 legacy 名称。

Checklist 是能力地图的可验证实现切片，不重新拥有目标定义。章节与 [Product Capabilities](../product/capabilities.md) 的覆盖关系如下：

| Checklist 范围 | Capability prefixes |
|---|---|
| Self-hosted / sources / Collection / intake | `HOST-*`、`COLL-*`、`INGEST-*` |
| Metadata / discovery / detail | `META-*`、`DISC-*`、`CAT-*` |
| Reader / Reading Memory | `READ-*`、`MEM-*` |
| Organization | `ORG-*` |
| Operations / clients / Web | `OPS-*`、`CLIENT-*`、`WEB-*` |

---

## 2. 状态与工作量

### 状态

- `[x]` 已实现并基本可用
- `[-]` 部分实现，或只在部分端 / 场景可用
- `[ ]` 未实现

### 工作量单位

采用 `E`（Effort）估算：

- `E1`：0.5 天左右，小改动或局部接线
- `E2`：1 天左右，小功能或单模块补齐
- `E3`：2-3 天，中等改造或跨一两个层级
- `E5`：4-6 天，较大功能面或一条完整链路
- `E8`：1-2 周，涉及多模块、多端或明显架构调整

说明：

- `E` 不是精确工时，只用于体现复杂度差异。
- 默认指“把该能力补到目标产品的可用状态”的量级。

---

## 3. Core Product Requirements

### 3.1 Self-Hosted Deployment

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以自部署服务端实例 | E2 | 已有 Docker 和本地运行形态 |
| [x] | 用户可以配置实例运行时工作目录 | E1 | runtime root 语义已接入 |
| [x] | 用户可以声明媒体挂载目录列表 | E1 | media roots 语义已接入 |
| [x] | Docker 示例能清楚体现 runtime 与 media mounts 的分离 | E1 | compose 已收口为 `./data:/data` + media mounts，并显式声明 `READER_MEDIA_ROOTS` |
| [x] | 本地调试与 Docker 使用同一套路径语义 | E2 | 默认都围绕 runtime root 工作，并从 `${runtime_root}/config/config.yaml` 读取可选配置 |
| [ ] | 部署文档能完整说明典型家庭服务器 / NAS 用法 | E2 | 仍需补齐 |

### 3.2 User-Owned Content Sources

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 平台只消费用户自备内容，不提供电子阅读材料资源 | E1 | 文档边界已写清 |
| [x] | 实例可以声明多个媒体挂载根目录 | E1 | `media_roots` 已接入 |
| [x] | 内容来源路径使用 server / container-visible 路径语义 | E1 | 已按容器内路径约定 |
| [x] | 用户可以把已挂载目录选为内容来源 | E2 | 后端和 Web 已有最小路径选择能力 |
| [x] | 系统会限制内容来源必须落在允许的挂载目录下 | E2 | 已有路径校验 |
| [x] | 用户可以清楚看到每个挂载目录的健康状态 | E2 | Workbench 已展示 `available / missing / invalid / inaccessible`、可读性说明和错误信息 |
| [x] | 系统会拒绝与已有馆藏来源完全重复的路径 | E1 | legacy `/libraries` API 已拒绝 exact duplicate |
| [x] | 系统会拒绝与已有馆藏来源父子重叠的路径 | E2 | legacy `/libraries` API 已拒绝 nested / ancestor overlaps |
| [x] | 用户在提交前就能避免选择冲突来源路径 | E2 | Workbench 已做来源路径冲突预检查，create / update 仍由后端最终兜底拒绝 |
| [x] | 一个馆藏可以聚合多个来源目录 | E5 | 已新增 `library_sources` 实体、admin API 和 Workbench 追加 / 移除来源目录入口；scanner 覆盖全部来源根；watcher 监听启用了 `watch_enabled` 的来源，来源变更后即时生效；upload / import 仍写入 primary source |

### 3.3 Collection Management

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以创建书籍 / 漫画 / 论文三类馆藏 | E2 | legacy `Library` 实体已支持 |
| [x] | 用户可以查看馆藏列表 | E1 | 已支持 |
| [x] | 用户可以修改馆藏基础配置 | E2 | Web Workbench 已支持 name / type / path / scan mode / writable / import policy；type 仅允许空馆藏修改 |
| [x] | 用户可以删除馆藏 | E1 | 已支持 |
| [x] | 用户可以声明馆藏的默认写入能力 | E1 | legacy library writable 已接入；目标上由 Source 显式配置与实际文件系统能力最终决定 |
| [x] | 用户可以声明馆藏的默认导入策略 | E1 | import policy 已接入；目标上 Source 可覆盖默认值 |
| [x] | 用户可以管理谁能访问某个馆藏 | E3 | legacy library 已支持 `public/private` 可见性和账号绑定；内容、进度、书签、书架 item、内容标签和搜索都按 public 或 `library_access` 校验；非管理员看不到馆藏 `path` / `sources`；书籍、漫画、论文列表、搜索和 OPDS 目录对管理员都跳过 `library_access` 过滤。保存语义与升级说明见 [Legacy Compatibility](../contracts/legacy-compatibility.md) |
| [x] | 产品文档已把 Collection / 馆藏定义为正式概念 | E1 | 已建立正式术语、领域模型和 compatibility 文档 |
| [x] | Web 用户文案不再把馆藏称作书架 | E1 | 导航、馆藏列表和 Dashboard 已统一使用“馆藏” |
| [-] | 新版公共 API 提供正式 Collection transport | E5 | 仅 Organization 使用 `/api/v2/collections/{collection_id}`；馆藏本身仍使用 `/api/v1/libraries` |

### 3.4 Content Intake & Ingestion

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 系统可以扫描已挂载目录中的 EPUB 书籍文件 | E2 | 已实现 |
| [x] | 系统可以扫描已挂载目录中的 PDF 书籍文件 | E2 | 已实现 |
| [x] | 系统可以扫描已挂载目录中的 MOBI 书籍文件 | E2 | 已实现 |
| [x] | 系统可以扫描已挂载目录中的 TXT 书籍文件 | E2 | 已实现 |
| [x] | 系统可以扫描以目录组织的漫画章节 | E2 | 已实现 |
| [x] | 系统可以扫描 `zip/cbz` 形式的漫画章节 | E2 | 已实现 |
| [x] | 系统可以扫描已挂载目录中的 PDF 论文文件 | E2 | 已实现 |
| [x] | 扫描会为新内容写入基础 catalog 记录 | E2 | 三类内容都已落库 |
| [x] | 扫描会为新内容写入基础搜索索引 | E2 | books / manga / papers 已接索引 |
| [x] | 扫描会按已存 `file_path` 跳过重复插入 | E1 | 已实现；books / papers 还会在同 library 内按 `file_hash + file_size` 复用既有记录，避免 rename/move 后重复建条目 |
| [x] | 扫描会跳过常见生成目录与依赖缓存 | E1 | 已跳过隐藏目录、`node_modules`、`.gomodcache`、`dist/build` 等，避免误把 repo / toolchain 缓存里的文本文件收进阅读库 |
| [x] | 用户可以手动触发扫描 | E1 | 已实现 |
| [x] | 手动扫描会生成 job 记录 | E1 | 已实现 |
| [x] | 系统可以定期自动扫描 | E2 | 已实现 |
| [-] | 系统可以监听文件变更并重扫 | E2 | 现已支持递归 watcher，并会对 `create/write/remove/rename` 触发 `auto` library 重扫，删除内容也会从 catalog 中清理；API 修改馆藏或来源后会立即同步监听范围，并遵循来源的 `watch_enabled`；仍依赖底层文件系统事件能力，更细粒度的局部刷新仍未实现 |
| [x] | 自动扫描和 watcher 重扫也会留下 job 记录 | E2 | 周期性自动扫描和 watcher 触发的重扫都已统一进入 scan jobs |
| [-] | 用户可以直接上传文件进入系统 | E5 | Workbench 已支持书籍 / 论文单文件与漫画 `zip/cbz` 单文件上传；文件会先进入 `staging/uploads`，重复内容会按 fingerprint 冲突失败并进入 quarantine，失败 job 也可 retry，但仍缺 resumable upload、多文件/目录上传和更完整的 quarantine UX |
| [-] | 用户可以在服务端侧执行手动导入 | E5 | Workbench 已支持把 mounted source 下的文件或漫画 series 目录导入到目标 library，并按 library import policy 生成 `manual_import` job；manual import 失败时已会保留 quarantine 语义并支持 retry，但仍缺更严格的 source 预检和更完整的批量导入 UX |
| [ ] | 扫描、上传、导入会收敛成统一 intake pipeline | E8 | 未实现 |
| [-] | 系统能按内容 fingerprint 处理重复内容与冲突 | E3 | upload / manual import 已能按 fingerprint 拦截 books / papers / manga series directory 的重复内容；books / papers 扫描也能在 rename/move 后复用既有记录，zip-vs-directory manga 和更完整 fingerprint 模型仍未完成 |
| [-] | 系统能正确处理文件重命名、移动和删除后的重扫结果 | E3 | books / papers 现在能借助 fingerprint 在 rename/move 后复用既有记录，manga series 目录 rename 也会复用既有 series；chapter 级和更复杂 reconcile 仍未完成 |

### 3.5 Metadata Providers & Enrichment

说明：这里的“外部源”特指外部 metadata provider，不是外部正文内容源。当前产品仍以用户自备文件作为唯一内容输入。

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 书籍扫描后可以按 `isbn / title` 自动尝试补全元数据 | E2 | 已实现 |
| [x] | 漫画新系列扫描后可以按 `title` 自动尝试补全元数据 | E2 | 已实现 |
| [x] | 论文扫描后可以按 `doi / title` 自动尝试补全元数据 | E2 | 已实现 |
| [x] | 系统已接入书籍元数据 provider：Google Books | E1 | 已注册 |
| [x] | 系统已接入书籍元数据 provider：Open Library | E1 | 已注册 |
| [x] | 系统已接入书籍元数据 provider：Douban | E1 | 已注册；支持 ISBN 抓取、噪声文件名降噪、搜索结果 JSON 选 subject、合集 EPUB 卷号范围聚合、subject 页解析、评分 / 人数 / 条目 ID 和封面 URL 抓取 |
| [x] | 系统已接入漫画元数据 provider：Bangumi | E1 | 已注册 |
| [x] | 系统已接入漫画元数据 provider：MangaDex | E1 | 已注册 |
| [x] | 系统已接入论文元数据 provider：Crossref | E1 | 已注册 |
| [x] | 系统已接入论文元数据 provider：Semantic Scholar | E1 | 已注册 |
| [x] | 系统已接入论文元数据 provider：arXiv | E1 | 已注册 |
| [x] | 用户可以手动刷新书籍元数据 | E1 | 已实现 |
| [x] | 用户可以手动刷新漫画元数据 | E1 | 已实现 |
| [x] | 用户可以手动刷新论文元数据 | E1 | 已实现 |
| [x] | 系统会记录当前元数据来源 | E1 | `metadata_source` 已落库，书籍还会记录 provider ref、评分和评分人数 |
| [x] | 书籍和漫画 library 可以单独配置 metadata provider 顺序 | E3 | Workbench 已按 library 提供 Jellyfin-style metadata downloader 启停和优先级配置；paper library 也支持 metadata provider 顺序 |
| [x] | 书籍和漫画 library 可以单独配置 image fetcher 顺序 | E3 | Workbench 已按 library 提供 image fetcher 启停和优先级配置，允许 metadata 和封面来自不同 provider |
| [x] | library 可以配置刮削写入策略 | E2 | 已支持 `overwrite_unlocked` 与 `fill_missing`，自动抓取和手动 metadata refresh 都会遵守 |
| [x] | 远端封面会下载到 managed thumbnail 路径而不只停留在 provider URL | E2 | metadata refresh 与扫描后的 auto-fetch 现在都会把书籍 / 漫画 cover 落到 `thumbnails/` 并写回 `cover_path`；远端图片请求会带浏览器式 headers 以兼容 Douban 图片域 |
| [x] | 用户可以锁定本地元数据覆盖 | E1 | 已有基础字段 |
| [-] | 锁定状态会在自动抓取和手动刷新时被一致遵守 | E2 | 自动抓取已尊重锁定；手动 refresh job 化后也会在入队前和执行时校验，仍需补更多边界验证 |
| [-] | 用户可以清楚看到元数据来源与当前状态 | E2 | detail 页面已展示 `metadata_source`、最新 refresh 状态、message 和 error code，Workbench 也新增 library 级 provider / image fetcher 配置；完整历史和 provider 结果预览仍不够 |
| [x] | 实例可以按配置启用/禁用具体 metadata provider | E2 | `metadata.providers` 现在会真实控制注册，未启用的 provider 不会被命中 |
| [x] | 实例可以按配置调整多 provider 的优先级顺序 | E2 | 已按 `metadata.providers` 顺序注册并命中 cache |
| [-] | provider 限流策略可以被实例配置 | E2 | 当前只对 Douban 暴露了 rate limit |
| [-] | 用户可以查看元数据刷新历史和结果 | E2 | 通用 jobs 已能看到 `metadata_refresh` 的状态流转，detail 页面 admin 也能看到最新一条结果，但还没有完整历史视图和结果摘要 |
| [-] | 用户可以感知 provider 失败或限流 | E2 | provider 层已开始返回结构化错误码，Douban 可区分连接失败、拒绝访问和限流；Workbench 和 detail 页面能显示最新 job message / error code，但还缺 provider 健康汇总和用户可操作的降级建议 |

### 3.6 Background Work Visibility

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 手动扫描任务会留下可查询的 job 记录 | E2 | 已实现 |
| [x] | 系统能表达任务的基本状态流转 | E2 | queued/running/succeeded/failed |
| [x] | 管理侧可以读取任务列表 | E1 | jobs API 和 Workbench 已接上 |
| [x] | 管理侧可以按 type / status / library 过滤任务列表 | E1 | jobs API 已支持过滤参数 |
| [x] | 自动扫描任务会留下 job 记录 | E2 | 已实现 |
| [x] | watcher 触发的重扫会留下 job 记录 | E2 | 已实现 |
| [x] | 元数据刷新会留下 job 记录 | E3 | 书籍 / 漫画 / 论文的手动 metadata refresh 已统一进入 jobs，并补了 stage / progress / provider-application message |
| [x] | 上传 / 导入会留下 job 记录 | E3 | `upload` 与 `manual_import` 都已统一进入 jobs，并补了 source / target path、stage / progress 和失败 code |
| [x] | 全文提取和缩略图生成会留下 job 记录 | E3 | `thumbnail` / `text_extract` 已进入 jobs，并补了 `generating_thumbnail` / `extracting_text` stage、source / target path 和 retry |
| [-] | 任务可以表达更细的 stage / progress 信息 | E3 | ingest 与 processing 已统一补 coarse-grained stage / progress、source / target、quarantine path 和 error code；cancel 和更细粒度 batch progress 仍未实现 |
| [-] | 用户可以重试、取消或查看失败原因 | E3 | `upload` / `manual_import` / `scan` / `metadata_refresh` 失败 job 都已可 retry，并会暴露 quarantine path / error code；cancel 仍未实现 |

### 3.7 Browse & Discovery

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以浏览书籍内容库 | E2 | Web 已支持 |
| [x] | 用户可以浏览漫画内容库 | E2 | Web 已支持 |
| [x] | 用户可以浏览论文内容库 | E2 | Web 已支持 |
| [x] | 用户可以搜索跨类型内容 | E2 | 已支持；先按馆藏访问权过滤再分页 |
| [-] | 搜索结果在打开前就足够有信息量 | E3 | 当前结果仍然过薄 |
| [ ] | 用户可以按 facet / 条件进一步探索内容 | E3 | 未实现 |
| [-] | 用户可以看到 continue reading | E3 | Dashboard 已补书籍 EPUB/PDF/TXT continue reading，仍未扩到其他内容类型 |
| [x] | 用户可以看到 recent additions / recent activity | E3 | Dashboard 已补最近加入、最近打开和阅读状态摘要，当前仍是首页级 summary，不是完整活动历史页 |
| [ ] | 用户可以搜索全文内容 | E5 | 未实现 |

### 3.8 Content Detail

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 书籍有独立 detail 页面 | E5 | 新 Web 基线已补上 |
| [x] | 漫画有独立 detail 页面 | E2 | 已实现 |
| [x] | 论文有独立 detail 页面 | E5 | 新 Web 基线已补上 |
| [-] | detail 页面能统一展示 resume / metadata / organization / access | E5 | 三类 detail 已展示 metadata、书架与标签和阅读、下载或章节访问；resume 只覆盖书籍 |

### 3.9 Reading Access

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以阅读 EPUB | E3 | Web EPUB reader 已切到独立 route，改为先拉取 archived EPUB 二进制再交给 `epub.js`；首屏 blank / reflow 触发错位、整章跳页以及错误翻页目标等核心问题已修正，当前支持目录跳转、主题/字体调节、serif/sans 字体选择、自动/手动分栏、共享 reader shell 下的键盘翻页基线和 CFI-based resume，并已有针对 `next()/prev()`、“reflow 跟最新 CFI” 以及 iframe 内 `keydown` 转发与 reader shell 回焦点的回归测试，剩余主要是交互打磨和跨浏览器持续验收 |
| [x] | 用户可以阅读 PDF | E3 | 书籍与论文都已切到 dedicated PDF reader route，改为内容优先的 immersive reader chrome，支持 app-controlled pagination、drawer controls、page-based resume；论文 PDF 会在可用时读取 PDF outline 作为左侧目录导航 |
| [x] | 用户可以阅读 TXT | E2 | 书籍 TXT 已补共享 reader route 和 scroll-ratio-based resume，并支持主题、字号、行高、栏宽和 serif/sans 字体选择 |
| [x] | 用户可以阅读漫画章节 | E3 | Manga detail 已提供页面条带式阅读 |
| [x] | 用户可以下载原始文件 | E1 | 后端已支持 |
| [-] | 各阅读器拥有一致的产品外壳和操作模型 | E5 | 书籍 EPUB/PDF/TXT 与论文 PDF reader 已统一到内容优先、顶部/底部常驻的 immersive shell；桌面端键盘翻页、正文点击回收焦点和触摸手势基线已开始收口到共享 shell，但漫画 reader 仍未收敛到同一套外壳，Safari / 移动端等跨浏览器手势也还需继续验收 |

### 3.10 Reading Memory & Cross-Device Continuity

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 系统会记录阅读进度 | E2 | 已实现 |
| [x] | 系统支持批量读取阅读进度 | E1 | 已实现 |
| [x] | 用户可以创建书签 | E2 | 已实现 |
| [x] | 用户可以删除书签 | E1 | 已实现 |
| [-] | 不同格式的位置语义足够稳定供多端复用 | E3 | EPUB/PDF/TXT 已有 CFI/page/scroll JSON，但 transport 仍是未校验 string，缺 schema version 和 manga chapter locator |
| [-] | 用户可以从首页和详情页恢复阅读 | E2 | 书籍 EPUB/PDF/TXT 已支持从 detail 和 dashboard continue reading，但还不是跨类型完整方案 |
| [ ] | 漫画进度附着到具体 Manga Chapter | E3 | 当前 Web 漫画没有章节级 progress/bookmark 闭环 |
| [-] | 论文进度可以从服务端恢复 | E2 | Paper Reader 会读写 page state，但 Detail 与跨设备体验尚未形成完整 Resume |
| [ ] | Reading State 写入具有 revision 与幂等 mutation ID | E5 | 当前为无条件 last-write-wins upsert |
| [ ] | 客户端可以增量拉取 Reading Memory changes | E5 | 缺 change cursor、tombstone 和 delta API |
| [ ] | 系统记录状态来自哪台设备 | E3 | 缺 Client Device 与 last-device 语义 |
| [ ] | 并发或离线修改具有明确冲突策略 | E5 | 当前后写静默覆盖前写 |
| [ ] | 用户可以创建、编辑和删除文本高亮与笔记 | E8 | 尚无 Annotation 领域对象、表或接口 |
| [ ] | PDF Reader 具有可选择文本的 text layer | E5 | 当前主要为 canvas 渲染，不能创建稳定文本高亮 |
| [ ] | PDF Annotation 可以在电脑、手机和 iPad 间同步 | E8 | 依赖 locator、revision、change cursor 和客户端实现 |
| [ ] | PDF 手写以归一化矢量笔迹保存和同步 | E8 | 尚无 Ink schema 或渲染层 |
| [ ] | 文件 revision 改变后能够重映射或隔离旧标注 | E8 | 尚无 Content Revision 与 orphaned annotation 流程 |

### 3.11 Collection Organization

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以创建标签 | E1 | 馆藏内个人标签由用户自建自管；共享标签由管理员维护 |
| [x] | 用户可以给内容打标签 | E2 | 只能使用标签所属馆藏的内容；详情页可直接操作 |
| [x] | 用户可以创建书架 | E1 | 书架在馆藏内创建，默认仅自己可见 |
| [x] | 用户可以把内容加入书架 | E2 | 可从书架页或内容详情页加入 |
| [x] | 用户可以把内容移出书架 | E1 | 已支持 |
| [-] | 用户可以自然地在主路径中使用书架和标签 | E3 | 详情页可操作，馆藏浏览页有入口；搜索和 Dashboard 尚未展示或提供组织动作，也没有批量操作 |
| [x] | 用户可以把标签作为浏览入口 | E3 | 标签内容列表分页返回 ContentSummary，并直接进入 Detail |
| [x] | 每个 Shelf 明确属于一个 Collection 和一个用户 | E3 | `/api/v2` 输出 `collection_id` 与 `owner_user_id`；存储沿用 `library_id` 映射 |
| [x] | Shelf 只能包含所属馆藏中的内容 | E3 | v1、v2 与数据库触发器共同校验；删除内容时清理关联 |
| [x] | 现有跨馆藏 Shelf 具有可审计的拆分迁移流程 | E3 | 迁移 `010` 拆分并记录审计映射；待处理项可由 owner 在 Web 处理 |
| [x] | 全局“我的书架”只是跨馆藏聚合视图 | E2 | 按馆藏分组展示，写操作进入对应馆藏 |
| [x] | 全局“我的标签”只聚合有权访问的馆藏内 Tag | E2 | 只读聚合，每项标明所属馆藏 |
| [x] | Tag 的 Collection / User scope 已经稳定 | E3 | `personal | collection_shared`；旧全局标签已按馆藏拆分为共享标签 |

### 3.12 Operations & Health

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 管理员可以看到扫描状态 | E2 | Workbench 已直接展示 jobs |
| [x] | 管理员可以看到挂载目录健康状态 | E2 | Workbench 已展示 available / missing / invalid / inaccessible 和错误详情 |
| [x] | 管理员可以看到失败文件和隔离区状态 | E3 | Workbench 已新增 dedicated quarantine browser，并展示存在状态、文件数 / 大小、source / target / quarantine path 与 retry |
| [x] | 管理员可以看到上传 / 导入 / processing 状态 | E3 | Workbench 已分开展示 ingest / processing jobs，并覆盖 `upload` / `manual_import` / `thumbnail` / `text_extract` 的 source / target、stage / progress、失败 code 与 retry |

### 3.13 External Client Access

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | Web reference client 可用 | E2 | 已有 |
| [-] | OPDS catalog baseline 可用 | E2 | 已有基础 feed，但 acquisition/cover 链接进入 JWT-only API，普通 OPDS 客户端无法完成下载闭环 |
| [ ] | OPDS 搜索可用 | E3 | 未实现 |
| [ ] | OPDS 分类导航可用 | E3 | 未实现 |
| [ ] | 阅读器客户端兼容性经过系统验证 | E3 | 未实现 |

---

## 4. Web Reference Client Requirements

### 4.1 Product Shell

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以登录 Web 端 | E1 | 已实现 |
| [x] | 用户可以从 Web 端进入馆藏、搜索和工作台主路径 | E1 | 新基线已提供 |
| [x] | Web 端拥有统一的 app shell | E5 | 已完成第一版；当前视觉基线已统一到冷白工作台、深绿选中态和 lucide 功能图标 |
| [x] | Web 端 shell 提供全局搜索入口 | E2 | 共享 top bar 已提供全局 query field，并跳转到 Search 页带入 query |
| [x] | Web 端拥有统一的设计 tokens 与页面原语 | E3 | 已完成第一版 CSS tokens 与 shared primitives；规范见 [Web System](../design/web-system.md) |
| [x] | 当前 Web 页面完成统一视觉翻新 | E3 | 登录、Dashboard、馆藏、搜索、详情页、Reader、Workbench 已完成第一版视觉收口 |
| [x] | Web 导航使用“馆藏 / 书架 / 搜索”的正式术语 | E1 | 导航为馆藏、搜索、书架与标签 |
| [-] | Web 端拥有统一的 loading / empty / error 表达 | E3 | 主要页面已统一，仍未覆盖所有未来页面 |

### 4.2 Home Experience

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 首页可以进入各馆藏 | E1 | 已实现 |
| [x] | 首页是 dashboard，而不是简单入口页 | E3 | 已完成第一版 |
| [-] | 首页可以展示 continue reading | E2 | Dashboard 已补书籍 EPUB/PDF/TXT continue reading，仍未扩到其他内容类型 |
| [x] | 首页可以展示 recent additions / activity | E2 | Dashboard 已展示 recent additions、recently opened 和阅读状态摘要，当前仍以首页 summary 为主 |

### 4.3 Admin Experience

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [-] | 管理员可以管理用户 | E2 | 当前 Workbench 先恢复可见性，增删改 UI 待补 |
| [x] | 管理员可以管理馆藏 | E2 | Workbench 已有 legacy Library create / edit / scan / delete 基线 |
| [x] | 管理员可以从已挂载目录中选择内容来源 | E2 | 已实现路径浏览、来源选择和冲突预检 |
| [x] | 管理员可以给既有馆藏追加 / 移除来源目录 | E2 | Workbench 已接入 per-library ingestion source 创建、删除和监听开关，后端会维护 primary source 并拒绝删除 |
| [x] | 管理员可以查看 jobs | E3 | Workbench 已接入 |
| [x] | 管理端可以查看挂载和来源健康状态 | E2 | Workbench 已展示详细 source status、可读性说明和错误信息 |
| [-] | 管理页整体体验达到工作台级别 | E5 | Workbench 当前视觉已达到统一工作台基线，但批量导入、用户管理和更完整失败排查能力仍偏薄 |

### 4.4 Reading Journeys

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | Web 端具备书籍 detail surface | E2 | 已实现 |
| [x] | Web 端具备论文 detail surface | E2 | 已实现 |
| [x] | Web 端具备漫画 detail + chapter preview surface | E2 | 已实现 |
| [x] | Web 端 detail 页面会展示当前 metadata source | E1 | 书籍 / 漫画 / 论文 detail 已统一展示 |
| [x] | 管理员可以在 detail 页面触发 metadata refresh | E2 | 三类 detail 已统一接入 refresh action |
| [-] | 管理员可以在 detail 页面查看 metadata refresh 历史结果 | E2 | 当前只展示最新一条 refresh job/message/error code，没有完整历史列表 |
| [x] | 书籍遵循 browse -> detail -> read | E5 | EPUB/PDF/TXT 书籍已统一到 detail -> shared reader route |
| [x] | 论文遵循 browse -> detail -> read | E5 | 论文 detail 和 shared reader route 都已接通 |
| [-] | Web 端阅读路径在三类内容间保持一致 | E3 | 书籍与论文已经统一到 detail -> dedicated reader route，漫画 reader 和整体交互细节仍待继续收敛 |

### 4.5 Collection Organization Journeys

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 用户可以在 Web 端管理书架 | E2 | 支持创建、重命名、可见范围、排序和删除 |
| [x] | 用户可以查看书架详情 | E2 | 一次请求返回有序 ContentSummary |
| [x] | 用户可以在内容主路径中使用书架动作 | E2 | 三类详情页可加入、移出或新建书架 |
| [x] | 用户可以在内容主路径中使用标签动作 | E2 | 三类详情页可添加或移除标签 |
| [x] | 用户可以从标签开始浏览内容 | E3 | 馆藏页、聚合页和内容标签链接都进入标签结果 |
| [x] | 用户从某个馆藏进入该馆藏的书架 | E3 | 馆藏浏览页和详情页都链接到该馆藏的书架与标签 |
| [x] | 馆藏内书架不展示或接收其他馆藏内容 | E2 | 加入内容只列出本馆藏内容，服务端拒绝跨馆藏 item |

---

## 5. Future Client Readiness

| 状态 | 产品能力 | E | 说明 |
|---|---|---:|---|
| [x] | 标准化产品与平台契约文档已成形 | E2 | 已按 product/contracts/architecture/design/delivery 分层 |
| [-] | 内容 summary / detail 契约足够稳定供新端使用 | E5 | Shelf 与 Tag 结果已返回 ContentSummary，其中 `links` 暂时指向 v1；Catalog v2 与 ContentDetail 尚未实现 |
| [-] | Reading Memory 契约足够稳定供新端使用 | E5 | 目标模型已文档化，接口仍缺 revision、cursor、annotation 和 device |
| [ ] | Android client readiness 达到可启动开发 | E5 | 未验证 |
| [ ] | iOS client readiness 达到可启动开发 | E5 | 未验证 |
| [ ] | E-reader / OPDS client readiness 达到可启动验证 | E3 | 未验证 |
