# 开发约定

按职责维护代码，优先复用已有入口，不为单个场景堆叠专门流程。

| 部分 | 入口 |
| --- | --- |
| 页面组合与会话状态 | `apps/desktop/src/App.tsx` |
| 材料、窗口、设置、结果、原文 | `apps/desktop/src/components/` 下对应组件 |
| 桌面权限、系统配置与桥接 | `apps/desktop/electron/` |
| 模型供应商协议 | `engine/provider.py` |
| Agent 循环与工具执行 | `engine/agent.py`、`engine/tool_schema.py` |
| 数据与引用检查 | `engine/models.py` |
| 材料获取与原生适配 | `engine/sources.py`、`engine/windows.py` 及对应 worker |
| 窗口观察与操作 | `engine/window_session.py` 管理会话，`window_policy.py` 校验，`window_macos.py` / `window_win32.py` 实现平台操作 |
| 子进程取消与回收 | `engine/workers.py` |

只有一套 Agent 循环。新模型通过兼容协议接入，不复制整套处理逻辑；新输入转换为同一 `Source` / `Block` 结构。新工具的权限检查放在实际执行处，不能只写在提示词里。窗口读取失败不另起一套分析流程，用户改交截图后仍进入同一个 Agent。

前端用 `npm run format` 格式化；Python 遵循标准四空格缩进。修改数据字段时同时更新 `engine/models.py`、`contracts/types.ts` 和相关集成测试。修改子进程入口时同时检查源码运行与 PyInstaller 模式。

首次上线前重点验证真实模型的工具兼容性、引用语义、目标系统权限和安装体验。之后按真实失败案例改善功能，不先增加多 Agent、向量数据库或通用桌面控制。
