# hero.md

[English](../../README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md) | [Français](README.fr.md) | **简体中文** | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

一款快速、无干扰的 Windows Markdown 阅读器。

双击 `.md` 文件，以它本该被阅读的方式阅读：干净的排版、居中的文字栏，屏幕上再无其他内容。

> **状态：** 早期开发阶段，尚未发布任何版本。下面的功能列表描述的是正在开发的第一个版本。

## 为什么

Markdown 文件通常是在代码编辑器或记事本里打开的。这些工具是为写作而生，而不是为阅读。hero.md 只做一件事：展示文档。

## 功能

- **从文件资源管理器打开。** 将它关联到 `.md` 文件，双击即可。
- **完整的 Markdown 渲染。** 支持 CommonMark、GitHub 表格与任务列表、脚注、语法高亮、数学公式（KaTeX）和 Mermaid 图表。
- **浅色与深色主题。** 跟随系统设置，也可以手动选择。
- **实时重新加载。** 磁盘上的文件变化时视图自动更新，并保持滚动位置。
- **随你安排的侧边栏。** 文件树和文档大纲，可以固定，也可以隐藏到需要时再唤出。
- **查找与缩放。** 在文档内搜索，调整文字大小。
- **一个快捷键打开编辑器。** 用你选择的编辑器打开当前文件。
- **天生只读。** hero.md 绝不会修改你的文件。
- **小巧轻量。** 基于 Tauri 构建，使用 Windows 自带的 WebView。

## 键盘快捷键

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl+O` | 打开文件 |
| `Ctrl+Shift+L` | 显示或隐藏侧边栏 |
| `Ctrl+F` | 在文档中查找 |
| `Ctrl` `+` / `-` / `0` | 放大、缩小、重置缩放 |
| `Ctrl+E` | 在外部编辑器中打开文件 |
| `Ctrl+Shift+T` | 在浅色和深色主题之间切换 |

## 安装

目前还没有可下载的安装程序。在第一个版本发布之前，请从源代码构建。

### 从源代码构建

环境要求：

- Windows 10 或 11
- [Node.js](https://nodejs.org/)（当前 LTS 版本）
- [Rust](https://www.rust-lang.org/tools/install)（stable）
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/)（Windows 11 已内置）

```bash
git clone https://github.com/dk-1ng/hero.md.git
cd hero.md
npm install
npm run tauri build
```

安装程序会生成在 `src-tauri/target/release/bundle/nsis/` 目录下。

### 设为 Markdown 的默认应用

Windows 要求你亲自确认这一选择：右键单击任意 `.md` 文件，选择 **打开方式** → **选择其他应用**，选中 **hero.md** 并点击 **始终**。

## 开发

```bash
npm run tauri dev    # 以热重载方式运行应用
npm test             # 前端单元测试
npm run check        # 类型检查
cargo test --manifest-path src-tauri/Cargo.toml   # 后端测试
```

## 路线图

- [ ] 版本 1：上文描述的阅读器
- [ ] 就地实时编辑，无需单独的预览窗格
- [ ] 自定义主题
- [ ] 导出为 PDF 和 HTML

## 参与贡献

欢迎提交 issue 和 pull request。提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范。

## 致谢

阅读体验的灵感来自 [Typora](https://typora.io/)。hero.md 是一个独立项目，与 Typora 没有共用任何代码，也没有任何关联。

## 许可证

[MIT](../../LICENSE)
