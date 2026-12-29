/** 扩展入口：默认导出 WorldDefinition。 */
export { GAMING as default, createGamingWorld } from './definition.ts'
export { GAMING_DEFAULTS, GAMING_CONFIG_GROUP, GAMING_SCREEN_CONFIG_GROUP, GAMING_SECRETS, GAMING_WATCH_DEFAULTS, SCREEN_MONITOR_DEFAULTS } from './config.ts'
export { GamingWorld } from './world.ts'
export { ScreenWatcher, parseReading, parseDesktopReading, buildDesktopPrompt, dHashDistance, shouldSkipDesktopHash, ACTIVITY_LABEL, type ScreenPhase, type ScreenReading, type DesktopActivity, type DesktopReading, type DesktopHashGate, type DesktopLookOutcome } from './screen.ts'
export { DesktopMonitor, isPrivateScreen, PRIVATE_PROCESSES, PRIVATE_TITLE_RE } from './desktop-monitor.ts'
export { ForegroundWatcher, type ForegroundSample } from './tracker-window.ts'
export { GameTracker, matchGame, looksLikeGame, DEFAULT_NON_GAME, type GameEvent, type GameSession, type GamingState } from './tracker-logic.ts'
export type { GamingConfigSection, GameConfig, GamingWatchConfig, ScreenMonitorConfig } from './config.ts'
