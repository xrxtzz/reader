---
status: normative
scope: target
owner: server
last_verified: "2026-07-10"
supersedes:
  - docs/server-architecture.md
---

# 服务端运行时与存储架构

## 1. 前提

`xrxtzz_reader` 是用户自托管服务。平台不提供电子阅读材料，服务端只处理用户自行挂载、上传或导入的文件。

服务端必须同时满足：

- 用户内容不被锁进应用私有目录。
- 数据库、索引、缓存和阅读记忆可以统一备份。
- 普通客户端不需要理解宿主机或容器路径。
- Collection 的身份不随目录移动而改变。
- 扫描、导入和派生处理可观测、可恢复。

正式产品术语见 [产品术语](../product/terminology.md)。当前代码中的 `Library` 映射见 [Legacy Compatibility](../contracts/legacy-compatibility.md)。

## 2. 两类存储边界

### 2.1 App-managed data root

由应用管理，建议容器内统一为 `/data`：

```text
/data/
├── reader.db
├── search/
├── thumbnails/
├── derived/
│   ├── text/
│   └── annotations/
├── staging/
│   └── uploads/
├── quarantine/
├── sync/
└── config/
    └── config.yaml
```

职责：

- SQLite 数据库和迁移状态
- 搜索索引
- 缩略图与可重建派生资源
- 上传暂存区
- 隔离文件
- Reading Memory 与同步游标需要的服务端数据
- 实例配置

应用必须区分：

- 必须备份：数据库、配置、不可重建的标注或用户数据。
- 建议备份：隔离区和操作历史。
- 可重建：搜索索引、缩略图和可重复生成的全文派生物。

### 2.2 User-provided media roots

由用户挂载，应用只在允许边界内创建 Collection Source：

```text
/media/books
/media/manga
/media/papers
/imports
```

要求：

- 配置值和 API 中的路径使用 server/container-visible 语义。
- Collection Source 必须位于声明过的 media root 内。
- 路径比较必须经过规范化，并防止软链接逃逸。
- 是否允许写入由 Source 的实际权限和策略共同决定，不能只信任声明值。
- 普通阅读客户端不得依赖或看到真实文件系统路径。

## 3. Collection 与 Source

### Collection

Collection 是产品层的“馆藏”，同时承担：

- 内容归属边界
- 浏览上下文
- 访问控制边界
- 默认接入与元数据策略边界
- 运维对象

Collection ID 必须稳定，不能由路径或显示名称推导。

### Collection Source

一个 Collection 可以拥有多个 Source：

- `watch_folder`：持续扫描或监听的目录
- `managed_folder`：平台管理、可作为上传或导入落盘目标的目录

Source 具有：

- `collection_id`
- container-visible path
- mode
- writable
- import policy
- watch enabled
- health
- primary/secondary role

Primary Source 是默认扫描上下文，并在其可写时作为默认落盘目标；它不是 Collection 的身份。移动或增加 Source 不应创建新的 Collection。

`scan`、`watcher`、`upload` 和 `manual_import` 是一次请求或 Job 的 IntakeChannel。Upload 先进入 staging，manual import 可以读取允许的 import root；它们都可以引用目标 Source，但本身不是持久化 Source 类型。

## 4. 路径与内容身份

数据库中的内容身份不得直接等同于绝对路径。至少应由以下信息共同支撑：

- Collection ID
- 相对路径
- 文件大小
- 内容 fingerprint/checksum
- 资源 revision

目标行为：

- 同一 Collection 内的重命名和移动尽量复用原 Catalog Item。
- 文件内容改变时产生新的 Content Revision，而不是让既有批注静默错位。
- Collection 删除、内容迁移和文件替换必须定义派生资源与 Reading Memory 的生命周期。
- 客户端只消费内容 ID 和资源链接，不拼接磁盘路径。

## 5. 配置查找

推荐优先级：

1. 显式 `READER_CONFIG`
2. `${runtime_root}/config/config.yaml`
3. 环境变量覆盖
4. 安全默认值

核心配置面：

- runtime root
- media roots
- listen address/port
- initial admin bootstrap
- metadata providers
- scan scheduling and concurrency
- public base URL
- session and secret configuration

Secret 不应写入可提交的示例配置；生产部署必须支持持久化、轮换和恢复。

## 6. Docker 与本地运行约定

Docker 示例应显式分离：

```yaml
volumes:
  - ./data:/data
  - /host/books:/media/books:ro
  - /host/imports:/imports:rw
```

原则：

- `/data` 是应用数据，不是用户馆藏来源。
- 只读媒体目录适合 reference/watch；upload、copy、move、hardlink 需要可写目标。
- Docker 与本地开发共享相同路径语义。
- Compose 不应把某个具体 Collection 写死进镜像或启动参数。

## 7. 资源服务

服务端面向客户端提供逻辑资产：

- cover
- download
- inline stream
- manga page list/page image
- derived text where authorized
- annotation sync payload
- OPDS acquisition

要求：

- 所有资源遵守 Collection 访问控制。
- Range、缓存与内容类型语义稳定。
- OPDS acquisition 的鉴权必须与 feed 客户端兼容，不能只返回另一个鉴权体系下的不可用链接。
- 未来 signed URL 只能作为新增机制，不能破坏稳定资源身份。

## 8. 备份、恢复与迁移

最低备份集：

- 数据库
- 配置
- Reading Memory 和 Annotation 数据
- 无法重新获得的用户写入资产

恢复流程必须能够：

1. 恢复 runtime data。
2. 重新挂载 media roots。
3. 校验 Collection Sources。
4. 重建可重建索引和派生资源。
5. 保持 Collection ID、Reading Unit ID 和 Annotation anchor 关系。

路径改变不应强迫用户丢失进度、书签和标注。

## 9. 可观测性与生命周期

服务端应提供：

- liveness/readiness
- Collection Source health
- job queue health
- metadata provider health
- storage capacity and permission checks
- backup status
- graceful shutdown
- 启动时恢复未完成任务

具体接入与处理状态机见 [Ingestion & Processing](ingestion-processing.md)，产品完成状态见 [Checklist](../delivery/checklist.md)。
