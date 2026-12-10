# Markdown Blueprint Preview

把 Markdown 渲染成「蓝图 + 纸张」风格的 VS Code / Trae 扩展。渲染全部发生在 Webview 内部的浏览器端 JS，不依赖本地工具链。

## 效果

- `markdown-it`（GFM + 任务列表）解析 Markdown
- `highlight.js` 代码高亮
- `KaTeX` 数学公式（支持 `$…$`、`$$…$$`、`\(…\)`、`\[…\]`，以及 ` ```math ` / ` ```latex ` 代码块）
- `Mermaid` 流程图 / 时序图 / 甘特图
- 等宽蓝图标题、点阵纸背景、右侧目录、代码块复制按钮、明暗主题切换
- 目录可一键收起 / 展开（顶栏 `TOC`，状态会记住），收起后正文自动居中加宽
- 渲染库走 CDN，多镜像自动回退：`registry.npmmirror.com` → `unpkg.com` → `cdn.jsdelivr.net`

## 使用

| 操作 | 方式 |
| --- | --- |
| 侧边预览 | 编辑器右上角图标，或命令面板 `Markdown Blueprint: 在侧边打开预览` |
| 当前列预览 | 命令面板 `Markdown Blueprint: 打开预览` |
| 打印 / 导出 PDF | 预览页右上角 `Print` 按钮，或命令 `在浏览器中打开（打印 / 导出 PDF）` |

保存 Markdown 文件后预览自动刷新；相对路径的图片通过 `webview.asWebviewUri` 解析，可以在 Webview 内正常显示。

## 相比内置 Markdown 预览

| 能力 | 内置预览 | 本扩展 |
| --- | --- | --- |
| Mermaid 图表 | 不支持 | 支持 |
| `<details>` 折叠块 | 被转义为纯文本 | 正常渲染 |
| 字体 / 版式 | VS Code 主题默认 | 蓝图等宽标题 + 纸张排版 |
| 代码块复制 | 无 | 有 |
| 打印 / PDF | 需另装 Markdown PDF | 一键（走系统浏览器） |

## 目录结构

```
extension.js        扩展入口：命令、Webview 生命周期、HTML 组装
media/template.json 页面模板 + CSS + 渲染脚本（由 md2print.py 导出）
media/icon.png      128×128 图标
```

`media/template.json` 是唯一需要随渲染逻辑更新而重新生成的文件。

## 开发与打包

```bash
cd tools/markdown-blueprint
npx @vscode/vsce package
```

产物为 `markdown-blueprint-preview-0.1.9.vsix`，可在 VS Code / Trae 的「扩展 → … → 从 VSIX 安装」中安装。

调试：在 VS Code / Trae 中打开本目录，按 `F5` 启动扩展开发宿主窗口，然后打开任意 `.md` 文件。

## 发布到扩展市场

扩展是标准的 VS Code 扩展（`package.json` + `main`），可以发布，但**两个市场相互独立**：

### 1. 微软 Visual Studio Marketplace（VS Code 官方市场）

1. 在 https://dev.azure.com 创建组织，生成 Personal Access Token（scope 选 `Marketplace → Manage`）。
2. 在 https://marketplace.visualstudio.com/manage 创建 publisher（`package.json` 里的 `publisher` 必须与之一致，当前为 `liutao365`）。
3. 执行：

```bash
npx @vscode/vsce login liutao365  # 粘贴 PAT
npx @vscode/vsce publish
```

### 2. Open VSX（Trae / VSCodium / Theia 使用的源）

Trae CN 的扩展市场指向 Open VSX，只发微软市场在 Trae 里搜不到。

1. 用 GitHub 账号登录 https://open-vsx.org，在用户设置页生成 token。
2. 先在 Open VSX 创建同名 namespace（`liutao365`），再执行：

```bash
npx ovsx publish markdown-blueprint-preview-0.1.9.vsix -p <token>
```

### 发布前需要改的地方

- `publisher` 换成你自己的 publisher / namespace
- 版本号按 semver 递增
- 建议补充 `repository`、`homepage` 字段（vsce 会给出警告）

## 许可

Apache-2.0
