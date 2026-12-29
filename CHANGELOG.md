# Changelog

## 1.0.0 — 开源首发

基于 `cortico-world-gaming-alont1@0.1.23`（MIT，作者 ALonT1）改进并独立开源：

### 新增

- **内置 20 款常见游戏默认可识别**：新增独立开关 `builtinGames`（默认开启），不再因为自建游戏库为空而永远判定“没在玩”；自建库优先于内置库。
- **② 屏幕监视（全屏 / 指定窗口）**：不要求正在玩游戏，定时观察整个桌面或「只看这个窗口」指定的窗口。
  - 本地 dHash 变化门控：画面差异不超过 `changeThreshold` 时跳过视觉模型调用。
  - 游戏在前台且游戏画面观察开启时由游戏画面接管，避免重复读图。
  - 独立开关 `screen.reachOut`（默认关闭）：屏幕变化只更新观察状态，不主动唤醒主模型。
  - 每小时自动视觉调用上限（默认 6 次）、定时检查间隔（默认 300 秒）、可配置的窗口切换补看。
- **自动使用当前对话服务商**：视觉端点、模型或密钥留空时，自动回落到 Coopanion 当前多模态服务商的配置与密钥（含 `providers/<id>/.env`），余额密钥独立解析。
- **新增 `gaming_screen` 工具**：读取最近的屏幕文字观察，不重新抓图。
- **`gaming_look` 支持 `scope`**：`auto` / `game` / `desktop`。
- 新增 `gaming.screen` 事件与 `worlds.gaming.screen` 面板配置组。

### 隐私与安全

- 密码管理器、锁屏进程，以及标题含密码、验证码、支付、网银、登录、无痕等字样的窗口自动跳过抓图。
- 临时截图只存在于系统临时目录，读取后立即删除；内存只保留最近 12 条文字观察。
- `apiKey` 类字段不在 WebUI 明文配置中展示。
- 外部观察统一标记为 `origin: 'external'`，提示词明确要求模型只把它当参考资料。

### 修复与工程化

- 修复 `- **活动**：…`、`**可说**：是` 等 Markdown 加粗/列表开头的四行解析。
- 工具声明统一到 `src/specs.ts`，消除 `tools()` 与 `describe.json` 漂移。
- `describe.json` 改由脚本生成，`npm run check:describe` 可在 CI 中校验一致性。
- 补齐 `npm test`、`npm run typecheck`、契约测试与 GitHub Actions（Windows）CI。
