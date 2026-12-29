/**
 * 看他的屏幕。
 *
 * 抓游戏窗口的画面，交给视觉模型读，产出一句话的「画面」和一个「局面」。
 * 前台窗口采集器（tracker-window.ts）只知道进程名，看不到屏幕里发生了什么；
 * 这里是补上那一半。
 *
 * 抓图走一个一次性的 PowerShell 进程：Add-Type 编译那段 C# 要几百毫秒，
 * 但看的间隔是分钟级，不值得为它常驻一个进程。
 */
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { GamingWatchConfig } from './config.ts'
import { captureFrames, pickFrames, composeStoryboard, cleanupDir } from './storyboard.ts'
import { captureFullScreen, captureWindow, CaptureError, runPowerShell, type PowerShellRunner } from './capture.ts'

/** 屏幕上这一刻是什么局面。`result` 就是"一局刚打完"。 */
export type ScreenPhase = 'fight' | 'result' | 'menu' | 'other'

export interface ScreenReading {
  at: number
  phase: ScreenPhase
  /** 一句话，模型看到的画面内容。 */
  scene: string
  /** 这一帧有没有值得跟他说一句的事。模型判的。 */
  speak: boolean
  /** 值得说时的一句话——刚发生了什么。不值得说就是空串。 */
  moment: string
  /** 模型原文，排查用。 */
  raw: string
}

/** 屏幕观察的活动大类。和游戏对局无关，用于全屏或指定窗口的持续监视。 */
export type DesktopActivity = 'game' | 'work' | 'browse' | 'chat' | 'media' | 'idle' | 'other'

export interface DesktopReading {
  at: number
  activity: DesktopActivity
  /** 一句话：画面里用户主要在做什么。 */
  scene: string
  /** 这一拍有没有值得主动搭话的新变化。 */
  speak: boolean
  /** 值得说时的一句话；不值得就是空串。 */
  moment: string
  /** 模型原文，只用于排查。 */
  raw: string
}

export const ACTIVITY_LABEL: Record<DesktopActivity, string> = {
  game: '玩游戏',
  work: '工作/学习',
  browse: '浏览网页',
  chat: '聊天/沟通',
  media: '看视频/听音乐',
  idle: '桌面/空闲',
  other: '其他',
}

/** 判定顺序即优先级：结算画面里通常也有"战斗"字样，先认结算。 */
const PHASE_RULES: ReadonlyArray<readonly [ScreenPhase, RegExp]> = [
  ['result', /结算|战后|战果|战绩|复盘|撤离|阵亡|死亡|失败|胜利|结束|排名|得分/],
  ['fight', /交战|战斗|对局|进行中|存活|击杀/],
  ['menu', /菜单|准备|配装|大厅|主界面|商城|仓库|匹配|加载/],
]

function classify(text: string): ScreenPhase {
  for (const [phase, re] of PHASE_RULES) if (re.test(text)) return phase
  return 'other'
}

/** 去掉行首列表符号与常见 Markdown 加粗包裹，避免视觉模型输出 `**可说**：**是**` 时解析失败。 */
function stripMd(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')
    .trim()
}

/**
 * 从模型回复里取四样东西。
 *
 * 缺「可说」那一行时按"不说"处理：判不出来就别打扰，
 * 这比赌一把、把没事的一帧说成有事要安全。
 */
export function parseReading(text: string, at: number): ScreenReading | null {
  const raw = text.trim()
  if (!raw) return null
  const lines = raw.split('\n').map(stripMd).filter(Boolean)
  const normalized = lines.join('\n')
  const scene = /画\s*面[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? lines[0] ?? ''
  const phaseText = /局\s*面[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? normalized
  const speakText = /可\s*说[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? ''
  const speak = /^(是|要|有|值得)/.test(speakText)
  const moment = (/因\s*由[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? '').replace(/^(无|没有|暂无)[。.]?$/, '')
  return {
    at,
    phase: classify(phaseText),
    scene: scene.slice(0, 300),
    speak: speak && moment !== '',
    moment: moment.slice(0, 200),
    raw: raw.slice(0, 2000),
  }
}

const DESKTOP_ACTIVITY_RULES: ReadonlyArray<readonly [DesktopActivity, RegExp]> = [
  ['game', /玩游戏|打游戏|游戏中|对局|副本|游戏画面|游戏窗口/],
  ['media', /看视频|视频|电影|番剧|直播|听音乐|音乐|播放器/],
  ['chat', /聊天|微信|QQ|Discord|消息|邮件|会议|通话|社交/],
  ['work', /编程|代码|编辑器|文档|表格|终端|IDE|设计|写作|办公|工作|学习|开发/],
  ['browse', /浏览器|网页|搜索|文章|浏览/],
  ['idle', /桌面|空闲|锁屏|没有打开|无操作/],
]

function classifyDesktopActivity(text: string): DesktopActivity {
  for (const [activity, re] of DESKTOP_ACTIVITY_RULES) if (re.test(text)) return activity
  return 'other'
}

/** 解析全屏 / 指定窗口观察的四行结果。缺“可说”时按不说处理。 */
export function parseDesktopReading(text: string, at: number): DesktopReading | null {
  const raw = text.trim()
  if (!raw) return null
  const lines = raw.split('\n').map(stripMd).filter(Boolean)
  const normalized = lines.join('\n')
  const scene = /画\s*面[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? lines[0] ?? ''
  const activityText = /活\s*动[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? normalized
  const speakText = /可\s*说[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? ''
  const speak = /^(是|要|有|值得)/.test(speakText)
  const moment = (/因\s*由[：:]\s*(.+)/.exec(normalized)?.[1]?.trim() ?? '').replace(/^(无|没有|暂无)[。.]?$/, '')
  return {
    at,
    activity: classifyDesktopActivity(activityText),
    scene: scene.slice(0, 300),
    speak: speak && moment !== '',
    moment: speak && moment !== '' ? moment.slice(0, 200) : '',
    raw: raw.slice(0, 2000),
  }
}

/** 两个 16 位十六进制 dHash 的汉明距离（0~64）。 */
export function dHashDistance(a: string, b: string): number {
  let d = 0
  for (let i = 0; i < 16; i++) {
    const x = parseInt(a[i] ?? '0', 16) ^ parseInt(b[i] ?? '0', 16)
    if (Number.isFinite(x)) { let n = x; while (n) { d += n & 1; n >>= 1 } }
  }
  return d
}

/**
 * 本地变化门控。d: 开头的是全屏 dHash，按阈值比较；s: 开头的是固定窗口 PNG 的 SHA-256，只认完全相同。
 * 没有上一帧、或抓图方式变了，一律不跳过。
 */
export function shouldSkipDesktopHash(lastHash: string | undefined, hash: string, threshold = 3): boolean {
  if (!lastHash || !hash || lastHash[0] !== hash[0]) return false
  if (hash.startsWith('d:')) return dHashDistance(lastHash.slice(2), hash.slice(2)) <= Math.max(0, Math.min(64, Math.round(threshold)))
  return lastHash === hash
}

export interface DesktopHashGate {
  lastHash?: string
  changeThreshold?: number
  /** 手动调用时绕过本地变化门控。 */
  force?: boolean
}

export interface DesktopLookOutcome {
  reading?: DesktopReading
  skipped?: boolean
  hash?: string
  error?: string
}

/** 喂给视觉模型的提示词。 */
function buildPrompt(name: string, watchFor: string | undefined, previousScene: string | undefined, gridFrames = 1, windowLabel = ''): string {
  const intro = windowLabel
    ? `这是手动指定窗口「${windowLabel}」的${gridFrames > 1 ? `连续 ${gridFrames} 帧分镜网格（先左后右、先上后下）` : '画面截图'}，不保证属于当前游戏「${name}」。只描述实际可见内容，用中文回答下面四行（纯文本，不要 Markdown 加粗或多余解释）：`
    : gridFrames > 1
      ? `这是游戏「${name}」的连续画面：${gridFrames} 帧按时间顺序（先左后右、先上后下）拼成一张分镜网格，每格左上角有序号。用中文回答，只输出下面四行（纯文本，不要 Markdown 加粗）：`
      : `这是游戏「${name}」的画面截图。用中文回答，只输出下面四行（纯文本，不要 Markdown 加粗）：`
  const lines = [
    intro,
    '',
    '局面：交战中 / 结算或战后 / 主菜单或准备 / 其他　（四选一，照抄一个；若画面是桌面、浏览器、启动器、黑屏加载或无法辨认，选“其他”）',
    '画面：一句话说清屏幕上实际可见的画面，带上确定看清的数字、地图名或结果，看不清的不要猜',
    '可说：是 / 否　（仅当这一拍出现值得提及的新变化或刚进入结算时写“是”；静态界面、加载页、非游戏窗口写“否”）',
    '因由：可说时一句话写清“刚发生了什么”，不可说就写“无”',
  ]
  if (watchFor) lines.push(`留意重点：${watchFor}`)
  if (previousScene) {
    lines.push(
      '',
      `上一次观察画面：${previousScene}`,
      '请与上一次对比：如果画面基本没变，或仍是同一次击杀/同一件装备/同一张结算页停留，可说必须写“否”，避免重复提醒。',
      '仅在发生明显新变化时写“是”（例如刚击杀或倒地、刚买到或解锁关键装备、血量或弹药见底、刚开局、刚拿到高价值物品、局势明显反转或刚进入结算）。',
    )
  }
  return lines.join('\n')
}

/** 给全屏 / 指定窗口监视的提示词。不把画面当游戏，也不要求模型读出密码之类的内容。 */
export function buildDesktopPrompt(windowLabel: string, previousScene?: string, previousActivity?: string): string {
  const subject = windowLabel
    ? `这是用户指定的窗口「${windowLabel}」的截图（不一定是游戏，也可能没在前台）`
    : '这是用户电脑此刻整个桌面（全部显示器）的截图（不一定是游戏）'
  const lines = [
    `${subject}。只根据清晰可见的内容，用中文简短回答下面四行（纯文本，不要 Markdown）：`,
    '',
    '活动：玩游戏 / 工作学习 / 浏览网页 / 聊天沟通 / 看视频听音乐 / 桌面空闲 / 其他（选一个最接近的）',
    '画面：一句话说清用户此刻主要在哪个程序里做什么；只描述可见事实，不要猜。不要抄录密码、验证码、令牌或聊天隐私原文',
    '可说：是 / 否（只有出现值得自然搭话的明显新变化才写“是”；静态画面、普通滚动、切换标签、打字、重复内容写“否”）',
    '因由：可说时一句话说明刚发生了什么，否则写“无”',
  ]
  if (previousScene) {
    lines.push(
      '',
      `上一次屏幕观察（${previousActivity || '未知活动'}）：${previousScene}`,
      '请与上一次对比：如果内容基本没变，或只是同一个页面的滚动/输入/加载，可说必须写“否”。',
      '只有明显换了一个程序/页面/任务、完成或失败、出现值得关心的新信息时，才写“是”。',
    )
  }
  return lines.join('\n')
}

/** 一次读图的用量，交给宿主记进 session 统计和 usage.jsonl。 */
export interface ScreenUsage {
  promptTokens: number
  completionTokens: number
}

class VisionError extends Error {}

interface LookOptions {
  cfg: GamingWatchConfig
  apiKey: string
  runPowerShell?: PowerShellRunner
}

/**
 * 抓图 + 读图。
 *
 * 就绪与否分开报（`ready` / `blockedReason`），因为没配好和抓图失败是两回事：
 * 前者是配置问题，后者是运行时问题，控制台的提示语不一样。
 */
export class ScreenWatcher {
  private lastError = ''
  private usageSink: ((usage: ScreenUsage, model: string) => void) | null = null

  constructor(private readonly options: LookOptions) {}

  /**
   * 每次读图后回调一次用量。
   *
   * Core 不管 World 自有模型的运行时，所以花费要主动上报，否则看画面这一路的开销
   * 在 usage.jsonl 里完全看不见。
   */
  setUsageSink(sink: (usage: ScreenUsage, model: string) => void): void {
    this.usageSink = sink
  }

  /** 能不能用。不能用时 `blockedReason` 说明缺什么。 */
  ready(): boolean {
    return this.blockedReason() === ''
  }

  blockedReason(): string {
    const { cfg, apiKey } = this.options
    if (!cfg.model) return '没配视觉模型名'
    if (!apiKey) return '没配视觉模型的密钥'
    if (process.platform !== 'win32') return '只在 Windows 上能抓图'
    return ''
  }

  errorText(): string {
    return this.lastError
  }

  /**
   * 抓一次、读一次。任何一步失败都返回 null，调用方当作"这一拍没看到"。
   *
   * `previousScene` 是上一次读到的那句话。给模型做对比用——只看单帧判断不出"刚发生了什么"，
   * 有了上一帧的描述它才能说清哪些是新事、哪些还挂在屏幕上。
   */
  async look(
    proc: string, name: string, watchFor: string | undefined, previousScene?: string,
    target = '', targetTitle = '',
  ): Promise<ScreenReading | null> {
    if (!this.ready()) return null
    const { cfg, apiKey } = this.options
    const run = this.options.runPowerShell ?? runPowerShell
    const frames = Math.max(1, Math.min(9, Math.round(cfg.framesPerLook || 1)))
    let bytes: Uint8Array | undefined, used = 1
    this.lastError = ''
    if (frames > 1) {
      const dir = join(tmpdir(), 'gaming-frames-' + randomUUID())
      try {
        const cap = await captureFrames({ proc, target, targetTitle, frames, intervalMs: cfg.frameIntervalMs || 800,
          maxWidth: cfg.maxWidth, outDir: dir, timeoutMs: cfg.timeoutMs }, run)
        // 抓图失败不重复抓；仅成功抓图后的拼图/文件读取故障允许转单帧。
        if (!cap.ok) { this.lastError = cap.error || '窗口抓不出有效画面'; return null }
        const picked = pickFrames(cap.frames, frames)
        if (picked.length >= 2) {
          const gridFile = join(dir, 'grid.png')
          const cols = picked.length <= 4 ? 2 : 3
          const ok = await composeStoryboard({ files: picked.map(frame => frame.file), out: gridFile,
            cellWidth: Math.max(220, Math.round(cfg.maxWidth / cols)), timeoutMs: cfg.timeoutMs }, run)
          if (ok) { bytes = await readFile(gridFile); used = picked.length }
        }
        if (!bytes?.length) {
          const last = picked.at(-1) ?? cap.frames.at(-1)!
          bytes = await readFile(last.file); used = 1
        }
      } catch { bytes = undefined; used = 1 }
      finally { await cleanupDir(dir) }
    }
    if (!bytes?.length) {
      const file = join(tmpdir(), 'gaming-screen-' + randomUUID() + '.png')
      try {
        await captureWindow({ proc, target, targetTitle, file, maxWidth: cfg.maxWidth, timeoutMs: cfg.timeoutMs }, run)
        bytes = await readFile(file)
        if (!bytes.length) { this.lastError = '抓到的图是空的'; return null }
      } catch (error) {
        this.lastError = error instanceof CaptureError ? error.message : '抓图或画面文件读取失败'
        return null
      } finally { await rm(file, { force: true }).catch(() => {}) }
    }
    try {
      const text = await this.read(bytes, buildPrompt(name, watchFor, previousScene, used, targetTitle || target), cfg, apiKey)
      const reading = parseReading(text, Date.now())
      if (!reading) { this.lastError = '视觉模型返回了空内容'; return null }
      this.lastError = ''
      return reading
    } catch (error) {
      this.lastError = error instanceof VisionError ? error.message
        : error instanceof Error && /^(TimeoutError|AbortError)$/.test(error.name) ? '读图超时，请稍后再试'
        : '视觉模型请求或响应读取失败，请检查模型配置'
      return null
    }
  }

  /**
   * 全屏（target 为空）或指定窗口的持续观察。
   *
   * 和 `look` 的区别：不要求有游戏会话，输出“活动”而不是“局面”。
   * 抓图失败时返回 null，原因放在 errorText()；不留下截图文件。
   */
  async lookDesktop(
    previousScene: string | undefined,
    previousActivity: string | undefined,
    target = '',
    targetTitle = '',
    gate: DesktopHashGate = {},
  ): Promise<DesktopLookOutcome> {
    if (!this.ready()) return { error: this.blockedReason() }
    const { cfg, apiKey } = this.options
    const run = this.options.runPowerShell ?? runPowerShell
    const label = target || targetTitle ? [target, targetTitle].filter(Boolean).join(' · ') : ''
    this.lastError = ''
    const threshold = gate.changeThreshold ?? 3
    let bytes: Uint8Array | undefined
    let hash = ''
    if (label) {
      const file = join(tmpdir(), 'gaming-window-view-' + randomUUID() + '.png')
      try {
        await captureWindow({ proc: target, target, targetTitle, file, maxWidth: cfg.maxWidth, timeoutMs: cfg.timeoutMs }, run)
        bytes = await readFile(file)
        hash = 's:' + createHash('sha256').update(bytes).digest('hex')
      } catch (error) {
        this.lastError = error instanceof CaptureError ? error.message : '抓图或画面文件读取失败'
        return { error: this.lastError }
      } finally { await rm(file, { force: true }).catch(() => {}) }
      if (!gate.force && shouldSkipDesktopHash(gate.lastHash, hash, threshold)) return { skipped: true, hash }
    } else {
      const file = join(tmpdir(), 'gaming-desktop-view-' + randomUUID() + '.png')
      try {
        const capture = await captureFullScreen({ file, maxWidth: cfg.maxWidth, timeoutMs: cfg.timeoutMs }, run)
        hash = 'd:' + capture.hash
        // 抓完先比指纹；基本没变就不读文件、不调视觉模型。
        if (!gate.force && shouldSkipDesktopHash(gate.lastHash, hash, threshold)) return { skipped: true, hash }
        bytes = await readFile(file)
      } catch (error) {
        this.lastError = error instanceof CaptureError ? error.message : '抓图或画面文件读取失败'
        return { error: this.lastError }
      } finally { await rm(file, { force: true }).catch(() => {}) }
    }
    if (!bytes?.length) { this.lastError = '抓到的图是空的'; return { error: this.lastError } }
    try {
      const text = await this.read(bytes, buildDesktopPrompt(label, previousScene, previousActivity), cfg, apiKey)
      const reading = parseDesktopReading(text, Date.now())
      if (!reading) { this.lastError = '视觉模型返回了空内容'; return { error: this.lastError } }
      this.lastError = ''
      return { reading, hash }
    } catch (error) {
      this.lastError = error instanceof VisionError ? error.message
        : error instanceof Error && /^(TimeoutError|AbortError)$/.test(error.name) ? '读图超时，请稍后再试'
        : '视觉模型请求或响应读取失败，请检查模型配置'
      return { error: this.lastError }
    }
  }

  private async read(
    bytes: Uint8Array,
    prompt: string,
    cfg: GamingWatchConfig,
    apiKey: string,
  ): Promise<string> {
    const url = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: cfg.maxTokens,
        // 关思维链要按端点方言给参数，两个都发：写错的那个会被静默忽略。
        // 只发一个而打到 DeepSeek 上时，思维链和正文共用 max_tokens，图一复杂就吃光预算，
        // content 返回空串而 HTTP 仍是 200——调用方看到的是"识别成功但什么都没说"。
        thinking: { type: 'disabled' },
        reasoning: { enabled: false },
        messages: [{
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` } },
            { type: 'text', text: prompt },
          ],
        }],
      }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    })
    if (!res.ok) throw new VisionError(`视觉模型请求失败（HTTP ${res.status}）`)
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    this.usageSink?.(
      { promptTokens: body.usage?.prompt_tokens ?? 0, completionTokens: body.usage?.completion_tokens ?? 0 },
      cfg.model,
    )
    const text = body.choices?.[0]?.message?.content
    if (typeof text !== 'string') throw new VisionError('视觉模型返回的结构不对')
    return text
  }
}
