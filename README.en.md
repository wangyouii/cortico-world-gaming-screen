# cortico-world-gaming-screen

A Windows-only **Gaming & Screen Companion World** for [Cortico](https://www.npmjs.com/package/cortico) / [Coopanion](https://github.com/Pal-AI-Lab/Coopanion).

> **Note on naming**: This project is a fork/enhancement of `cortico-world-gaming-alont1` (display name "陪玩"). It observes games and the desktop — it is **not** a Bilibili video watcher (that's `cortico-world-bili-video-pro`).

- **Game awareness**: Tracks the foreground window process and title, with a built-in library of 20 popular PC games plus custom games, session duration, long-session and late-night reminders.
- **Game vision**: Captures multi-frame storyboards while a game is in the foreground and sends them to a vision model to detect match results and noteworthy moments.
- **Desktop / pinned-window monitoring (optional)**: Watches the whole desktop (all monitors) or one pinned window on a schedule, even when no game is running.
- **Token-efficient local gating**: Computes a local `dHash` perceptual hash before calling the vision model. If the screen barely changed, no API call is made. When a game is already being watched, desktop monitoring yields to avoid duplicate calls.
- **External observations only**: Events are pushed with `origin: 'external'`; your persona decides whether and how to speak.

## Privacy & Cost Guards

- **No screenshots kept**: Temporary PNGs live only in the OS temp folder and are deleted right after reading. Only the last 12 text observations are kept in memory.
- **Sensitive windows skipped**: Password managers, lock-screen windows, and window titles containing password / verification code / payment / banking / login / incognito keywords are never captured.
- **Off by default**: Both `watch.enabled` (game vision) and `screen.enabled` (screen monitor) default to `false`. Screen monitoring also defaults to `reachOut: false` (no proactive wakeups).
- **Budget cap**: Default screen monitoring checks every 300s, makes at most 6 automatic vision calls per hour, and uses 768px-wide images with a 200-token output cap.

## Requirements

- Windows 10/11, Node.js >= 22, system `powershell.exe`
- Cortico / Coopanion (`cortico.api = 6`)
- An OpenAI-compatible vision model. On Coopanion, leaving `watch.baseUrl` / `watch.model` / `watch.apiKey` empty automatically falls back to the active multimodal provider.

## Install

```bash
cd <Coopanion data dir>/extensions
corepack pnpm add --ignore-workspace cortico-world-gaming-screen
```

(Replace the package name with your npm package name if you rename it for publishing.) Restart Coopanion, then enable **陪玩** in the Worlds page.

For local source development:

```bash
git clone https://github.com/wangyouii/cortico-world-gaming-screen.git
cd cortico-world-gaming-screen
npm install
npm run check
```

## Configuration Highlights

| Key | Default | Description |
|---|---|---|
| `builtinGames` | `true` | Enable the 20 built-in games |
| `knownGamesOnly` | `true` | Only recognize known games (custom + built-in) |
| `watch.enabled` | `false` | Automatic game screenshot reading |
| `watch.everySec` | `90` | Game screenshot interval (seconds) |
| `screen.enabled` | `false` | Continuous desktop / pinned-window monitor |
| `screen.reachOut` | `false` | Push proactive `gaming.screen` events when the screen changes |
| `screen.everySec` | `300` | Local capture & hash check interval (seconds) |
| `screen.changeThreshold` | `3` | Skip vision model if dHash distance is `<=` this value |
| `screen.maxLooksPerHour` | `6` | Max automatic vision calls per hour |
| `screen.switchImmediately` | `false` | Do a quick local check when the foreground window changes |

## Tools (8)

`gaming_now`, `gaming_recent`, `gaming_look` (`scope`: `auto` / `game` / `desktop`), `gaming_screen` (reads recent text observations without capturing), `gaming_windows`, `gaming_watch_window`, `gaming_library`, `gaming_balance`.

## Development

```bash
npm run check   # typecheck + describe consistency check + tests
```

Tool declarations live in `src/specs.ts` (single source of truth). Run `npm run build:describe` after changing tools, events, or `src/ENV_PROMPT.md`.

## Credits & License

**Special thanks to [ALonT1](https://www.npmjs.com/package/cortico-world-gaming-alont1) for the original project and its core ideas.** The upstream `cortico-world-gaming-alont1` v0.1.23 (MIT) already established the architecture of foreground-window game detection, a game library, multi-frame storyboard vision, and event-driven companionship instead of scripted lines. This fork builds on that design by enabling built-in games by default and extending it with low-token full-screen / pinned-window monitoring, local dHash gating, automatic vision-provider fallback, privacy guards, and engineering tests. This project would not exist without the foundation and ideas shared by the original author.

Licensed under the [MIT License](LICENSE). See [NOTICE](NOTICE) and [README.md](README.md) (Chinese, full documentation).
