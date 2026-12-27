# UTEU-Bullet Editor

用 Tauri 2 构建的桌面弹幕编辑器。可以在画布上放置对象，用时间轴调整动作，预览回合，再把结果导出为 GameMaker 的 GML 代码。

![环绕箭头骨在第 42 帧的场景、参数和时间轴](docs/preview.png)

## 试做一段弹幕

1. 打开编辑器，在右下角选中「环绕箭头骨」，点击「放入场景」。首次创建预设目录时会写入这个示例。
2. 点击「播放」查看效果。暂停后，可在下方「跳到」输入 42 并按回车，查看截图中的这一帧。
3. 在时间轴上拖动黄色片段调整起始帧。选中画布中的对象，在右侧调整位置、角度、缓动和调制参数。
4. 修改画布上方的项目名，按 `Ctrl+S` 保存。要保留两个版本，先换一个名称再保存。同名项目会被更新。
5. 点击「源码」检查生成的代码，再点击「导出 GML」选择目标文件。运行这些代码需要目标 GameMaker 工程提供相应的 `Battle_*` 函数和资源。

## 常用操作

| 操作 | 方法 |
| --- | --- |
| 新建对象 | 从资源管理器选取对象，点击「新建对象」后点击画布。也可按住左 Alt 预览，松开放置 |
| 播放或暂停 | 空格 |
| 逐帧查看 | 暂停时按 ← 或 →。按住 Shift 每次移动 10 帧 |
| 设置预览区间 | 用 I 和 O 标记起点与终点 |
| 复制、粘贴、撤销 | Ctrl+C、Ctrl+V、Ctrl+Z |
| 删除选中项 | Delete 或 Backspace |
| 调整布局 | 拖动面板标题右侧的手柄，或拖动面板间的分隔线 |

## 项目与资源

在「项目 → 打开项目 JSON」中可以读取原编辑器的场景。预设面板支持载入旧版预设。保留了原有 JSON 格式标识，启动时会尝试打开项目库中最近修改的有效项目。

Windows 下可以从「项目 → 打开项目库目录」进入 `%APPDATA%\com.uteu.bullet-editor`。

| 子目录 | 内容 |
| --- | --- |
| `projects` | 保存的项目 JSON |
| `presets` | 预设 JSON |
| `asset/<项目名>` | 导入的外部素材副本，重名时自动编号 |

单个文件的读写上限为 32 MiB。自定义音频、贴图的资源索引和快照保存在本机 WebView 数据中。换电脑时请备份素材原件和项目 JSON，必要时重新导入外部素材。快照最多保留 10 个。

## 在 Windows 上构建

开发环境需要 Rust 的 MSVC 工具链、Visual Studio C++ 生成工具、Windows SDK、WebView2 和 Tauri CLI 2。界面直接加载本地 HTML、CSS 和 JavaScript。前端测试使用 Node.js 20 或更高版本及本机 Google Chrome。

```powershell
cargo install tauri-cli --version "^2" --locked
cargo tauri dev
```

在仓库根目录执行测试和构建命令。

```powershell
npm ci
npm test
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo tauri build --bundles nsis --ci -- --locked
```

默认生成的程序位于 `src-tauri/target/release/uteu-bullet-editor.exe`，安装包在同级的 `bundle/nsis/` 目录。

## 源码和素材

- `src/editor.js` 和 `src/definitions.js` 包含从 BoneEditor_Modulation 提取的编辑、预览、时间轴、对象定义及 GML 生成逻辑。
- `src/index.html`、`src/base.css`、`src/pixel.css` 和 `src/dock.js` 负责工作区、黑白像素界面和面板停靠。按钮采用 5 px 白色直角边框，选中项使用 `#FFFF00`。
- `src/desktop.js` 和 `src-tauri/src/` 提供项目库读写、素材导入和系统另存为对话框。
- `src/assets/fzxs.ttf` 是随应用加载的 Determination Sans SimSun 字体，无需安装到系统。预览图像、音效和示例预设来自原项目。图标使用 Lucide，许可声明见 `src/index.html`。各素材权利归其权利人所有。

仓库仅包含桌面端代码、运行素材、示例预设与测试。个人项目、导入记录、旧版程序和移动端文件均已排除。
