<p align="center">
  <img src="apps/desktop/assets/brand.svg" width="96" height="96" alt="Agreent logo">
</p>
<h1 align="center">Agreent</h1>
<p align="center">协议审查助手 · Agreement + Agent</p>
<p align="center">
  <a href="https://github.com/Ivans-11/Agreent/releases">下载安装</a> ·
  <a href="#使用">使用</a> ·
  <a href="#开发">开发</a>
</p>

一个运行在 Windows / macOS 上的悬浮工具。把日常遇到的协议交给 Agent，读取原文、整理正文、解释使用条件与潜在风险，并通过追问补齐信息。提供提示和建议，由你决定是否接受。

- **随手提交**：文本、链接、PDF、DOCX、图片，或选择协议所在窗口。
- **按需读取**：Agent 可在授权窗口内打开协议入口、展开和滚动，接续相关协议窗口。
- **对照原文**：整理正文支持 Markdown，审查结论可跳转到依据，随时核对原始材料。
- **持续审查**：补充材料、追问和故障恢复沿用当前上下文；会话可保存为 `.ars` 归档，之后导入继续。

## 下载安装

从 [Releases](https://github.com/Ivans-11/Agreent/releases) 下载对应系统的测试包：

| 系统 | 选择文件名包含以下内容的附件 |
| --- | --- |
| Windows x64 | `win-x64-setup.exe` 安装版，或 `win-x64-portable.exe` 便携版 |
| Apple Silicon Mac | `mac-arm64.dmg` |
| Intel Mac | `mac-x64.dmg` |

Mac 打开 DMG 后将应用拖入“应用程序”。安装包包含运行环境，无需另装 Node.js、Python 或浏览器。

当前为开发测试版：Windows 包未签名，Mac 默认使用本地签名、未经 Apple 公证，首次打开可能被系统拦截。Windows 窗口功能尚待实机验证。

## 使用

1. 在左下角 **模型设置** 中填写服务地址、模型名和密钥，支持 OpenAI 兼容的 Chat Completions / Responses 接口。模型须支持工具调用；查看图片和截图定位还需视觉能力。应用不提供模型额度。
2. 应用启动后直接进入操作页面，提交材料；关闭页面后会收起为悬浮图标，点击图标即可恢复。也可选择窗口后点击 **允许并开始审查**。
3. 展开面板，对照整理正文阅读结论，点击 **原文依据** 核查；继续提问或添加材料即可接着审查。

左下角 **会话归档** 保存／导入 `.ars` 文件，**新建会话** 开始独立任务。归档包含原始材料、正文、对话和 Agent 工作上下文，不含模型密钥；目前没有自动保存，退出前请保存需要保留的会话。恢复任务需使用原模型服务、模型和接口，窗口需重新选择。

材料会发送到你配置的模型服务；归档保存在本地，未加密。文件、文本和链接不需要窗口权限。Mac 读取及操作窗口需开启 **辅助功能**，截图需开启 **录屏与系统录音**中的屏幕权限；应用不录音。窗口选择页提供授权设置入口。

## 开发

推荐使用 Conda 环境 `agreement-agent`，其中包含 Node.js 24 和 Python 3.12。在 PowerShell 中运行：

```bash
conda activate agreement-agent
$env:AGREEMENT_PYTHON = Join-Path $env:CONDA_PREFIX 'python.exe'
npm run dev
```

如果当前 PowerShell 尚未初始化 Conda，先运行一次：

```powershell
(& 'C:\Users\wlz\miniconda3\Scripts\conda.exe' 'shell.powershell' 'hook') | Out-String | Invoke-Expression
conda activate agreement-agent
$env:AGREEMENT_PYTHON = 'E:\conda\envs\agreement-agent\python.exe'
npm.cmd run dev
```

也可以完全跳过激活，直接使用环境中的解释器：

```powershell
$env:AGREEMENT_PYTHON = 'E:\conda\envs\agreement-agent\python.exe'
E:\conda\envs\agreement-agent\npm.cmd run dev
```

`scripts/setup.mjs` 是原项目的自动安装脚本，会创建 `.venv`；当前本机 Conda 环境已经配置完成，不需要再次运行它。

<details>
<summary>测试与打包</summary>

```bash
# Windows 的 Python 路径为 .venv\Scripts\python.exe
.venv/bin/python -m pytest -q
npm test
npm run build
npx playwright install chromium
npx playwright test

# 在目标系统构建安装包，输出到 release/
node scripts/setup.mjs --package
```

自动化测试覆盖材料读取、工具调用、会话恢复和界面交互，使用本地测试材料与模拟模型响应。

</details>

<details>
<summary>源码结构</summary>

```text
apps/desktop/     Electron 外壳与 React 界面
engine/           Agent、模型接口、工具、平台适配与协议分析指引
contracts/        界面数据及桥接类型
scripts/setup.mjs  统一安装、测试与构建入口
scripts/build/    引擎与安装包构建、浏览器打包、图标生成及产物验证
scripts/release/   发布产物复用、校验清单与更新说明生成
scripts/dev/       开发启动与真实模型调试
tests/            引擎与桌面通信自动化测试
tests/ui/         浏览器界面自动化测试
tests/native/     需本机桌面／系统权限的手动验证及示例页面
resources/        安装包图标
```

</details>

## 发布

`main` 和 PR 中涉及应用、测试或构建的变更会触发 CI；跳过路径见 [build.yml](.github/workflows/build.yml)。标签发布会复用同一提交的可用安装包，缺失的平台自动补建。Actions 产物保留 14 天。

发布前更新 `package.json` 版本，在 [CHANGELOG.md](CHANGELOG.md) 添加对应的 `## [版本号]` 条目，并提交。随后推送 main 和同版本标签，例如：

```bash
git push origin main
git tag v0.1.2
git push origin v0.1.2
```

可用 `npm version <版本号> --no-git-tag-version` 同步更新版本文件。所有平台就绪后，[发布工作流](.github/workflows/release.yml) 会创建预发布 Release，附更新说明、安装包和 SHA-256 校验清单。已发布标签请勿重复使用。默认采用未公证的测试包，无需配置证书。

<details>
<summary>可选：Mac Developer ID 签名与公证</summary>

在仓库 **Settings → Secrets and variables → Actions** 配置以下 Secrets：

| 名称 | 内容 |
| --- | --- |
| `MAC_CSC_LINK` | Developer ID Application 证书及私钥导出的 `.p12` 文件的 Base64 内容 |
| `MAC_CSC_KEY_PASSWORD` | `.p12` 密码 |
| `APPLE_ID` | Apple 账号 |
| `APPLE_APP_SPECIFIC_PASSWORD` | App 专用密码 |
| `APPLE_TEAM_ID` | 开发者团队 ID |

将仓库 Variable `MACOS_SIGNED_RELEASE` 设为 `true` 即启用签名与公证；失败会阻止发布。证书私钥只放 Secrets。签名不会免除用户手动授权辅助功能和屏幕录制，Windows 签名尚未接入。

</details>
