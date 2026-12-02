# 软件协议审查助手

Windows / macOS 桌面工具：提交文字、文件、链接，或选定窗口，由一个 Agent 读取材料、整理正文、解释条款并按需追问。当前为开发版。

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
