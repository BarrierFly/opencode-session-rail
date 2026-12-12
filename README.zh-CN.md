# opencode-session-rail

给 OpenCode 2 TUI 会话转录区加一条语义滚动条与提问锚点轨。

轨道占用转录区右侧的滚动条 gutter，一列里同时显示：

- 跟随视口的滚动滑块；
- 每条用户提问的刻度（可切换为助手回合/工具调用）；
- 当前视口顶部所在提问的高亮刻度。

点刻度跳到对应提问，拖滑块连续滚动，点空白按比例跳转。

```text
┌─ 会话 ──────────────────────────────────────┬─┐
│ 你：帮我梳理一下这个仓库的插件结构          │ │
│                                             │▎│  当前提问
│ 助手：这个仓库有 7 个插件……                 │ │
│   ⏺ read  package.json                      │▓│  滑块
│   ⏺ grep  "export default"                  │ │
│ 你：再看下安全风险                          │•│  提问刻度
└─────────────────────────────────────────────┴─┘
```

## 兼容性

| 宿主 | 已核对版本 |
|---|---|
| OpenCode CLI | `2.2.5`（内部结构取自其 bundle） |
| 内置 OpenTUI | `0.8.4`（无头渲染测试） |
| 插件 SDK | `@opencode/plugin 2.3.0`（仅类型） |

本插件依赖宿主内部结构：转录区 `ScrollBoxRenderable`、行 id（`session-part:<messageID>:<partID>`）、挂载窗口和滚动条设置。OpenCode 没有承诺这些结构稳定，因此插件的原则是**探测失败即停用**，绝不让宿主输入或 TUI 崩溃。`/rail diagnose` 会说明停用原因。

## 从源码本地构建安装

构建需要 Node.js 22+。渲染测试需要 Bun 1.3.14+，因为 OpenTUI 的原生 FFI 在 Node 24 上不可用。

```bash
cd io/plugins/opencode-session-rail
npm install
npm run build
node scripts/install.mjs
```

脚本会把构建产物复制到 `~/.config/opencode/plugins/opencode-session-rail`（尊重 `OPENCODE_CONFIG_DIR` 与 `XDG_CONFIG_HOME`）。OpenCode 会自动发现 `plugins/` 下的目录，默认配置不需要改 `cli.json`。

重启 OpenCode，在会话里执行 `/rail diagnose` 验证。

开发时可以链接源码目录：

```bash
node scripts/install.mjs --link
```

宿主加载的是 `dist/tui.js`，修改 `src/` 后仍需 `npm run build`。Windows 下 `--link` 创建 junction，其他平台创建目录符号链接。

卸载：删除 `~/.config/opencode/plugins/opencode-session-rail` 即可。

### 传配置

自动发现的插件使用默认配置。需要自定义时，在 `cli.json` 里用本地路径形式引用同一目录：

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/opencode-session-rail",
      "options": {
        "placement": "gutter",
        "width": 1,
        "markers": "user",
        "autoEnableScrollbar": true
      }
    }
  ]
}
```

## 配置项

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `placement` | `"gutter" \| "overlay"` | `"gutter"` | `gutter` 覆盖宿主滚动条那一列；`overlay` 直接占转录区最后一列，可能压住行尾字符。 |
| `width` | `1..4` | `1` | 轨道宽度（列）。大于 1 时会向左占用宿主的 padding/滚动条列；宿主预留空间不足时可能压住行尾文字，`1` 最安全。 |
| `markers` | `"user" \| "turn" \| "all"` | `"user"` | `user`：每个用户提问；`turn`：每个助手回合；`all`：用户提问 + 工具调用。 |
| `showThumb` | `boolean` | `true` | 是否画滑块。 |
| `autoEnableScrollbar` | `boolean` | `true` | 没有 gutter 时，转发宿主 `session.toggle.scrollbar` 一次；该命令会把设置写进用户的 `cli.json`。 |
| `clickToJump` | `boolean` | `true` | 关掉后轨道只读。 |
| `jumpAlign` | `"start" \| "nearest"` | `"start"` | 跳转落位方式。 |
| `glyphs` | object | 见下 | 单字符/单宽字符；宽字符或多 grapheme 会回退默认值。 |
| `keybinds` | object | 见下 | 命令键位；与宿主冲突时以宿主为准，冲突会写进诊断。 |
| `debug` | `boolean` | `false` | 把同步测量值写进 OpenCode 日志。 |
| `disableWhenNativePresent` | `boolean` | `true` | 探测到宿主自带 `session-rail`/`transcript-rail` 节点时自动停用。 |

默认字形：`marker: "•"`、`markerCurrent: "▎"`、`thumb: "█"`、`overflowUp: "▴"`、`overflowDown: "▾"`。

默认键位：`toggle: "alt+r"`、`next: "alt+]"`、`previous: "alt+["`、`outline: "alt+o"`。

未知配置会被忽略并记警告；非法值回退默认。一个拼写错误不会让插件加载失败。

## 命令

| 命令 | 默认键 | 行为 |
|---|---|---|
| `rail.toggle` | `alt+r` | 显示/隐藏轨道，选择会持久化。 |
| `rail.next` | `alt+]` | 跳到下一个提问刻度。 |
| `rail.previous` | `alt+[` | 跳到上一个提问刻度。 |
| `rail.outline` | `alt+o` | 打开可搜索的提问列表，选择即跳转。 |
| `rail.jumpLatest` | — | 滚动到最新消息。 |
| `rail.diagnose` | — | 输出定位、校准、渲染、键位诊断。 |

Slash：`/rail toggle|outline|next|prev|latest|diagnose|on|off`。

命令只在会话界面启用，并注册到命令面板。

## 交互细节

- **点刻度**：把目标消息滚进视口。远距离消息用有上限的 `scrollTop` 二分查找（最多 48 帧）；宿主尚未挂载的行会退化为“近似跳转”并提示。
- **点空白**：按轨道比例滚动，不吸附到消息；按下后不松键可继续拖动。
- **拖滑块**：连续滚动；拖动期间不保持“贴底”。滑块画成一条完整的条并拥有它覆盖的每一行，因此任意位置都能抓取；同一行上的刻度单击仍会跳转，只有指针真的移动才转为拖动。内容不足一屏时滑块隐藏，避免一条无法移动的满高条盖住所有刻度。
- **悬停**：指针下的控件在自身范围内变亮——滑块整条变亮；刻度则变粗成一条铺满轨道全宽的实心带，只占它自己那一行（1 列宽轨道上就是一格实心块，多列宽时整行铺满）。命中范围就是该轨道行，因此点击加粗后的任意一列都能选中该刻度。刻度平时用较暗的颜色，悬停色与轨道底色和强调色都明显区分。指针移动只重绘轨道，不会触发控制器同步。
- **按下**：被按住的控件在自身范围内变暗；刻度被按下时同样会变粗。
- **在轨道上滚轮**：转发给转录区。轨道覆盖 gutter 后，OpenTUI 只把滚轮事件发给命中的节点，所以必须转发。
- **键盘/触控板滚动**：通过 `verticalScrollBar` 的 change 事件跟随，另有 2 Hz 兜底同步。

刻度位置来自已挂载行：`contentY = scrollTop + row.screenY - viewport.screenY`。未挂载的消息在已校准点之间按序号插值；完全没有校准时按序号均分。校准表放在 `storage.memory`，插件热重载后仍可复用；遇到压缩/revert、消息 id 变化、终端宽度变化或检测到内容位移时清空，TUI 退出后丢弃。

## 验证说明

仓库测试包含一个 OpenTUI 0.8.4 无头渲染器，验证了覆盖原生滚动条列、屏幕坐标鼠标处理、滑块拖拽、滚轮转发、悬停/按下绘制、点空白后继续拖动、宿主弹层层级，以及用假 context 加载插件并驱动命令的集成测试。

以下场景未在本环境的真实 OpenCode TUI 里验证：

- `context.keymap.dispatch("session.toggle.scrollbar")` 与 `session.last` 是否可达（插件有安全降级；`/rail diagnose` 会显示自动开启状态）。
- 把 Alt 编码成 ESC 前缀的终端能否识别 `alt+[` / `alt+]`。
- Windows Terminal 与 tmux 下的拖拽手感。
- 空会话、压缩、revert、fork 等会话形态下的宿主行 id；不同时定位与刻度会退化为按序号估计。

## 失败与降级

| 场景 | 行为 |
|---|---|
| 找不到转录区 | 隐藏轨道；记日志并 toast 一次；每 750 ms 重试。 |
| 宿主滚动条关闭且没有 gutter | `autoEnableScrollbar` 为真时转发 `session.toggle.scrollbar`；不可达或无效则退到 `overlay` 并警告一次。 |
| 宿主没有暴露 `@opentui/core` | 停止初始化，toast 一次错误；不影响 TUI。 |
| 某帧绘制抛错 | 跳过该帧，下一次同步重试。 |
| 消息数据尚未同步 | 仍根据挂载行绘制；`session.message.sync` 完成后出现刻度。 |
| 探测到宿主原生轨道 | `disableWhenNativePresent` 为真时停用。 |
| 插件热重载 | cleanup 移除节点与监听；持久化状态保留。 |

## 诊断

`/rail diagnose` 输出：选中的转录区、评分与理由、候选 scrollbox、viewport/轨道矩形、挂载行数、消息/刻度数、校准覆盖率、绘制次数、键位冲突、配置警告、自动开启滚动条状态、最近一次跳转结果。

```text
host: opencode 2.2.5 (stable)
session: ses_...  rail: enabled
transcript: found score=10 [isScrollBox, stickyStart=bottom, contains transcript row ids, contains navigation slack row]
viewport: 0,4 88x32 gutter=1 bar=visible
rail: gutter 88,4 1x32
rows: 43 mounted, 128 known messages, 31 markers
calibrated: 43 messages, 128 rows (61 unique)
renderAfter: called 1284 times, last 12ms ago
keymap conflicts: none
```

## 实现要点

- 按评分寻找转录区 `ScrollBoxRenderable`（sticky bottom、转录行 id、navigation slack），不取第一个 scrollbox。
- 在转录区自己的父节点里、紧挨着转录区挂一个 absolute、buffered 的 `BoxRenderable`，zIndex 1：盖住转录区，但低于补全/输入区/toast/对话框。OpenTUI 的 `zIndex` 只在同一层叠上下文的兄弟节点之间排序；之前直接挂在 `renderer.root` 下，会让轨道盖住宿主根节点内的所有弹层，切掉它们的右边缘。找不到转录区父节点时回退到 `renderer.root`。
- 每帧在 `renderAfter` 里写满整列；buffered 节点使用局部坐标，并保留整帧坐标兜底。屏幕坐标会按父节点的屏幕原点换算成父节点内的相对坐标，布局移动或宿主重建转录区时轨道仍能对齐。`BoxRenderable.renderSelf` 会在 `renderAfter` 之前把节点自己的帧缓冲清成背景色，所以任何一帧少写单元格都会让整列空白一帧；宿主自身也会因为光标闪烁、动画、布局变化等原因重绘，若只在状态变化时重绘就会闪。
- 不向消息之间插 JSX，不替换宿主组件；只有 `autoEnableScrollbar` 会显式转发宿主自己的滚动条命令。

## 开发

```bash
npm install
npm run typecheck
npm run build
npx bun test
```

测试覆盖：投影几何、轨道矩形、定位评分、跳转二分、树遍历、校准/刻度插值、输入映射、OpenTUI 无头渲染与鼠标测试，以及用假 context 加载插件并驱动命令的集成测试。

`npm run check` = 类型检查 + Bun 测试。OpenTUI 原生 FFI 需要 Bun 1.3.14+（或 Node 26.4+）；Node 24 可以类型检查，但不能跑渲染测试。

## 许可

MIT