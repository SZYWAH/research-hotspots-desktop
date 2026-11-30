# Sidera 开发交接

Sidera 是 Windows 科研桌面应用。`src` 是 React／TypeScript 界面，`src-tauri` 是 Rust／Tauri 桌面和核心服务，`scripts` 放构建与检查工具。主要入口包括论文库、PDF 阅读及引用定位、科研 Agent 和热点星图。

开发以 `codex/sidera-m2-rag` 为基线。查看 `PROJECT.md`、`ROADMAP.md` 和 `STATUS.md` 了解现有功能与验收边界。部分历史验收引用指向维护者保管的本地证据，公开仓库提供源码、测试和项目状态。

## Windows 开发环境

安装 Git、PowerShell 7、Node.js、pnpm、Rust MSVC 工具链、Visual Studio C++ 构建工具和 WebView2 Runtime。使用独立开发库和自己的模型连接。

```powershell
git clone --branch codex/sidera-m2-rag https://github.com/SZYWAH/research-hotspots-desktop.git
Set-Location .\research-hotspots-desktop
git switch -c feature/my-change
Set-Location .\源代码
pnpm install --frozen-lockfile
pnpm dev:desktop
```

开发启动需要本机 `127.0.0.1:5174` 可用。配套测试可先运行 `pnpm audit:agent-research-workspace`，涉及 Rust 桥接时优先验证对应模块。访问武汉大学机构题录及摘要需要合适的机构访问条件，模型问答使用各自的连接配置。

## Windows x64 Lite 安装包

GitHub Releases 中的预发布安装器会标注对应源码提交及 SHA-256。Lite 附带便携 CPU 语义模型，首次试用可创建专用的空白论文库。安装包使用当前用户方式安装，缺少 WebView2 Runtime 的系统需要联网下载该组件。
