# Server Architecture Draft

> 状态：Draft v0
>
> 目的：把 `xrxtzz_reader` 作为自托管服务端时最重要的运行时约定写清楚，包括内容来源、文件生命周期、存储布局、Docker 挂载和处理链路。

---

## 1. 前提

这个项目首先是一个用户自部署、子托管的阅读平台。

- 用户自己在本机、NAS、家庭服务器或私有主机上运行 server
- Web / iOS / Android / 电子阅读器客户端连接用户自己的实例
- 平台不提供电子阅读材料资源
- 所有内容都由用户自己挂载、上传或手动导入

因此服务端设计的重点不是“如何运营内容目录”，而是：

- 如何安全地接入用户文件
- 如何把文件转换成稳定的 catalog / detail / reader 资源
- 如何在 Docker / 本地环境中稳定挂载和消费这些文件

---

## 2. 服务端需要管理的两类存储

### 2.1 App-Managed Data Root

这是应用自己管理的工作区，建议在 Docker / 本地部署中固定为单独根目录，例如：

- `/data`

当前基线里，这个目录至少承载这些持久化内容：

- `reader.db`
  持久化数据库
- `search.bleve`
  搜索索引
- `thumbnails/`
  封面、缩略图等派生资源
- `derived/text/`
  提取后的全文等派生文本
- `config/config.yaml`
  可选配置文件；如果存在，会在默认启动路径中被读取

后续扩展时，也建议继续把这些目录放在 `/data` 下：

- `staging/uploads/`
  上传文件的暂存区
- `work/jobs/`
  处理中间产物与任务工作区
- `quarantine/`
  无法识别、冲突或待人工处理的文件

原则：

- 应用可自由写入这里
- 上传和处理中间态都应该先落这里
- 派生资源应尽量放这里，而不是回写用户原始目录
- 本地开发的 `./data` 与容器内的 `/data` 应尽量保持同一语义

### 2.2 User-Provided Library Roots

这是用户提供给平台消费的内容目录，建议在容器内挂载到稳定前缀，例如：

- `/books`
- `/manga`
- `/papers`

原则：

- 这些路径是 server / container 可见路径，不是宿主机任意路径字符串
- library 配置里记录的 `path` 应使用这里的容器内路径
- 默认把它们视为用户内容根，而不是应用工作区
- 是否允许写入，由 library 的 `writable` 和 `import_policy` 决定

---

## 3. Docker / 本地部署约定

目标上应稳定一条简单规则：

- 一个 app-managed data volume
- 零到多个 user-provided library mounts

示意：

```yaml
services:
  reader:
    image: xrxtzz/reader:latest
    volumes:
      - ./data:/data
      - ~/Reader/books:/books
      - ~/Reader/manga:/manga
      - ~/Reader/papers:/papers
    environment:
      - READER_MEDIA_ROOTS=/books,/manga,/papers
```

这个约定背后的产品意义是：

- 用户很容易理解“哪些目录是我的书，哪些目录是应用自己的数据”
- 迁移实例时，只需要迁移 app data 和 library mounts
- 后端不需要猜宿主机路径，只消费容器内稳定路径
- 配置文件如果需要持久化，也和数据库、索引一起放在 `./data`

明确规则：

- `CreateLibraryRequest.path` 应填写容器内路径，例如 `/books`
- 不要把宿主机路径直接写进平台文档或前端逻辑
- Docker、原生运行、未来 systemd 部署都应遵守“server-visible path”语义

### 3.1 Config Lookup

默认配置查找顺序应明确为：

1. 如果显式设置 `READER_CONFIG`，读取它
2. 否则读取 `${runtime_root}/config/config.yaml`
3. 如果该文件不存在，则继续使用默认值 + 环境变量

这条规则的含义是：

- `config.yaml` 是可选的静态配置输入，不是启动前提
- 默认部署不需要额外挂载 `/config`
- 本地开发与 Docker 都围绕同一个 `runtime_root` 工作

---

## 4. Library 与 Source 的服务端模型

### 4.1 Library

`Library` 是逻辑集合，也是默认导入目标。

它至少要表达：

- 内容类型
- 浏览上下文
- 容器内根路径
- 是否允许写入
- 使用何种导入策略
- 是否允许扫描后自动抓取 metadata
- library 级 metadata provider 顺序
- library 级 image fetcher 顺序

这些 metadata/image 选择不替代实例级 `metadata.providers` 配置。实例配置决定“哪些 provider 被注册”；library 配置决定“在当前 library 内按什么顺序尝试 metadata downloaders / image fetchers”。

### 4.2 Source

服务端需要明确三类 source：

- `watch_folder`
  扫描或 watcher 发现用户已放入挂载目录的文件
- `upload`
  用户经 Web 或未来客户端上传到 staging 的文件
- `manual_import`
  管理员在 server 所在机器上显式触发的导入

当前基线已经支持的最小形态是：

- 从 mounted source 中挑选文件或漫画目录
- 从 Web admin / future client 上传单个文件到 `staging/uploads`
- 导入到一个目标 library
- 按该 library 的 `import_policy` 执行 `copy / move / hardlink`
- 记录 `manual_import` / `upload` job
- 导入完成后触发目标 library 的扫描发布

这还不是完整 intake pipeline：

- upload 还只有 direct multipart + single-file baseline
- staging 目前主要覆盖 `staging/uploads`，失败 upload 会转入 `quarantine/`
- upload / manual import 已补 fingerprint conflict guard，books / papers scan 也会按 fingerprint 复用既有记录；manga series directory 也开始记录 fingerprint 并用于 duplicate / rename reconcile
- scan 会跳过隐藏目录和常见生成 / 依赖缓存目录，避免自托管实例误选 repo 根目录时把 `node_modules`、`.gomodcache`、`dist/build` 等内容当成阅读材料发布
- scan / `upload` / `manual_import` / `metadata_refresh` / `thumbnail` / `text_extract` 已统一进入 jobs，并补 coarse-grained stage / progress、source / target、quarantine path、failure code 和 retry baseline
- processing v1 当前会在 scan 成功后自动补齐缺失或过期的 derived thumbnail / text 任务；缩略图会落到 `thumbnails/`，全文提取会落到 `derived/text/`
- Workbench 已把 ingest jobs 与 processing jobs 分开展示，并提供 dedicated quarantine browser 与 retry 入口

### 4.3 Import Policy

建议至少约定四种策略：

- `reference`
  只引用挂载目录中的原始文件，不搬运
- `copy`
  从 source 复制到目标 library
- `move`
  从 source 移动到目标 library
- `hardlink`
  条件允许时使用硬链接

默认建议：

- watch-mounted library 使用 `reference`
- Web upload 默认进入 `copy` 或 `move` 到目标 library
- 只有明确可控时才启用 `hardlink`

---

## 5. 文件生命周期

服务端不应把扫描、上传、导入写成三套互不相干的逻辑。目标上，它们应汇入同一条 intake pipeline。

### 5.1 Intake

输入来源：

- watcher / scan 发现文件
- upload 接收文件
- manual import 选择文件

输出：

- 创建 job
- 记录 source、target library、初始文件信息

当前 watcher 基线的目标行为是更接近 Jellyfin 那种 real-time monitoring：

- watcher 负责自动感知 mounted library 下的文件系统变化
- 它主要服务于 `scan_mode=auto` 的 library
- 它应递归覆盖 library 下的子目录，而不只是根目录
- `create / write / remove / rename` 都会触发对应 library 的重扫
- 定时 `Scan Library` 仍然保留，作为不支持文件事件的挂载方式的兜底

这条链路仍有明确前提：

- 它依赖底层文件系统事件能力，而不是轮询
- 某些网络挂载、对象存储映射或不支持原生 watcher 的方案上，只能依赖定时扫描

### 5.2 Staging

对 upload 和部分 import 场景，文件先进入 staging。

目的：

- 避免未处理完成的文件直接进入 catalog
- 为清洗、识别、病毒扫描或格式判断预留空间
- 失败时可以隔离，而不是污染正式 library

### 5.3 Identify / Normalize

这里处理：

- 文件格式识别
- 基础命名清洗
- 类型归类
- 重复检测
- 需要时的目标路径决策

### 5.4 Extract / Enrich / Derive

这里处理：

- 结构化 metadata 提取
- 外部 metadata enrich
- 封面、缩略图、页图、全文等派生资源生成

### 5.5 Publish / Index

当内容达到可消费状态后，再：

- 写入 catalog records
- 建立 reading assets
- 更新搜索索引
- 生成可用于 detail / reader / OPDS 的 links

### 5.6 Retry / Quarantine

失败内容不能直接消失。

至少要有：

- 失败状态
- 错误消息
- 可重试入口
- quarantine 目录或记录

当前 baseline 已经包括：

- failed `upload` / `manual_import` 在有 managed target 时会留下 quarantine path
- `scan` / `upload` / `manual_import` / `metadata_refresh` 失败 job 都可以 retry
- Workbench 有 dedicated quarantine browser，可看到隔离文件是否仍然存在、大小 / 文件数和 source / target / quarantine 路径

---

## 6. 内容标识与路径规则

服务端最容易踩坑的一点，是把“文件路径”直接当成“内容身份”。

目标规则：

- 内容身份不等于宿主机绝对路径
- 普通客户端永远不直接依赖磁盘路径
- 数据库存储优先使用 `library_id + relative_path + file fingerprint`

建议的最小 fingerprint：

- relative path
- file size
- mtime
- hash

这带来的好处：

- library root 改挂载前缀时更容易迁移
- 同一 library 内重命名 / 移动更容易做 reconcile
- 客户端可以稳定依赖 content id，而不是 path

---

## 7. 资源服务与消费方式

平台真正暴露给客户端的应该是逻辑资源，而不是本地文件系统。

客户端消费：

- cover link
- detail payload
- download link
- stream link
- manga page list / page image
- OPDS acquisition

服务端负责：

- 把 content id 映射到原始文件或派生资源
- 控制鉴权
- 决定是否走原始文件、缓存文件、派生文件

约束：

- 不把本地路径泄漏成普通客户端的稳定依赖
- 即使内部改了存储布局，也尽量保持 logical links 稳定

---

## 8. 运维与可观测性

如果这个平台要长期跑在用户自己的机器上，服务端必须让“系统正在做什么”可见。

至少应有：

- 扫描状态
- upload / import / processing job 状态
- 最近失败
- 路径不可访问或挂载失效提示
- 可重试动作

进一步应有：

- orphaned derived assets 清理策略
- staging 过期文件回收
- job 历史与摘要

---

## 9. 当前仓库已经落地的服务端约定

当前实现已经把这些服务端约定从文档目标推进成第一版基线：

1. app-managed data root 已成为正式配置概念，数据库、搜索索引、缩略图、staging、quarantine 和 derived text 都围绕 runtime root 工作。
2. library path 已按 server-visible / container-visible 路径处理，并受 `READER_MEDIA_ROOTS` 限制。
3. library 已有 `writable`、`import_policy`、`scan_mode`、library 级 metadata downloader / image fetcher 配置。
4. `scan`、`upload`、`manual_import`、`metadata_refresh`、`thumbnail`、`text_extract` 已共享正式 job state，而不是只返回 ack。
5. `staging/uploads`、`derived/text`、`thumbnails`、`quarantine` 已有明确目录职责，并进入 Workbench 可观测面。
6. admin 侧已展示挂载校验、路径状态、任务状态、失败项、quarantine 状态和 retry 入口。

剩余重点不是重新证明这些概念，而是继续补齐：

- cancel
- staging 过期文件回收
- orphaned derived assets 清理策略
- 更细粒度的 batch ingest / processing progress
- job 历史摘要和更结构化的失败原因

---

## 10. 与其他文档的关系

- 产品定位与仓库边界：见 `docs/core-design.md`
- 平台领域模型与能力面：见 `docs/platform-contract.md`
- 接口 payload 结构：见 `docs/interface-schema.md`
- 路线排序：见 `docs/roadmap.md`
- 执行 backlog：见 `docs/todo.md`
