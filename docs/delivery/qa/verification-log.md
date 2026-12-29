---
status: evidence
scope: evidence
owner: quality
last_verified: "2026-12-29"
supersedes:
  - docs/user-story-audit.md
---

# Verification Log

本文件记录实际执行过的验证与发现的问题。它不是功能状态事实源；功能覆盖变化必须同步到 [Checklist](../checklist.md)。

## 1. 当前自动化基线

| 日期 | 范围 | 结果 | 证据 |
|---|---|---|---|
| 2026-12-29 | Go 全量测试 | 通过 | `go test ./...`、`go vet ./...` |
| 2026-12-29 | Web 单元与组件测试 | 通过 | `npm test -- --run`，13 个文件、76 个用例通过 |
| 2026-12-29 | Web 构建与 lint | 通过 | `npm run build`、`npm run lint` |
| 2026-12-29 | 用户故事 HTTP E2E | 通过 | `scripts/e2e-user-stories.mjs` 使用 `testdata/fixtures`，29 项检查通过 |

## 2. 2026-07-01 用户故事核查记录

这是当时本地工作区上的历史记录。其中 organization 接口与页面没有进入仓库，R10 的用例数也不对应当前基线。

| 轮次 | 范围 | 结果 | 备注 |
|---|---|---|---|
| R0 | 用户故事表初始化 | 通过 | 按 routes、pages 和 API client 建立初始覆盖表。 |
| R1 | Go test、Web test/build/lint | 通过 | Go 全包与 Web 自动化通过。 |
| R2 | 本地 HTTP E2E 主路径 | 通过 | 覆盖 auth、sources、libraries、scan、books、search、progress、organization、jobs、quarantine、OPDS feed。 |
| R3 | 权限与书签 HTTP E2E | 通过 | 覆盖 bookmark、users、private library access。 |
| R4 | 扩展 HTTP E2E 首测 | 失败 | 暴露 library delete fixture 冲突及权限/索引问题。 |
| R5 | 扩展 HTTP E2E 修复后复测 | 通过 | 覆盖 book/paper/manga scan、detail、update、search、progress、bookmark、organization、manga pages、delete、quarantine。 |
| R6 | 修复后全量自动化 | 通过 | Go、Web test/build/lint 通过。 |
| R7 | Browser 手工首测 | 阻塞 | 当时 Browser 工具初始化失败，未形成真实点击截图证据。 |
| R8 | UI 自动化补测 | 通过 | Shell、Search 和 Reader 覆盖增加。 |
| R9 | Browser 最小化重试 | 阻塞 | 同一工具级错误。 |
| R10 | UI 自动化扩展 | 通过 | Login、Collections、LibraryView 覆盖增加；累计 69 个用例。 |
| R11 | 后端最终复测 | 通过 | `go test ./...`。 |

## 3. 已修复问题证据

### QA-002 内容权限与索引一致性

曾发现：

- 非管理员内容更新可能先写入再返回拒绝。
- Paper citations 缺 Collection access 校验。
- 内容更新后 Search index 不同步。

修复后由 R5/R6 覆盖：非管理员写入被拒绝且不产生副作用，引用遵守访问控制，更新后的标题可以被搜索命中。

### QA-003 馆藏访问控制与多来源监听

2026-12-29 验证：

- Go 测试覆盖进度、书签的存在性与访问校验（书架和标签见 QA-004），非管理员馆藏响应不含 `path` / `sources`，搜索在分页前过滤。
- 无头 Chrome 实际操作：错误密码留在登录页并显示错误；馆藏列表和浏览页不显示存储路径；Workbench 只改名称时不提交授权字段，切换为指定用户可见时从空名单开始保存。
- Workbench 新增来源后，放入该目录的新文件无需重启即被 watcher 扫描入库；来源监听开关会持久化。
- 两个读者账号分别验证私有馆藏在列表、详情、阅读器和搜索中的可见性。
- `TestOPDSCatalogAdminSeesPrivateLibraries` 验证：私有馆藏没有 `library_access` 记录时，管理员的书籍列表计数和 OPDS 目录都包含其中的书，普通读者两者都看不到。

### QA-004 馆藏内书架与标签

2026-12-29 验证：

- `internal/db/organization_migration_test.go` 覆盖 Shelf 的单馆藏、跨馆藏、空、孤儿和访问冲突，以及 Tag 的单馆藏、跨馆藏、未使用、孤儿和归一化重名，并验证迁移回滚。
- `TestCollectionScopedOrganizationMigrationAvoidsExistingSuffixes` 验证：同一馆藏已有 `One`、`one`、`one (2)`、`one (3)` 时，迁移把重复的 `one` 改成 `one (4)`，唯一索引可以建立。
- `internal/server/organization_test.go` 覆盖访问校验、跨馆藏拒绝、私有书架与个人标签隔离、共享标签权限、排序、v1 adapter 和迁移待处理队列。
- HTTP E2E 对书籍、漫画和论文分别创建并关联书架和标签，检查书架详情与标签结果返回 ContentSummary。
- 无头 Chrome 在升级旧数据库后的实例上实际操作：处理迁移待处理项；从馆藏浏览页进入书架并新建、加入、排序、改名、移出和删除；三类详情页加入书架并打标签；按标签浏览；普通读者看不到他人的个人标签和私有书架，他人公开书架只读。打开书架时没有逐项请求内容详情。

## 4. 当前证据缺口

- OPDS E2E 只验证 feed，没有验证普通客户端沿 acquisition link 完成下载；代码审计表明当前 feed Basic Auth 与 JWT-only 文件路由尚未闭环。
- 尚无真实手机、iPad 或电子书设备的跨设备 Reading Memory 验证。
- 尚无 Manga Chapter progress、Annotation、PDF text layer 或 Ink 的实现证据。
- 当前 Web 自动化不能替代 Safari、触摸、窄屏和真实电子书客户端验收。

## 5. 文档重构记录

2026-07-10 完成文档事实源重构：正式术语改为 Collection / 馆藏，Shelf 定义为馆藏内用户实体，Reading Memory 升级为核心产品域。此项只修改文档，不改变代码覆盖状态。
