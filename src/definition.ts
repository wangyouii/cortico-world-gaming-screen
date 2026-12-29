import { withWorldPanel } from './panel-runtime.ts'
import { PANEL_GUIDE } from './panel-guide.ts'
/** Gaming World 的定义。挂载后她会知道他在玩什么，并提供两个查询工具。 */
import { describeTools, type WorldDefinition } from 'cortico/world.ts'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { GAMING_DEFAULTS, GAMING_CONFIG_GROUP, GAMING_SECRETS, GAMING_WATCH_DEFAULTS, SCREEN_MONITOR_DEFAULTS, GAMING_SCREEN_CONFIG_GROUP, type GamingConfigSection, type GamingWatchConfig } from './config.ts'
import { GamingWorld } from './world.ts'
import { GAMING_TOOL_SPECS, GAMING_TOOL_SUMMARIES, GAMING_TOOL_ORDER } from './specs.ts'

export interface GamingDeps {
  dataDir: string
  timezone: string
  /** 视觉模型密钥。空串 = 看画面不可用。 */
  apiKey: string
  /** 余额查询密钥；和视觉模型密钥分开解析。 */
  balanceApiKey?: string
  /** 已解析好（自动回落到当前对话服务商）的视觉配置。 */
  visionCfg?: GamingWatchConfig
}

export function createGamingWorld(cfg: GamingConfigSection, deps: GamingDeps): GamingWorld {
  return new GamingWorld({
    cfg, dataDir: deps.dataDir, timezone: deps.timezone,
    apiKey: deps.apiKey, balanceApiKey: deps.balanceApiKey, visionCfg: deps.visionCfg,
  })
}

/** 读密钥：名字不存在时安静返回空串（不同部署的 .env 变量名不一样）。 */
function readSecret(ctx: { secret: (name: string) => string }, name: string): string {
  try { return ctx.secret(name) || '' } catch { return '' }
}

interface ProviderAccess {
  apiKey: string
  baseUrl: string
  model: string
  supportsVision: boolean
}

/**
 * Coopanion 把当前对话服务的密钥放在 providers/<id>/.env，而 World 的 ctx.secret 读的是
 * 部署根目录 .env；只查 ctx.secret 会导致“已经配了多模态模型却说没配密钥”。
 * 这里只读取当前 provider 的配置和密钥，不扫描、不打印、不落盘。
 */
function readActiveProvider(botDir: string | undefined, ctx: { secret: (name: string) => string }): ProviderAccess {
  const empty: ProviderAccess = { apiKey: '', baseUrl: '', model: '', supportsVision: false }
  if (!botDir) return empty
  try {
    const app = JSON.parse(readFileSync(join(botDir, 'config.json'), 'utf8')) as { activeProvider?: unknown }
    const id = typeof app.activeProvider === 'string' ? app.activeProvider : ''
    if (!id) return empty
    const dir = join(botDir, '..', 'providers', id)
    const pc = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as {
      baseUrl?: unknown; secret?: unknown; multimodal?: unknown; spec?: { model?: unknown }
    }
    const secretName = typeof pc.secret === 'string' ? pc.secret : ''
    let apiKey = secretName ? readSecret(ctx, secretName) : ''
    if (!apiKey && secretName && existsSync(join(dir, '.env'))) {
      const m = new RegExp(`^[ \\t]*${secretName}[ \\t]*=[ \\t]*(\\S+)`, 'm').exec(readFileSync(join(dir, '.env'), 'utf8'))
      apiKey = m?.[1] ?? ''
    }
    return {
      apiKey,
      baseUrl: typeof pc.baseUrl === 'string' ? pc.baseUrl : '',
      model: typeof pc.spec?.model === 'string' ? pc.spec.model : '',
      supportsVision: pc.multimodal === true,
    }
  } catch {
    return empty
  }
}

export const GAMING: WorldDefinition<GamingConfigSection> = withWorldPanel({
  id: 'gaming',
  label: '陪玩',
  defaults: () => ({
    ...GAMING_DEFAULTS,
    watch: { ...GAMING_WATCH_DEFAULTS },
    screen: { ...SCREEN_MONITOR_DEFAULTS },
    balance: { ...GAMING_DEFAULTS.balance },
  }),
  preflight: (ctx) => {
    // 前台窗口靠 Windows API 读，别的平台上这个 World 没有意义。
    if (process.platform !== 'win32') {
      throw new Error(`cortico-world-gaming 只支持 Windows，当前平台是 ${process.platform}`)
    }
    const games = ctx.cfg.games
    if (!Array.isArray(games)) throw new Error('worlds.gaming.games 要是数组')
    for (const [i, g] of games.entries()) {
      if (!g || typeof g !== 'object') throw new Error(`games[${i}] 要是对象`)
      if (!g.id) throw new Error(`games[${i}] 缺 id`)
      if (!g.name) throw new Error(`games[${i}]（${g.id}）缺 name`)
      if (!Array.isArray(g.processes)) throw new Error(`games[${i}]（${g.id}）的 processes 要是数组`)
    }
  },
  create: (ctx) => {
    const provider = readActiveProvider(ctx.botDir, ctx)
    const apiKey = readSecret(ctx, GAMING_SECRETS.vision)
      || readSecret(ctx, 'DEEPSEEK_API_KEY')
      || ctx.cfg.watch?.apiKey
      || provider.apiKey
      || ctx.cfg.balance?.apiKey
      || ''
    const balanceApiKey = ctx.cfg.balance?.apiKey
      || provider.apiKey
      || readSecret(ctx, 'DEEPSEEK_API_KEY')
      || apiKey
    const watch = ctx.cfg.watch ?? { ...GAMING_WATCH_DEFAULTS }
    const visionCfg: GamingWatchConfig = {
      ...GAMING_WATCH_DEFAULTS,
      ...watch,
      baseUrl: watch.baseUrl || (provider.supportsVision ? provider.baseUrl : ''),
      model: watch.model || (provider.supportsVision ? provider.model : ''),
    }
    return createGamingWorld(ctx.cfg, {
      dataDir: ctx.dataDir,
      timezone: ctx.timezone,
      apiKey,
      balanceApiKey,
      visionCfg,
    })
  },
  describe: {
    tools: describeTools(GAMING_TOOL_ORDER.map((key) => GAMING_TOOL_SPECS[key]), GAMING_TOOL_SUMMARIES),
    events: [
      { type: 'gaming.start', description: '识别到游戏会话开始（外部观察）' },
      { type: 'gaming.switch', description: '识别到游戏切换（外部观察）' },
      { type: 'gaming.stop', description: '识别到游戏会话结束（外部观察）' },
      { type: 'gaming.long', description: '游戏时长达到提醒阈值（外部观察）' },
      { type: 'gaming.late', description: '深夜仍在游戏（外部观察）' },
      { type: 'gaming.match', description: '画面识别到一局结束（外部视觉材料）' },
      { type: 'gaming.moment', description: '画面识别到值得注意的时刻（外部视觉材料）' },
      { type: 'gaming.screen', description: '持续屏幕监视识别到值得搭话的新变化（外部视觉材料）' },
      { type: 'gaming.observation', description: '投递时生成的当前游戏、画面及余额快照（外部材料）', trigger: 'piggyback', tags: ['snapshot'] },
      { type: 'gaming.learned', description: '开新游戏时自动搜索的网页摘要（外部材料）', trigger: 'piggyback' },
      { type: 'gaming.balance', description: '看图工具耐久度（余额）低于预警线时的提醒' },
    ],
  },
}, PANEL_GUIDE)

export { GAMING_CONFIG_GROUP }
export { GAMING_SCREEN_CONFIG_GROUP }
