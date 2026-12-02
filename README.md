# 软件协议审查助手

Windows / macOS 桌面工具：提交文字、文件、链接，或选定窗口，由一个 Agent 读取材料、整理正文、解释条款并按需追问。当前为开发版。

## 下载安装

在本仓库的 **Releases** 中选择对应系统的测试版附件：

| 系统 | 文件 |
| --- | --- |
| Windows x64 | `win-x64-setup.exe` 安装版；`win-x64-portable.exe` 便携版 |
| Apple Silicon Mac | `mac-arm64.dmg`，打开后将应用拖入“应用程序” |
| Intel Mac | `mac-x64.dmg`，打开后将应用拖入“应用程序” |

安装包包含运行环境，无需安装 Python、Node 或浏览器。首次使用需要自行填写模型服务、模型名及密钥，不提供共享密钥或模型额度。支持工具调用的模型才能完成审查，截图另需视觉能力。

当前测试包没有 Windows 代码签名，Mac 默认只有本地签名、没有 Apple 公证，系统可能拦截或提醒。仅在确认来源后，按系统提供的“仍要打开”等选项操作；不要关闭系统安全保护。如果系统不允许打开，请等待正式签名版本。发布页附有 SHA-256 校验清单。

文件、文本和链接审查不需要系统辅助功能或录屏权限。Mac 的窗口文字读取和点击／滚动需要“辅助功能”；截图需要“录屏与系统录音”中的屏幕权限。应用只截取选定窗口画面，不录制声音、不请求麦克风。窗口选择页提供设置入口和重新检测，授权后按系统提示重启应用。安装包不能自动授予这些权限。

材料会发送到你配置的模型服务。请求失败或主动停止后，可点“恢复任务”沿用已完成的读取、整理正文和工作上下文；也可选择“重新审查”。恢复窗口操作前会重新观察，不直接重复状态不明的动作。恢复需使用原模型服务、模型和接口类型；添加、删除材料会转为新审查。当前会话不跨应用或处理服务重启保存。

原文依据优先定位到可准确匹配的整理正文，并提供“查看原始材料”；截图、转写或无法唯一匹配的内容直接展示原始材料。引用校验和导出记录始终保留原材料编号，不以整理正文代替证据。

窗口读取和有限交互均有 macOS 与 Windows 实现：优先按控件读取、点击、展开和滚动；开启“允许截图理解与定位操作”后，视觉模型也可根据最新截图定位协议入口或滚动区域。工具检查截图变化、窗口身份和遮挡，不提供任意键盘输入。Windows 适配尚待实机验证。

自动查看协议默认允许接续读取协议入口打开的相关窗口或浏览器页面，可在读取选项中关闭。Agent 只能选择点击后发现的、标题符合协议类型的新前台窗口或标题发生变化的窗口，接续时继承原窗口的授权。无法确认的页面仍需手动选择；这不意味着能够自动接管任意窗口或浏览器标签。

## 开发运行

Node.js 24 LTS、Python 3.12 推荐。在本目录运行：

```bash
node scripts/setup.mjs
npm run dev
```

首次在模型设置填写 OpenAI 兼容接口、模型名和密钥，可选 Chat Completions / Responses。模型须支持工具调用；图片需要视觉能力。上下文容量按服务商说明填写，初始值不是自动检测结果。

悬浮入口提供文字、文件、链接和窗口入口。选定窗口后点击“允许并开始审查”；可选只读或截图辅助。展开面板可切换整理正文和原始材料、回查引用及导出记录。材料默认只保留在当前会话；开始审查后发给配置的模型服务。

## 验证与打包

```bash
# Windows 将 Python 路径改为 .venv\Scripts\python.exe
.venv/bin/python -m pytest -q
npm test
npm run build
npx playwright install chromium
npx playwright test

# 在目标系统构建安装包，输出到 release/
node scripts/setup.mjs --package
```

自动化测试使用人工材料和固定模型响应检查工程行为，不代表模型分析质量。Windows 实机兼容性和公开分发签名尚未验证。

## GitHub Actions 发布

推送主分支或提交 PR 会测试并生成三个架构的构建产物。版本发布使用 `release.yml`：标签必须是 `v` 加 `package.json` 的版本，例如 `v0.1.0`。三个平台全部构建成功后上传 6 个安装包／压缩包和 `SHA256SUMS.txt`，全部上传成功才将草稿公开为预发布 Release。只在最终上传任务授予仓库写权限。

```bash
# 需要更改版本时，先运行 npm version 0.1.1 --no-git-tag-version 并提交两个 package 文件
git tag v0.1.0
git push origin main
git push origin v0.1.0
```

首次发布前，在 GitHub 仓库启用 Actions。默认不需要证书或额外 Secrets；工作流使用 GitHub 自带的临时令牌上传。手动重跑发布时选择对应标签；若该标签的 Release 已存在，流程会拒绝覆盖，请发布新版本。CI 构建不会安装到你的电脑，也不能证明终端用户的系统权限已经授予。

### 可选的 Mac 正式签名与公证

有 Apple Developer Program 账号后，创建 **Developer ID Application** 证书，将证书和私钥导出为带密码的 `.p12`。在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 配置：

| Secrets 名称 | 内容 |
| --- | --- |
| `MAC_CSC_LINK` | `.p12` 文件的 Base64 内容 |
| `MAC_CSC_KEY_PASSWORD` | 导出 `.p12` 时设置的密码 |
| `APPLE_ID` | 用于公证的 Apple 账号 |
| `APPLE_APP_SPECIFIC_PASSWORD` | Apple 账号生成的 App 专用密码，不是登录密码 |
| `APPLE_TEAM_ID` | 开发者团队 ID |

然后设置仓库 **Variable** `MACOS_SIGNED_RELEASE=true`。工作流启用 Developer ID 签名、hardened runtime 和公证，并验证签名、公证票据及 Gatekeeper；缺少凭据或公证失败会阻止发布，不自动降级。私钥和密码只放 Secrets，不提交证书文件。首次证书发布仍需验证真实机器运行及升级授权。

未开启这个 Variable 时仍生成本地签名的 Mac 测试包，PR 构建不读取签名凭据。签名和公证不会免除用户授权；稳定的开发者签名有助于保持应用身份，但不能承诺升级永不需要重新授权。Windows 签名尚未接入；所有 Release 暂保留预发布标记。

## 源码

```text
apps/desktop/electron/   桌面外壳、系统接口、配置与进程通信
apps/desktop/src/        React 界面；components/reader/ 集中阅读组件
engine/                 Agent、模型接口、上下文管理、工具和平台适配
engine/guides/          Agent 按需读取的协议专题分析指引
contracts/              界面数据及桥接类型
scripts/                开发环境、打包、原生验证入口
tests/                  引擎、IPC 和界面测试
resources/              应用图标等静态资源
```
