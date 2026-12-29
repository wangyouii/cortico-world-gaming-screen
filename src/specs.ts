import type { ToolDef } from 'cortico/core/types.ts'

export type ToolSpecDecl = Omit<ToolDef, 'handler'>

/**
 * 工具声明的唯一来源：实例 tools()、WorldDefinition.describe 和 describe.json 都从这里派生。
 * 不要在 handler 或 definition.ts 里另外手写一份 description / parameters。
 */
export const GAMING_TOOL_SPECS: Readonly<Record<string, ToolSpecDecl>> = {
  gaming_look: {
    name: 'gaming_look',
    description: '现在看一眼主人的屏幕。scope=auto（默认）有游戏就看游戏画面，没有就开全屏观察；scope=game 只看游戏；scope=desktop 强制看整个桌面或快速配置指定的窗口。',
    tags: ['read'],
    parameters: {
      type: 'object', additionalProperties: false, properties: {
        scope: { type: 'string', enum: ['auto', 'game', 'desktop'], description: 'auto=默认；game=只看游戏；desktop=看整个桌面/指定窗口。' },
      },
    },
  },
  gaming_screen: {
    name: 'gaming_screen',
    description: '查看屏幕持续监视是否开启，以及最近几次全屏/指定窗口观察到的文字（不会重新抓图）。',
    tags: ['read'],
    parameters: { type: 'object', additionalProperties: false, properties: {} },
  },
  gaming_now: {
    name: 'gaming_now',
    description: '看主人现在在玩什么游戏、这一局玩了多久。想知道"要不要接一句游戏的话"时用。',
    tags: ['read'],
    parameters: { type: 'object', additionalProperties: false, properties: {} },
  },
  gaming_library: {
    name: 'gaming_library',
    description: '游戏库管理：列出当前认得的游戏、添加一个游戏、或删掉之前加的游戏。添加会写进 data/gaming-lib.json（重启后还在）。',
    tags: ['write'],
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove'], description: 'list=看；add=加；remove=删。' },
        process: { type: 'string', description: '进程名（add/remove 用；不带 .exe，小写）。' },
        name: { type: 'string', description: '显示名（add 用，可空）。' },
        aliases: { type: 'string', description: '标题别名，逗号分隔（add 用，可空）。' },
        watchFor: { type: 'string', description: '这游戏里留意什么（add 用，可空）。' },
      },
      required: ['action'],
    },
  },
  gaming_balance: {
    name: 'gaming_balance',
    description: '查看图工具的"耐久度"（DeepSeek 账户余额、预警线、够不够继续看画面）。想知道还能看多久画面时用。',
    tags: ['read'],
    parameters: { type: 'object', additionalProperties: false, properties: {} },
  },
  gaming_windows: {
    name: 'gaming_windows',
    description: '列出她现在能看到的窗口（进程名 + 标题 + 尺寸），用来挑一个"只看这个窗口"。只在 Windows 上有效。',
    tags: ['read'],
    parameters: { type: 'object', additionalProperties: false, properties: {} },
  },
  gaming_watch_window: {
    name: 'gaming_watch_window',
    description: '指定她看哪个窗口（而不是跟着正在玩的游戏进程/整个桌面）。Windows 用。target=进程名，title=标题关键字，clear=true 恢复自动。',
    tags: ['write'],
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        target: { type: 'string', description: '进程名，比如 chrome、notepad。' },
        title: { type: 'string', description: '窗口标题里包含的关键字。' },
        clear: { type: 'boolean', description: 'true = 恢复跟着游戏进程自动选。' },
      },
      required: [],
    },
  },
  gaming_recent: {
    name: 'gaming_recent',
    description: '看最近他在玩什么——开局、换游戏、退出的记录。翻"他今天玩了啥"时用。',
    tags: ['read'],
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        count: { type: 'integer', description: '看几条，默认 8。' },
      },
      required: [],
    },
  },
}

export const GAMING_TOOL_ORDER = [
  'gaming_look', 'gaming_screen', 'gaming_now', 'gaming_recent',
  'gaming_windows', 'gaming_watch_window', 'gaming_balance', 'gaming_library',
] as const

/** 面向人类（面板/扩展市场）的摘要，供 describeTools 合并。 */
export const GAMING_TOOL_SUMMARIES: Readonly<Record<string, string>> = {
  gaming_look: '抓一张最新画面并读出内容；支持只看游戏或只看全屏/指定窗口。',
  gaming_screen: '读取最近的屏幕观察记录，不触发新的截图或模型调用。',
  gaming_now: '查询当前游戏会话、持续时长与今日累计。',
  gaming_library: '查看或修改本机游戏识别库。',
  gaming_balance: '查询视觉模型账户余额与“耐久度”。',
  gaming_windows: '列出当前可见窗口供选择固定观察目标。',
  gaming_watch_window: '固定观察某个窗口，或恢复自动选择。',
  gaming_recent: '查询最近的开局、换游戏和退出记录。',
}

export function toolSpec(key: keyof typeof GAMING_TOOL_SPECS): ToolSpecDecl {
  return structuredClone(GAMING_TOOL_SPECS[key])
}
