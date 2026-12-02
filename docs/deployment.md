# Windows / macOS 部署

## 从源码运行

准备 Node.js 24 LTS、Python 3.12，仓库路径可包含中文和空格。准备脚本也接受 Python 3.13/3.14，首次部署推荐 3.12。

```bash
node scripts/setup.mjs
npm run dev
```

脚本建立本仓库 `.venv`，按 `requirements.lock` 安装 Python 依赖，按 `package-lock.json` 安装前端依赖，下载动态网页解析所需 Chromium，然后运行基础测试和前端构建。不会安装系统级 Python 包。已有虚拟环境会复用；需要重建时先移走旧 `.venv`。

如未自动找到 Python，PowerShell 可设置 `$env:AGREEMENT_PYTHON='C:\路径\python.exe'`，macOS 设置 `export AGREEMENT_PYTHON=/路径/python3` 后运行准备脚本。准备完成后取消此变量，默认使用仓库 `.venv` 启动；若保留，应指向已安装项目依赖的解释器。

首次下载依赖及 Electron 需要联网。准备失败时保留最后的具体错误；不要关闭证书校验或系统保护。

如 Chromium 下载站在当前网络不可达，可设置 `AGREEMENT_BROWSER_PATH` 指向已安装、来源可信的 Chrome/Chromium 可执行文件。脚本会在开发时使用它，打包时复制完整浏览器目录（macOS 为完整 `.app`）；不要只提供单独复制出的可执行文件。未设置时仍下载 Playwright 固定版本。

## 模型配置

启动后显示可拖动的悬浮入口，点击或悬停展开菜单。在“模型设置”填写 OpenAI 兼容服务的基础地址、模型 ID 和 API 密钥，保存后用一小段非敏感协议开始审查。

文件、链接、文本和捕捉窗口均从悬浮菜单进入。结果先在入口旁预览，点击“展开”或结果条目可查看完整内容。隐藏面板不结束任务；后台审查完成会自动显示预览。右键入口选择“退出协议审查”可结束应用。窗口捕获列表排除应用自身的悬浮入口和审查面板。

- 远程 API 使用 HTTPS；本地模型允许 localhost／127.0.0.1／::1 使用 HTTP。
- 服务须支持 `/chat/completions` 或 `/responses`、工具调用及 JSON 参数；在“接口类型”中选择。两种接口均使用流式请求，完整接收工具参数后才执行。图片另需图像输入。连续不返回工具调用时程序停止并提示。
- Codex 配置中的 `wire_api = "responses"` 对应 Responses；`model_reasoning_effort = "high"` 对应高推理强度。不要把端点后缀填入基础地址。旧配置默认使用 Chat Completions，仍可保留原密钥。
- 密钥留空可用于本机免密模型；同一地址下留空保留已有密钥。更换地址不会沿用原服务密钥。
- 密钥使用 Electron safeStorage（Windows DPAPI、macOS Keychain）加密；系统安全存储不可用时仅在内存保留。
- 默认每次输出最多 4000 token，每轮累计 60000 token、24 次模型响应、36 次工具调用、4 分钟。累计额度在请求返回后检查，可能被最后一笔请求超出，不是服务商硬性费用封顶。

命令行检查真实服务时，先设置 `AGREEMENT_BASE_URL`、`AGREEMENT_MODEL`、`AGREEMENT_API_KEY` 环境变量，再运行：

```bash
# macOS / Linux
.venv/bin/python scripts/live-review.py /路径/协议.txt "取消续费后还可以使用吗？"
# Windows PowerShell
.venv\Scripts\python.exe scripts/live-review.py C:\路径\协议.txt "取消续费后还可以使用吗？"
```

该命令确实发送材料到所配置服务，输出需人工核验，不自动标记“模型通过”。不要把密钥写进示例、截图或仓库。

Responses 可额外设置 `AGREEMENT_WIRE_API=responses`，推理强度可设置 `AGREEMENT_REASONING_EFFORT=high`。Responses 输出上限包括推理消耗；若提示输出未完成，可提高单次输出上限或降低推理强度。

## 安装包

```bash
node scripts/setup.mjs --package
# 已准备好环境时
npm run dist
```

PyInstaller 打包本机 Python 引擎，再由 electron-builder 组装应用及独立 Chromium 组件。输出为 Windows NSIS 安装包／portable EXE、macOS DMG／ZIP，位于 `release/`。最终用户不需要安装开发环境或另行下载浏览器。

原生依赖跟随构建机架构，不能在 arm64 引擎外套 x64 Electron。跨系统或架构请使用对应机器或 CI runner。提供的 GitHub Actions 配置可在自己的远程仓库启用；当前未推送或触发远程构建。

开发包未配置签名证书。公开分发时 macOS 需 Developer ID 签名及公证，Windows 宜使用代码签名；通过 electron-builder 标准环境配置注入凭据，不提交证书。未签名测试包可能需要在系统安全界面明确批准，不要求全局关闭安全功能。

## 窗口权限与支持边界

截图通过 Electron 捕获所选窗口；macOS 需要屏幕录制权限。macOS 的窗口文字读取还需辅助功能权限；首次使用时可能需要为实际应用／引擎进程授权并重启。Windows 不要求为了读取普通窗口而以管理员运行。

“添加窗口文字并允许继续读取”授权的是整个所选窗口的可访问文字，截图框选不会限制文字读取范围。需要限定更小范围时用裁剪截图。密码控件跳过，但其他控件仍可能含个人信息，开始审查前请核对本地材料。

选择窗口后，可分别允许滚动、点击协议入口／展开条款，以及重新截图。然后输入审查需求并开始审查，由模型自主调用 `observe_window` 获取控件列表、`interact_window` 执行操作，再读取更新后的正文并引用。没有屏幕录制权限时，Mac 仍可通过辅助功能列出窗口和读取文字。

操作与截图默认关闭；每轮最多 8 次操作尝试。操作使用最新观察中的控件编号，执行前复核窗口身份、位置和内容，观察超过 120 秒失效。多滚动区由模型选择具体控件；导航后标题可以变化，新窗口则需要用户重新选择。失败不会自动重放操作。

macOS 点击使用 AXPress，滚动优先使用辅助功能动作；只有滚动区域可命中所选前台窗口时才使用局部滚轮事件。Windows 使用 UI Automation 的 Invoke、ExpandCollapse、SelectionItem 和 Scroll。自绘界面可能没有可操作控件，此时需手动展开或提供截图。截图帮助理解，不提供任意坐标点击、输入或全桌面控制。

控件按角色和标签筛选为协议阅读用途，排除可识别的同意、支付和提交等动作；这不能证明任意第三方应用的按钮行为都符合标签。当前应在可信应用的协议阅读界面使用。工具每次操作后重新观察，新材料保留为独立版本，不覆盖旧引用。

真实自主决策需要配置支持工具调用的模型；辅助功能文字与控件不要求视觉，重新截图后理解画面才需要视觉能力。无需额外安装另一套 Agent 框架。

## 首次部署核对

1. 准备环境并启动，确认模型配置能保存、处理服务可用。
2. 粘贴实际协议，审查后点击依据核对原文；补充用途后再次审查。
3. 导入 TXT、带文本 PDF、DOCX、图片；扫描 PDF 使用选页入口。
4. 配置支持工具调用和视觉的实际模型，分别核验文本与图片、耗时与费用。
5. 选择普通协议窗口，验证预览、裁剪、拒绝权限、窗口关闭、连续读取与滚动。
6. 运行中停止并重试，导出报告；清空或退出后重新打开，确认没有旧协议记录。
7. 安装包在无开发环境的目标机上验证；可运行 `python scripts/smoke-packaged.py` 单独检查引擎。

记录系统版本、架构、模型、测试窗口及失败情况。这些是目标机部署步骤，不代表已经完成的验证。

原生桌面启动检查可运行 `node scripts/smoke-desktop.cjs`，它会打开并关闭应用，检查真实界面与引擎，不调用模型。设置 `AGREEMENT_DESKTOP_EXECUTABLE` 为打包应用内的可执行文件路径后，可用同一脚本检查安装版。检查时请先关闭正在使用的应用，以免与现有会话混用。

macOS 上该检查另用本仓库 `.venv` 内的 Quartz 发送鼠标事件，验证悬浮入口实际拖动；需要测试进程具备系统辅助功能权限。事件只发送到本次测试的入口，结束后恢复鼠标位置。

`node scripts/smoke-window.cjs` 创建本地临时协议窗口，验证原生点击、展开、滚动、过期观察拒绝、窗口列表与绑定；随后由本地固定工具响应服务驱动真实 Agent 完成观察、操作、读文、引用全链路。它不调用外部模型，不能衡量模型决策质量。设置 `AGREEMENT_DESKTOP_EXECUTABLE` 后可检查 macOS 安装版及其内置引擎。该检查只操作自己创建的页面。
