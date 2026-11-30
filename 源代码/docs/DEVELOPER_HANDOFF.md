# Sidera 开发交接

基线：2026-12-01。Sidera 是 Windows 本地优先的科研桌面应用，包括论文库、PDF 阅读与引用定位、科研 Agent、热点星图及武汉大学机构题录／摘要入口。

## 项目最终目标

把 Sidera 做成一个本地优先、可接入机构资源、全文证据可追溯的科研工作环境。界面以沉浸式星空中的 Agent 对话为入口，把「发现论文 → 审查并导入题录 → 阅读已有全文 → 按范围检索证据 → 比较、分析和输出报告」串成同一个工作流。热点星图既能帮助浏览知识结构，也应显示真实建模进度；只有提交成功的结果才成为新的已保存星图。最终验收要求用户能从结论回到准确的论文版本、页码和原文，知道哪里只有摘要、哪里缺少证据；涉及写入、高风险操作或数据外发时，仍由用户掌控。不要把机构接入做成整站套壳、资源镜像或默认批量下载。

## 截至目前完成的工作

| 工作线 | 已实现与验证边界 |
| --- | --- |
| 论文工作台和导入 | 本地 SQLite 题录、项目范围查询、导入审查、提交账本与安全回滚；主库为 schema 14。历史默认库快照只用于新建库或隔离验证。 |
| 热点与可视化 | 阶段 7 已有建模事件、暂停／取消、提交和星图刷新，本地小规模收口；阶段 8 已实现部分播放／结果浏览。大库、画面和实际交互仍有独立验收门。 |
| PDF 与研究证据 | 精确文档版本、页码／高亮引用、阅读位置、选段生成可编辑草稿、文档索引和按需 OCR。原生样本已验证部分引用定位与“依据不足”行为；不将引用正确等同于回答准确。 |
| 科研 Agent 和工作区 | 会话历史、流式输出、停止／重发、普通 A/B 会话后台生成。跨项目／库会撤销旧任务和审批；返回时按会话恢复未发送草稿和有效范围，失效范围不允许静默变成无范围发送。重启保留历史，不恢复临时草稿／范围或旧审批。部分边界已有原生有界结果。 |
| 机构题录／摘要 | 已实现新检索、候选精确读取、历史摘要复用、原始记录导航与结构化引用。选定样本验证过历史摘要引用和证据校验，不代表新检索、所有登录分支、全文获取或模型措辞均通过。 |
| Windows 交付 | 构建和打包与原生验收分开。预发布基线已通过 TypeScript／Vite、Rust 工作区检查与 406 项核心测试；两种安装形式与内置资源的验证见下方和 [当前状态](STATUS.md)。 |

## 当前未完成的任务与建议接手顺序

1. **先验新机器真实安装和首启。** 核对包和源码指纹，用新的库目录创建 Full 默认库，确认题录、热点和历史快照可打开；测正常退出和重进。不要在唯一正式库上做验证。
2. **补齐工作区和认证的未命中分支。** 重点是“普通流式生成尚未结束时切库”以及“同一次认证等待中由用户登录后原任务继续”。已通过的切项目、失效范围与正常重启不作为新欠账。不要通过反复发模型问题、清登录或代批权限碰时机。
3. **收口证据问答质量。** 用固定论文版本和材料，逐条检查引用、数值、公式和来源层级。区分宿主传递／编号错误与模型措辞错误；保留历史失败，不硬编码论文答案。历史摘要定向证据复验已有有界结果，整体质量仍未全面验收。
4. **补本地响应基线，再做视觉。** 区分冷打开与缓存、工具切换与本地响应、模型／网络等待；已有少量记录，不宣称性能达标。功能门收口后再集中调整研究工具面板和星图，不把美术迭代混进功能修复。

当前是**可交付的开发预发布**，不是稳定版。阶段 8／M4 未完成；待验和历史结果以 [路线图](ROADMAP.md) 与 [当前状态](STATUS.md) 为准。

## 从哪个版本开始

- 接着开发：从 `codex/sidera-m2-rag` 创建自己的分支。不要从 `main` 起步。
- 对照 2026-12-01 交付的程序：`v0.22.0-beta.4` 标签指向 `fdc1bb3570d98759918b5630027b8b4ab1b580cf`。这次交付时，开发分支在该标签之后只新增文档记录，程序和依赖相同。旧 `b9868ad` Full Demo 也显示 beta.4，但不是同一份代码。
- 查看 [项目目标](PROJECT.md)、[路线图](ROADMAP.md)、[当前状态](STATUS.md)、[剩余验收](SIDERA_REMAINING_ACCEPTANCE.md) 和 [详细开发记录](DEVELOPMENT.md)。部分历史证据由维护者本地保存，未随公开源码分发。

## Windows 本地开发

需要 Git、PowerShell 7、Node.js、pnpm、Rust MSVC x64、Visual Studio C++ 构建工具及 Windows SDK、WebView2 Runtime。交付构建使用 Node.js 24.14.1、pnpm 11.11.0、Rust 1.96.1（`x86_64-pc-windows-msvc`）。建议克隆到较短的路径；深目录可能导致 SQLite 迁移备份路径过长。

```powershell
git clone --branch codex/sidera-m2-rag https://github.com/SZYWAH/research-hotspots-desktop.git
Set-Location .\research-hotspots-desktop
git switch -c feature/my-change
Set-Location .\源代码
pnpm install --frozen-lockfile
pnpm dev:desktop
```

开发启动前先退出其他 Sidera 实例，保持 `127.0.0.1:5174` 未被旧开发服务占用。首次启动指向专用空白测试库，或使用可丢弃的测试库副本。不要把开发版直接指向唯一的正式论文库。模型问答用自己的连接；机构检索须满足机构访问条件，不会随安装包获得登录状态。不要把 `.env`、密钥、Cookie 或个人数据库提交到 Git。

## 代码入口与验证

| 要改的功能 | 从哪里看 |
| --- | --- |
| 对话、工具栏、阅读区与范围选择 | `src/components/AgentResearchTools.tsx`、`src/components/AgentResearchReader.tsx`、`src/lib/sideraConversations.ts` |
| PDF 阅读、证据、引用跳转 | `src/components/DocumentReaderShell.tsx`、`src/lib/documentReaderDesktopService.ts`、`src-tauri/src/sidera_documents.rs`、`src-tauri/src/sidera_document_protocol.rs` |
| 研究 Agent、会话与工具取消 | `src-tauri/src/sidera_pi_runtime.rs`、`src-tauri/src/sidera_pi_sessions.rs`、`src-tauri/src/sidera_tool_lifecycle.rs` |
| 机构在线检索 | `src/lib/sideraInstitution.ts`、`src-tauri/src/sidera_institution_runtime.rs`、`src-tauri/core/src/whu_structured_discovery.rs` |
| 本地库、SQLite 迁移及热点建模 | `src-tauri/core/src/lib.rs`、`src-tauri/core/src/agent_store.rs`、`src-tauri/src/lib.rs`、`src/visuals` |
| Windows 构建与资源核验 | `scripts/windows_release.mjs`、`scripts/windows_release_audit.mjs`、`src-tauri/tauri*.conf.json` |

在 `源代码` 下按改动范围运行：

```powershell
pnpm audit:version-alignment
pnpm audit:agent-research-workspace
pnpm audit:sidera-document-reader-r2
pnpm build
cargo check --workspace --manifest-path src-tauri/Cargo.toml -j 1
cargo test -p research-hotspots-core --lib --manifest-path src-tauri/Cargo.toml -j 1 -- --test-threads=1
```

`--lib` 运行核心单元测试；另有依赖独立库副本的集成测试，不应拿正式库填环境变量。把自动检查、真实安装启动、真实模型回答、机构认证和视觉效果分别记录。当前预发布不等于阶段 8／M4 完成。

## 安装包、内置库和升级

- [beta.4 发布页](https://github.com/SZYWAH/research-hotspots-desktop/releases/tag/v0.22.0-beta.4)同时提供 Full 和 Lite。要体验内置论文库，请选择 `Research-Hotspots-Desktop_0.22.0-beta.4_x64-full-setup.exe`（约 513 MiB），使用 `SHA256SUMS_FULL.txt` 核对；`SHA256SUMS.txt` 对应 Lite。
- Lite 可创建空白库或接入自己的库；内置 CPU 语义模型，不附带论文快照、OCR 或 GPU 模型。
- Full 内置获准分发的历史快照（25,463 条论文题录及摘要、160 个热点）、CPU／DirectML GPU 语义模型和 OCR 模型。不是个人工作库，不含论文 PDF、账号或密钥。快照为 schema 13，经首启后端审计可初始化成 schema 14 工作库，保留同一快照且不覆盖已有库；Windows 安装和桌面首启未在独立机器上验收。首次试用请选择新的目录。
- 安装前用 PowerShell `Get-FileHash -Algorithm SHA256 -LiteralPath <安装包路径>` 核对随附摘要。两种安装器使用相同产品标识；若机器已经安装旧版，优先在另一个 Windows 环境首次安装。安装器未签名；缺少 WebView2 Runtime 时安装会尝试联网获取。
- Full 与 Lite 包内的应用 EXE 逐字节一致。Full 安装器 SHA-256：`1c7b5947ed01cf474897b4ad4d48dff697d39c15ec4bef16b43d20a9f8f2ca9e`。不要把旧同名 Full Demo 当作当前交付。
