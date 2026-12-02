# 应用图标

唯一品牌源文件为 `apps/desktop/assets/brand.svg`：Agreent 的 A/g 共形标志，内部三条横线表示协议正文，使用深绿圆角底和暖白笔画。悬浮入口和面板直接引用该文件，安装包使用由它生成的 PNG、ICNS 与 ICO。

修改 SVG 后运行 `npm run build:icons`，并提交三种格式的产物。生成使用开发依赖 Playwright 和项目 Python 环境中的 Pillow；需要已安装 Chromium，也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定浏览器。普通打包直接使用已提交的图标，无需重复生成。

macOS 使用 ICNS，Windows 使用 ICO，Linux 和开发版 Dock 使用 PNG。保留透明边缘，不附带任务状态圆点。
