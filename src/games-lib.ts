import { normalizeProcess } from './proc.ts'
/**
 * 游戏库：把「配置里手填的 slots」「data 目录里 runtime 加的游戏」「老的 games 数组」合成一份。
 *
 * 配置界面的快速区给了 6 个格子（进程名|显示名|别名|看什么），
 * 工具 gaming_library 加的游戏落 `<dataDir>/gaming-lib.json`，重启后还在。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GameConfig, SimpleGamesConfig } from './config.ts'

/** 解析一行 "进程名 | 显示名 | 别名1,别名2 | 看什么"。进程名必填。 */
export function parseGameLine(line: string): GameConfig | null {
  const text = String(line ?? '').trim()
  if (!text) return null
  const parts = text.split(/[|｜]/).map((s) => s.trim())
  const proc = normalizeProcess(parts[0])
  if (!proc) return null
  const name = parts[1] || proc
  const aliases = (parts[2] ?? '').split(/[,，、]/).map((s) => s.trim()).filter(Boolean)
  const watchFor = parts[3] || undefined
  return { id: proc.replace(/[^a-z0-9_-]+/g, '-'), name, processes: [proc], aliases, watchFor }
}

/** 把快速配置区的 6 个格子解析成游戏条目。 */
export function parseSimpleGames(simple: SimpleGamesConfig | undefined): { games: GameConfig[]; warnings: string[] } {
  const games: GameConfig[] = []
  const warnings: string[] = []
  if (!simple) return { games, warnings }
  for (const key of ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6'] as const) {
    const raw = String(simple[key] ?? '').trim()
    if (!raw) continue
    const g = parseGameLine(raw)
    if (!g) { warnings.push(key + ' 的内容认不出：' + raw.slice(0, 40)); continue }
    games.push(g)
  }
  return { games, warnings }
}

export function libraryFile(dataDir: string): string {
  return join(dataDir, 'gaming-lib.json')
}

export function loadLibrary(dataDir: string): GameConfig[] {
  try {
    const file = libraryFile(dataDir)
    if (!existsSync(file)) return []
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter((g): g is GameConfig => !!g && typeof g === 'object' && typeof (g as GameConfig).name === 'string' && Array.isArray((g as GameConfig).processes))
  } catch {
    return []
  }
}

export function saveLibrary(dataDir: string, games: GameConfig[]): void {
  try {
    mkdirSync(dataDir, { recursive: true })
    const file = libraryFile(dataDir)
    const tmp = `${file}.tmp`
    writeFileSync(tmp, JSON.stringify(games, null, 2), 'utf8')
    renameSync(tmp, file)
  } catch { /* 落盘失败下次再说 */ }
}

/** 内置常见游戏识别库（最低优先级兜底，可被用户配置或运行时游戏库覆盖）。 */
export const BUILTIN_GAMES: readonly GameConfig[] = [
  { id: 'valorant', name: '无畏契约', processes: ['valorant-win64-shipping', 'valorant'], aliases: ['VALORANT', '无畏契约'], watchFor: '回合胜负、经济局势、击杀与残局' },
  { id: 'cs2', name: 'CS2', processes: ['cs2', 'csgo'], aliases: ['Counter-Strike 2', '反恐精英'], watchFor: '比分、经济、残局与关键击杀' },
  { id: 'apex', name: 'Apex 英雄', processes: ['r5apex', 'r5apex_dx12'], aliases: ['Apex Legends'], watchFor: '剩余小队、毒圈、击倒与吃鸡结算' },
  { id: 'pubg', name: '绝地求生', processes: ['tslgame'], aliases: ['PUBG', '绝地求生'], watchFor: '存活人数、安全区、淘汰与吃鸡结算' },
  { id: 'lol', name: '英雄联盟', processes: ['league of legends', 'leagueclientux'], aliases: ['League of Legends', '英雄联盟'], watchFor: '人头比、龙团、推塔与胜负结算' },
  { id: 'naraka', name: '永劫无间', processes: ['narakabladepoint'], aliases: ['NARAKA', '永劫无间'], watchFor: '存活人数、暗域、振刀与结算' },
  { id: 'deltaforce', name: '三角洲行动', processes: ['deltaforceclient-win64-shipping', 'df_game_release'], aliases: ['Delta Force', '三角洲行动'], watchFor: '撤离倒计时、交火状态、背包价值与结算' },
  { id: 'eft', name: '逃离塔科夫', processes: ['escapefromtarkov'], aliases: ['Escape from Tarkov', '逃离塔科夫'], watchFor: '撤离状态、战利品、伤势与战局结算' },
  { id: 'ow2', name: '守望先锋', processes: ['overwatch'], aliases: ['Overwatch', '守望先锋'], watchFor: '占点/推车进度、加时与胜负结算' },
  { id: 'blackmyth', name: '黑神话：悟空', processes: ['b1-win64-shipping'], aliases: ['Black Myth: Wukong', '黑神话'], watchFor: 'Boss 血条、倒地与击败演出' },
  { id: 'eldenring', name: '艾尔登法环', processes: ['eldenring'], aliases: ['ELDEN RING', '艾尔登法环'], watchFor: 'Boss 战、卢恩数量与死亡/击败提示' },
  { id: 'bg3', name: '博德之门3', processes: ['bg3', 'bg3_dx11'], aliases: ["Baldur's Gate 3", '博德之门3'], watchFor: '掷骰检定、回合战斗与剧情对话' },
  { id: 'cyberpunk2077', name: '赛博朋克 2077', processes: ['cyberpunk2077'], aliases: ['Cyberpunk 2077'], watchFor: '通缉星级、Boss 战与任务推进' },
  { id: 'genshin', name: '原神', processes: ['yuanshen', 'genshinimpact'], aliases: ['Genshin Impact', '原神'], watchFor: '深渊/副本倒计时、抽卡出金与Boss战' },
  { id: 'starrail', name: '崩坏：星穹铁道', processes: ['starrail'], aliases: ['Honkai: Star Rail', '星穹铁道'], watchFor: '忘却之庭/模拟宇宙战斗与抽卡出金' },
  { id: 'zzz', name: '绝区零', processes: ['zenlesszonezero'], aliases: ['Zenless Zone Zero', '绝区零'], watchFor: '战斗评分、失衡与抽卡出金' },
  { id: 'minecraft', name: 'Minecraft', processes: ['javaw', 'minecraft.windows'], aliases: ['Minecraft'], watchFor: '血量饥饿值、下界/末地与死亡提示' },
  { id: 'terraria', name: '泰拉瑞亚', processes: ['terraria'], aliases: ['Terraria'], watchFor: 'Boss 召唤、血月/事件与击败提示' },
  { id: 'stardew', name: '星露谷物语', processes: ['stardew valley', 'stardewmoddingapi'], aliases: ['Stardew Valley', '星露谷物语'], watchFor: '季节日期、下矿层数与体力' },
  { id: 'hollowknight', name: '空洞骑士', processes: ['hollow_knight', 'hollow knight'], aliases: ['Hollow Knight', '空洞骑士'], watchFor: '血格魂量、Boss 战与长椅' },
]

/**
 * 合并游戏库，按第一个进程名去重（先到先得：原有 games > 快速槽 > runtime 文件 > 内置库）。
 * 内置库独立受 builtinGames 控制，默认开启，所以空库也不会让默认配置完全失效。
 */
export function buildGameLibrary(
  cfg: { games?: GameConfig[]; simple?: SimpleGamesConfig; builtinGames?: boolean },
  dataDir: string,
): { games: GameConfig[]; warnings: string[] } {
  const base = Array.isArray(cfg.games) ? cfg.games : []
  const simple = parseSimpleGames(cfg.simple)
  const disk = loadLibrary(dataDir)
  const out: GameConfig[] = []
  const seen = new Set<string>()
  const add = (g: GameConfig): void => {
    const procs = (g.processes ?? []).map(normalizeProcess).filter(Boolean)
    const key = procs[0] || g.id || g.name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    out.push({ ...g, processes: procs, aliases: g.aliases ?? [] })
  }
  for (const g of base) add(g)
  for (const g of simple.games) add(g)
  for (const g of disk) add(g)
  if (cfg.builtinGames !== false) for (const g of BUILTIN_GAMES) add(g)
  return { games: out, warnings: simple.warnings }
}
