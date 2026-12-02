# 软件协议审查助手

Windows / macOS 桌面协议审查工具。提交协议和实际用途，由一个 Agent 按需读取材料、补读关联规则或追问，再提供带原文依据的解释与建议。

**当前为 0.1 开发版，已有实际代码与部署脚本。**已验证共享核心、界面联调、HTTP 工具调用协议及 Linux/macOS ARM64 打包；Mac 已验证窗口文字读取、打开协议、展开与滚动，真实模型已跑通简短测试条款的读取与引用。Windows 实机、获得屏幕录制权限后的连续截图及真实协议的分析准确率仍待验证，详见[验证记录](docs/verification.md)。

## 已实现

- 可拖动的桌面悬浮入口；点击或悬停打开文件、链接、文本和窗口入口。旁边显示审查预览，展开可查看完整结果和原文。
- 文本、TXT/MD、PDF、DOCX、网页链接及图片输入；扫描 PDF 可按页转为图像提交。
- 原文段落、页码、来源与内容哈希；逐字引用校验、点击定位和报告导出。
- OpenAI 兼容 Chat Completions / Responses 接口与流式工具调用；自主读取、搜索、图像查看、关联协议获取、必要追问及结果提交。
- 每轮工具／时间／用量限制，取消模型请求和文件解析子进程；失败后保留材料重试。
- 所选窗口截图、预览裁剪；Agent 可通过 macOS Accessibility / Windows UI Automation 观察控件，自主调用打开协议、展开、翻页与滚动工具，再读取新内容。用户分别选择操作与截图权限。
- 本地会话默认不持久保存；模型密钥仅在系统安全存储可用时加密保存。

网页先提取 HTML、文本或 PDF；正文过少时自动使用隔离浏览器解析动态页面。需要登录、验证或选择地区的内容仍需用户复制正文、提交文件或捕获窗口，不会绕过登录或假装已经读到正文。

## 在目标环境启动

安装 **Node.js 24 LTS** 和 **Python 3.12（推荐）**，进入本仓库目录：

```bash
node scripts/setup.mjs
npm run dev
```

首次启动在“模型设置”选择 Chat Completions 或 Responses 接口，填写服务商的 API 基础地址、模型名和密钥。模型必须支持工具调用；图片还需要视觉输入。基础地址填写到 `/v1` 等 API 根路径，不填写 `/chat/completions` 或 `/responses`。推理强度默认由服务决定，也可选择 low / medium / high。

启动后先显示悬浮入口，不弹出大窗口。拖动入口调整位置；点击或悬停选择输入方式。添加材料并开始审查后可以隐藏面板，完成时会在入口旁显示预览，不抢走键盘焦点。“展开”显示完整结果、原文引用和导出入口；“收起”回到预览。隐藏面板或按 Esc 保留当前会话，右键悬浮入口可退出应用。

悬浮入口保持置顶，操作面板默认不置顶，切换到其他应用后可以被遮盖。

面板左侧工具栏用于添加材料，底部有模型设置与清空会话。顶部“审查／材料”切换视图，保留尚未提交的输入。审查结果独立滚动，下方输入区始终可用；展开后与原文并排。首次发送需要确认服务对象，完成后可在“发送与读取设置”中重新查看和修改授权。输入问题后也可按 ⌘ / Ctrl + Enter 开始审查。

生成当前系统的安装包：

```bash
node scripts/setup.mjs --package
```

产物位于 `release/`。安装包内含 Python 引擎，最终用户不需要安装 Node 或 Python。在 Windows 构建 Windows 包，在 macOS 构建对应架构的 macOS 包。

完整说明见 [部署文档](docs/deployment.md)、[架构与接口](docs/architecture.md)、[验证记录](docs/verification.md)。CI 文件已提供，但未创建远程仓库或实际运行远程构建。

## 测试

```bash
# Windows 使用 .venv\Scripts\python.exe
.venv/bin/python -m pytest -q
npm test
npm run build
npx playwright install chromium
npx playwright test
```

Python 与浏览器测试使用可控协议服务验证工程行为，不等于模型判断准确性。接入真实服务后可通过桌面实际审查，或按部署文档运行 `scripts/live-review.py`。

## 仓库结构

```text
apps/desktop/   Electron 主进程、受限 preload、React 界面
engine/         Agent、数据结构、读取工具、平台适配、审查规范
contracts/      前端消息与结果类型
scripts/        环境准备、打包和真实模型验证入口
tests/          引用、解析、权限边界、取消、IPC 与 UI 集成测试
docs/           部署、架构、验证与后续工作
```

材料和截图在用户开始审查后发送给配置的模型服务；本地不保存不等于服务商不保留数据。模型输出是解释与建议，引用存在也不保证解释正确。对于窗口、局部截图和读取不全的材料，界面显示读取范围。
