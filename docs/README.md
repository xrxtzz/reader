# 文档索引

当前项目的产品、规划与执行类文档统一收敛在 `docs/` 目录。

这些文档描述的是两个同时成立的事实：

- 产品层面：`xrxtzz_reader` 的长期形态是一个多客户端的私有阅读服务
- 仓库层面：当前仓库直接维护的是 backend + web reference client

## 文档结构

- [core-design.md](core-design.md)
  说明项目的产品定义、仓库边界、信息架构、设计方向与质量门槛。
- [roadmap.md](roadmap.md)
  说明里程碑顺序、范围、关键任务与退出条件，包含未来多端接入准备。
- [system-feature-breakdown.md](system-feature-breakdown.md)
  从初期目标出发，系统性拆解自托管运行时、内容接入、metadata、阅读、组织、运维和多端接入等能力面，并梳理当前尚未完成的目标功能。
- [platform-contract.md](platform-contract.md)
  说明当前仓库对 Web、未来原生客户端和阅读器平台最需要稳定的领域模型、能力面和平台契约草稿。
- [interface-schema.md](interface-schema.md)
  说明平台接口的目标 payload schema 草稿，用于约束 backend、web 和未来客户端的结构设计。
- [server-architecture.md](server-architecture.md)
  说明自托管服务端的部署模型、内容来源、存储布局、Docker 挂载约定与导入处理链路。
- [web-design.md](web-design.md)
  说明 Web reference client 的设计风格准则、页面模板、阅读体验、生成式视觉工作流与设计参考筛选规则。
- [checklist.md](checklist.md)
  作为主 checklist，按端 / 模块维护功能覆盖、状态和工作量估算。
- [todo.md](todo.md)
  旧 TODO 说明文件，已退役，不再作为主跟踪文档。

## 使用规则

- 产品判断以 `core-design.md` 为准。
- 阶段排序以 `roadmap.md` 为准。
- 系统能力地图、目标差距和后续功能拆解以 `system-feature-breakdown.md` 为准。
- 客户端资源模型、领域对象和平台能力判断以 `platform-contract.md` 为准。
- 具体 payload / envelope / interface 设计以 `interface-schema.md` 为准。
- 服务端运行时、存储、挂载、导入处理约定以 `server-architecture.md` 为准。
- Web 视觉语言、页面模式、交互风格、生成式视觉资产工作流和设计参考筛选以 `web-design.md` 为准。
- 功能覆盖、状态和工作量跟踪以 `checklist.md` 为准。
- `todo.md` 仅保留为退役说明，不继续维护实际任务。
- 如果某项工作属于未来独立仓库中的 iOS / Android / 阅读器客户端实现，不应直接混入当前仓库 backlog。
- 新增规划类文档时，优先放在 `docs/`，避免再次散落到仓库根目录。
