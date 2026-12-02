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
2. 点击或悬停悬浮图标，提交材料；也可选择窗口后点击 **允许并开始审查**。
3. 展开面板，对照整理正文阅读结论，点击 **原文依据** 核查；继续提问或添加材料即可接着审查。

左下角 **会话归档** 保存／导入 `.ars` 文件，**新建会话** 开始独立任务。归档包含原始材料、正文、对话和 Agent 工作上下文，不含模型密钥；目前没有自动保存，退出前请保存需要保留的会话。恢复任务需使用原模型服务、模型和接口，窗口需重新选择。

材料会发送到你配置的模型服务；归档保存在本地，未加密。文件、文本和链接不需要窗口权限。Mac 读取及操作窗口需开启 **辅助功能**，截图需开启 **录屏与系统录音**中的屏幕权限；应用不录音。窗口选择页提供授权设置入口。

## 开发

推荐 Node.js 24 LTS、Python 3.12，在仓库目录运行：

```bash
node scripts/setup.mjs
npm run dev
```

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

自动化测试使用人工材料和固定模型响应验证工程行为，不代表真实模型的分析质量。

</details>

<details>
<summary>源码结构</summary>

```text
apps/desktop/   Electron 外壳与 React 界面
engine/         Agent、模型接口、工具、平台适配与协议分析指引
contracts/      界面数据及桥接类型
scripts/        开发、打包与验证脚本
tests/          引擎、IPC 和界面测试
resources/      安装包图标
```

</details>

## 发布

推送 `main` 或提交 PR 会运行测试并生成构建产物；推送与 `package.json` 版本一致的标签（如 `v0.1.0`）触发发布。所有平台构建成功后，自动创建预发布 Release，附 Windows x64、Mac arm64 / x64 安装包及 SHA-256 校验清单。

标签发布优先复用**同一提交**在 `main` 上通过测试的三平台安装包，不再重复测试和打包；构建仍在运行时会等待。产物保留 14 天，没有成功构建、产物缺失或过期时会重新构建。PR 产物不用于发布；启用 Mac 签名与公证后，发布会单独构建，因为 `main` 默认生成未公证的包。

```bash
git push origin main
git tag v0.1.0
git push origin v0.1.0
```

默认无需证书或额外 Secrets。更新版本时先用 `npm version <版本号> --no-git-tag-version` 修改并提交版本文件；已发布标签不重复使用。工作流见 [release.yml](.github/workflows/release.yml)。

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
