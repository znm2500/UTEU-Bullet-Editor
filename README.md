# UTEU-Bullet Editor

用 Tauri 2 构建的 Undertale Engine Ultra 桌面弹幕编辑器。在时间轴上编排弹幕、灵魂和战斗框，预览操作效果，再导出 GameMaker 脚本或本地资源包。界面默认使用简体中文，可在「视图设置 → 界面语言」切换到英语。

![七色灵魂示例第 695 帧的紫魂网格、圆角战斗框和时间轴](docs/preview.png)

## 试做一段弹幕

1. 在「项目 → 打开项目 JSON」中载入 [七色灵魂示例](examples/souls.json) 或 [骨头示例](examples/bones.json)。
2. 播放七色灵魂示例，或在「跳到」输入 695 并按回车，查看截图中的紫魂网格。关闭「循环」后，播放到第 760 帧会清空轨道。回到第 759 帧仍可编辑。
3. 在时间轴上拖动黄色片段调整起始帧。选中画布中的对象，在右侧调整位置、角度、缓动和调制参数。
4. 修改画布上方的项目名，按 `Ctrl+S` 保存。要保留两个版本，先换一个名称再保存。同名项目会被更新。
5. 点击「源码」检查回合 Step 片段。选择「导出 YYMPS」可以生成完整回合。

## 预览和导出

灵魂支持红魂自由移动、蓝魂重力跳跃、绿魂护盾、紫魂换轨、黄魂射击、青魂传送与感应、橙魂持续移动。战斗框可在时间轴上切换矩形、圆形、椭圆、圆角方框、菱形、三角形和 3 至 32 边的多边形。预览中的碰撞采用近似计算，HP、KR、无敌帧和自定义 GML 行为请在游戏里验证。

| 导出方式 | 在 UTEU 中使用 |
| --- | --- |
| 导出 YYMPS → 导出 .yymps | 勾选「在资源包中加入回合对象」，导入本地资源包后，在敌人的用户事件 8（回合准备）中创建生成的回合对象 |
| 导出 YYMPS → 仅存脚本 .gml | 将函数加入工程，并按文件头的说明从已有回合对象的 Step 事件中调用 |
| 导出 GML | 将 Step 片段放入已有回合，自行处理回合结束 |

例如使用资源名 `souls` 导出完整资源包后，在敌人的用户事件 8 中替换原有的创建语句。

```gml
instance_create_depth(0, 0, 0, turn_uteu_souls);
```

目标工程需要提供同名素材和 UTEU 的战斗系统。自定义贴图需使用资源包中的辅助对象。完整回合在时间轴终点调用 `Battle_EndTurn()`。使用包含 [紫魂清理修复](https://github.com/znm2500/Undertale-Engine-Ultra/commit/f4674d042fcb84030f22a4515978e3d1310eca4c) 的引擎后，已有回合也会清空轨道，无需重新导出。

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
- `src/souls.js` 与 `src/board.js` 负责灵魂和战斗框。`src/uteu.js` 生成脚本和回合对象，`src-tauri/src/package.rs` 写入 YYMPS 资源包。
- `src/index.html`、`src/base.css`、`src/pixel.css` 和 `src/dock.js` 负责工作区、黑白像素界面和面板停靠。按钮采用 5 px 白色直角边框，选中项使用 `#FFFF00`。
- `src/desktop.js` 和 `src-tauri/src/` 提供项目库读写、素材导入和系统另存为对话框。
- `src/assets/fzxs.ttf` 是随应用加载的 Determination Sans SimSun 字体，无需安装到系统。预览图像、音效和示例预设来自原项目。图标使用 Lucide，许可声明见 `src/index.html`。各素材权利归其权利人所有。

仓库仅包含桌面端代码、运行素材、示例预设与测试。个人项目、导入记录、旧版程序和移动端文件均已排除。
