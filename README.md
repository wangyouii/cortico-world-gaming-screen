# cortico-world-gaming-screen

> Cortico / Coopanion 的「陪玩 + 屏幕监视」World：知道主人在玩什么、玩多久，在值得说一句的时候递一句话过去；不玩游戏时也能安静地观察整个屏幕或指定窗口，而且**本地先判断画面有没有变，省掉大部分视觉模型调用**。

[![CI](https://github.com/wangyouii/cortico-world-gaming-screen/actions/workflows/ci.yml/badge.svg)](https://github.com/wangyouii/cortico-world-gaming-screen/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Windows-blue)

> **名称说明**：本包的前身是 `cortico-world-gaming-alont1`（显示名「陪玩」），有时会被和 B 站视频陪看插件 `cortico-world-bili-video-pro`（显示名「陪看」）混淆。本项目做的是**游戏与桌面屏幕观察**，不负责抓 B 站视频流。

## 它做什么

- **知道你在玩什么**：读前台窗口进程名与标题，匹配自建游戏库 + 内置 20 款常见游戏（无畏契约、CS2、Apex、PUBG、LOL、永劫无间、三角洲行动、塔科夫、原神、星铁、绝区零、黑神话、法环、Minecraft 等），统计时长、深夜/长时游玩提醒。
- **看懂游戏画面**：游戏在前台时按间隔抓多帧、去重拼成分镜网格，交给视觉模型读局面，一局结束或出现值得注意的新动态时以事件形式交给角色。
- **不玩游戏也能看屏幕（可选）**：「② 屏幕监视」定时观察整个桌面，或在「① 快速配置」里固定只看某个窗口。
- **本地变化门控，省 Token**：每次抓图先在本地计算 `dHash` 指纹，前后差异很小就不调用视觉模型；游戏在前台时交给游戏画面通道，不重复看图。
- **不替角色决定说什么**：World 只推送客观观察到的事实事件（`origin: 'external'`），说不说、用什么语气由角色人格决定。

## 它刻意不做

- 不录音、不读键鼠、不做录屏回放；只生成文字观察。
- 不保存历史截图：截图写到系统临时目录，视觉模型读完即删；内存里只保留最近 12 条文字观察。
- **隐私窗口直接跳过**：密码管理器（KeePass / 1Password / Bitwarden 等）、锁屏窗口，以及标题包含「密码 / 验证码 / 支付 / 网银 / 登录 / 无痕 / password / incognito」等字样的窗口默认不抓图。
- 所有密钥优先走 `.env` 或当前服务商配置，`apiKey` 类字段不显示在 WebUI 配置表单里。

> **提醒**：开启看画面或屏幕监视会把截图发给配置的视觉模型服务商，并消耗 API 额度。默认屏幕监视关闭、屏幕变化不主动搭话，请按需开启。

## 系统要求

- **Windows 10 / 11**（仅支持 Windows；前台窗口与抓图依赖 Win32 API 和系统自带 `powershell.exe`）
- Node.js **>= 22**
- Cortico / Coopanion（`cortico.api = 6`，已在 Coopanion 0.2.x / Cortico 0.2.x 上验证）
- 视觉模型：需要一个 OpenAI 兼容的多模态模型端点；在 Coopanion 中若留空，会自动使用当前对话服务商的多模态配置（例如 `deepseek-flash`）

## 安装

### 方式 A：Coopanion 控制台安装（发布到 npm 后）

在控制台「扩展」页搜索 `cortico-world-gaming-screen`，或手动安装：

```bash
cd <你的 Coopanion 数据目录>\extensions
corepack pnpm add --ignore-workspace cortico-world-gaming-screen
```

装完后重启 Coopanion，在控制台「World」页启用「陪玩」；**修改源码包或更换版本后需要重启进程**（Cortico 启动时加载扩展定义）。

### 方式 B：本地源码安装（开发 / 自用）

```bash
git clone https://github.com/wangyouii/cortico-world-gaming-screen.git
cd cortico-world-gaming-screen
npm install
npm run check
```

然后在 `<Coopanion 数据目录>\extensions` 目录中通过本地路径安装，再重启 Coopanion 并在控制台「World」页启用「陪玩」：

```bash
cd <你的 Coopanion 数据目录>\extensions
corepack pnpm add --ignore-workspace link:<克隆下来的绝对路径>
```

> **与上游不共存**：本包沿用 World id `gaming`、`worlds.gaming` 配置和 `gaming_*` 工具名，方便无缝替换上游 `cortico-world-gaming-alont1`。**请不要同时安装并启用上游版**，否则会冲突。迁移时先停用/卸载上游版，再启用本包；已有的 `worlds.gaming.*` 配置、`gaming.json`、`gaming-lib.json` 会自动沿用。

## 快速配置（控制台）

启用后进入「陪玩」页面，从上到下有三块：

### ① 快速配置：看哪个窗口 + 游戏库

- **只看这个窗口（进程名）**：下拉列出当前可见窗口的进程名。选好后，游戏画面与屏幕监视都优先抓这个窗口；留空则跟随游戏或看整个桌面。
- **窗口标题关键字**：进程名不唯一时（例如多个浏览器进程），配合标题进一步筛选。同时填写时必须同时满足。
- **游戏库 6 格**：格式为 `进程名 | 显示名 | 别名1,别名2 | 留意什么`，例如：

  ```text
  escapefromtarkov | 逃离塔科夫 | 塔科夫,Tarkov | 这局活着出来没、带出多少
  ```

  也可以在聊天里让模型调用 `gaming_library` 增删游戏（写入 `data/gaming-lib.json`，重启保留）。内置 20 款游戏默认已经开启，不需要先填满格子。

### 陪玩主配置

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `builtinGames` | `true` | 启用内置 20 款常见游戏识别 |
| `knownGamesOnly` | `true` | 只认已知游戏（库 + 内置库）。关闭后任何非黑名单有标题窗口都会被当成游戏，容易误判，慎关 |
| `reachOut` | `true` | 开局 / 换游戏 / 玩太久 / 深夜是否主动推事件 |
| `watch.enabled` | `false` | 游戏画面自动观察（分镜抽帧给视觉模型） |
| `watch.everySec` | `90` | 游戏画面抽帧间隔（秒） |
| `watch.maxWidth` | `768` | 送模型前截图缩放到此宽度以内 |
| `watch.maxTokens` | `200` | 视觉模型单次最大输出 tokens |
| `watch.framesPerLook` | `4` | 一次看几帧拼分镜（1 = 单帧） |
| `watch.model` / `watch.baseUrl` | `""` | 留空自动使用当前多模态对话服务商；填了则覆盖 |

### ② 屏幕监视：全屏 / 指定窗口

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `screen.enabled` | `false` | 开启持续屏幕监视 |
| `screen.reachOut` | `false` | 屏幕变化时是否主动推事件搭话；关闭时只更新观察状态，不主动唤醒模型 |
| `screen.everySec` | `300` | 本地检查间隔（秒） |
| `screen.maxLooksPerHour` | `6` | 每小时自动调用视觉模型上限（防费用失控） |
| `screen.changeThreshold` | `3` | dHash 变化阈值（0~16）。前后差异不超过它就不调用视觉模型；`0` 表示完全相同才跳过 |
| `screen.switchImmediately` | `false` | 前台窗口切换时是否约 1.5 秒后尽快补看一次（仍受变化门控和每小时上限约束） |
| `screen.speakGapSec` | `600` | 两次屏幕搭话至少间隔（秒） |

**省 Token 小贴士**：想更省，把 `changeThreshold` 调到 4~5、`everySec` 调到 300~600；想更灵敏，把 `changeThreshold` 调到 1~2，并开启 `switchImmediately`。

## 密钥配置

按优先级查找：

1. `OPENROUTER_API_KEY`（部署目录 `.env` 或环境变量）
2. `DEEPSEEK_API_KEY`（部署目录 `.env` 或环境变量）
3. 控制台 `watch.apiKey`（建议留空，避免明文存 config）
4. Coopanion 当前激活服务商（`providers/<id>/config.json` + 对应 `.env`）的密钥——前提是服务商配置 `multimodal: true` 或你手动指定了 `watch.model` / `watch.baseUrl`

如果 Coopanion 把视觉模型密钥放在 `providers/deepseek/.env`，本包也会自动读取；**密钥只读进内存，不打印、不复制到其他文件**。

## 工具一览（共 8 个）

| 工具 | 参数 | 作用 |
|---|---|---|
| `gaming_now` | 无 | 当前游戏、持续时长、今日累计 |
| `gaming_recent` | `count` | 最近开局 / 换游戏 / 退出记录 |
| `gaming_look` | `scope`: `auto` / `game` / `desktop` | 立即看最新画面；不受抽帧间隔、变化阈值和小时上限限制 |
| `gaming_screen` | 无 | 查看屏幕监视状态和最近的文字观察（不抓图、不花钱） |
| `gaming_windows` | 无 | 列出当前可见窗口（进程 + 标题 + 尺寸） |
| `gaming_watch_window` | `target`, `title`, `clear` | 固定只看某个窗口；`clear=true` 恢复自动 |
| `gaming_library` | `action` (`list`/`add`/`remove`), `process`, `name`, `aliases`, `watchFor` | 管理游戏库 |
| `gaming_balance` | 无 | 查询 DeepSeek 余额（「看图工具耐久度」） |

## 事件一览

- `gaming.start` / `gaming.switch` / `gaming.stop` / `gaming.long` / `gaming.late`：游戏会话与时长事件
- `gaming.match` / `gaming.moment`：游戏画面识别出的结算或局中新动态
- `gaming.screen`：屏幕监视识别出的、值得搭话的新变化（需开启 `screen.reachOut`）
- `gaming.observation`：被动 piggyback 快照（当前游戏 + 最近游戏画面 + 最近屏幕观察 + 余额耐久度）
- `gaming.learned`：开新游戏时搜索到的网页摘要（`piggyback`）
- `gaming.balance`：看图工具余额低于预警线提醒

## 开发与贡献

```bash
npm install
npm run typecheck        # TypeScript 严格类型检查
npm test                 # 运行单元测试与契约测试（不碰真实桌面、不需要密钥）
npm run build:describe   # 修改工具或提示词后重新生成 describe.json
npm run check:describe   # 校验 describe.json 与代码一致
npm run check            # 一键跑完上面全部检查
```

- 工具声明统一维护在 `src/specs.ts`，不要在 `world.ts` 的 handler 里另写 `name/description/parameters`。
- 改了工具、事件或 `src/ENV_PROMPT.md` 后，运行 `npm run build:describe` 并提交更新后的 `describe.json`。
- PR 请确保 `npm run check` 通过（CI 在 `windows-latest` 上运行）。

## 致谢与许可

- **特别感谢 [ALonT1](https://www.npmjs.com/package/cortico-world-gaming-alont1) 提供的原项目与核心思路。**
  上游 [cortico-world-gaming-alont1](https://www.npmjs.com/package/cortico-world-gaming-alont1) v0.1.23（MIT License）已经把「前台窗口识别 + 游戏库 + 多帧分镜看画面 + 以客观事件而不是预设台词驱动角色」这套架构跑通了；本项目将其默认启用内置游戏库，并沿着这份设计继续扩展出低 Token 全屏/窗口持续监视、本地 dHash 变化门控、自动视觉服务商回落、隐私保护和测试工程化。没有原作者打下的基础和思路，就没有这个分支。
- 基于 [MIT License](LICENSE) 开源，保留原版权声明（见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)）。

> 本项目为社区第三方扩展，与游戏官方、Cortico 或 Coopanion 官方无隶属关系。请在遵守游戏用户协议与当地法律的前提下使用屏幕观察功能。
