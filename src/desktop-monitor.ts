/**
 * 持续屏幕监视：全屏或用户指定的窗口，独立于“是否正在玩游戏”。
 *
 * 省钱的关键是本地变化门控：先抓图并计算指纹，和上一帧基本一样就完全不调用视觉模型。
 * 截图只在临时目录短暂存在，读成文字就删；状态里只留最近若干条文字观察。
 * 密码管理器、支付/密码类标题和锁屏窗口默认跳过，避免把极其敏感的画面送给模型。
 */
import type { ScreenMonitorConfig } from './config.ts'
import { ACTIVITY_LABEL, type DesktopReading, type ScreenWatcher } from './screen.ts'
import type { ForegroundSample } from './tracker-window.ts'
import { matchesAnyProcess, normalizeProcess } from './proc.ts'

/** 这些进程的窗口不做全屏观察。默认表故意保守。 */
export const PRIVATE_PROCESSES: readonly string[] = [
  'keepass', 'keepassxc', '1password', 'bitwarden', 'lastpass', 'dashlane', 'enpass', 'protonpass',
  'lockapp', 'logonui', 'credentialui', 'securityhealthui',
]

/** 这些标题关键字通常意味着屏幕上可能有密码、验证码、支付信息或隐私内容。 */
export const PRIVATE_TITLE_RE = /密码|口令|password|passcode|验证码|网银|网上银行|银行|支付|付款|收款|充值|转账|登录|sign\s*in|log\s*in|私密|无痕|incognito|inprivate/i

export function isPrivateScreen(sample: ForegroundSample | null): boolean {
  if (!sample) return false
  if (matchesAnyProcess(PRIVATE_PROCESSES, sample.proc)) return true
  return PRIVATE_TITLE_RE.test(sample.title || '')
}

function momentKey(text: string): string {
  return text.replace(/[\s，。、！？：；""''（）()·,.!?:;"']/g, '')
}

export interface DesktopTarget { target: string; title: string }

export interface DesktopMonitorCallbacks {
  /** 当前前台窗口，只用来做隐私过滤和判断是否暂停。 */
  foreground: () => ForegroundSample | null
  /** 当前生效的“只看这个窗口”。空字符串 = 看整个桌面。 */
  target: () => DesktopTarget
  /** 主动搭话是否被全局开关/每日上限允许。 */
  canReach: () => boolean
  /** 记一次主动搭话。 */
  noteReach: () => void
  /** 把一条值得搭话的屏幕变化交给宿主。 */
  pushEvent: (reading: DesktopReading, text: string) => Promise<void> | void
  /** 当前前台游戏已经由“看游戏画面”那条链观察时，返回 true，避免同一次画面调用两遍模型。 */
  yieldToGame?: () => boolean
  /** 有新读数或失败状态时通知宿主（用于刷新面板）。 */
  onChange?: () => void
}

type TickTrigger = 'initial' | 'timer' | 'switch'

export class DesktopMonitor {
  private timer: ReturnType<typeof setInterval> | null = null
  private switchTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private busy = false
  private last: DesktopReading | null = null
  private history: DesktopReading[] = []
  private lookTimes: number[] = []
  private lastSpeakAt = 0
  private lastMomentKey = ''
  private lastSkip = ''
  private lastFailure = ''
  private lastHash = ''
  private lastLookAt = 0
  private lastForegroundKey = ''
  private looks = 0
  private unchangedSkips = 0

  constructor(
    private readonly cfg: ScreenMonitorConfig,
    private readonly screen: ScreenWatcher,
    private readonly callbacks: DesktopMonitorCallbacks,
    private readonly now: () => number = Date.now,
  ) {}

  private everyMs(): number {
    return Math.max(15, Number(this.cfg.everySec) || 120) * 1000
  }

  start(): void {
    this.stopped = false
    this.lastSkip = ''
    this.lastForegroundKey = ''
    this.lastLookAt = 0
    if (!this.cfg.enabled || !this.screen.ready()) return
    const everyMs = this.everyMs()
    // 先等画面和采集器稳定一下，再开始第一拍；之后按间隔观察。
    this.timer = setInterval(() => { void this.tick('timer') }, everyMs)
    this.timer.unref?.()
    const first = setTimeout(() => { void this.tick('initial') }, Math.min(2500, everyMs))
    first.unref?.()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    if (this.switchTimer) { clearTimeout(this.switchTimer); this.switchTimer = null }
  }

  enabled(): boolean { return Boolean(this.cfg.enabled) }
  ready(): boolean { return this.screen.ready() }
  current(): DesktopReading | null { return this.last }
  recent(): readonly DesktopReading[] { return this.history }
  count(): number { return this.looks }
  unchanged(): number { return this.unchangedSkips }
  countThisHour(): number {
    const cutoff = this.now() - 3600_000
    this.lookTimes = this.lookTimes.filter((t) => t > cutoff)
    return this.lookTimes.length
  }
  skipped(): string { return this.lastSkip }
  failure(): string { return this.lastFailure || this.screen.errorText() }

  /** 面板/提示词用的短状态。 */
  statusLine(): string {
    if (!this.cfg.enabled) return '屏幕监视未开启'
    if (!this.screen.ready()) return `屏幕监视不可用：${this.screen.blockedReason()}`
    const r = this.last
    if (!r) return this.lastSkip || this.lastFailure || '屏幕监视已开启，正在等待首次观察'
    const note = this.lastSkip || this.lastFailure
    return `${ACTIVITY_LABEL[r.activity]} · ${r.scene}${note ? `（${note}）` : ''}`
  }

  private withinHour(now: number): boolean {
    const cutoff = now - 3600_000
    this.lookTimes = this.lookTimes.filter((t) => t > cutoff)
    const max = Math.max(1, Number(this.cfg.maxLooksPerHour) || 15)
    return this.lookTimes.length < max
  }

  /**
   * 由 World 的主轮询（约 2 秒一次）调用：前台切换后尽快补看一次，不必等到下一个 120 秒。
   * 1.2 秒防抖 + 每次真实观察至少间隔 5 秒，避免 Alt-Tab 风暴烧额度；仍受变化门控和小时上限约束。
   */
  observeForeground(): void {
    if (this.stopped || !this.cfg.enabled || !this.screen.ready()) return
    const sample = this.callbacks.foreground()
    if (!sample) return
    const key = `${sample.pid}|${normalizeProcess(sample.proc)}|${sample.title || ''}`.slice(0, 300)
    if (key === this.lastForegroundKey) return
    this.lastForegroundKey = key
    if (!this.cfg.switchImmediately || this.lastLookAt === 0) return
    if (isPrivateScreen(sample)) return
    if (this.callbacks.yieldToGame?.()) return
    if (this.switchTimer || this.busy) return
    const wait = Math.max(1200, 5000 - (this.now() - this.lastLookAt))
    this.switchTimer = setTimeout(() => {
      this.switchTimer = null
      void this.tick('switch')
    }, wait)
    this.switchTimer.unref?.()
  }

  async tick(trigger: TickTrigger = 'timer'): Promise<void> {
    if (this.stopped || this.busy || !this.cfg.enabled || !this.screen.ready()) return
    const now = this.now()
    if (trigger === 'switch' && now - this.lastLookAt < 5000) return
    if (trigger === 'timer' && this.lastLookAt > 0 && now - this.lastLookAt < this.everyMs() * 0.75) return
    const foreground = this.callbacks.foreground()
    if (isPrivateScreen(foreground)) {
      this.lastSkip = '当前窗口可能包含密码或支付信息，已暂停这一拍屏幕观察'
      this.callbacks.onChange?.()
      return
    }
    if (this.callbacks.yieldToGame?.()) {
      this.lastSkip = '游戏正在前台，由游戏画面观察接管，这一拍不重复调用视觉模型'
      this.callbacks.onChange?.()
      return
    }
    if (!this.withinHour(now)) {
      this.lastSkip = '本小时屏幕观察次数已达上限，稍后自动恢复'
      this.callbacks.onChange?.()
      return
    }
    this.busy = true
    this.lastLookAt = now
    this.lastSkip = ''
    try {
      const target = this.callbacks.target()
      const outcome = await this.screen.lookDesktop(
        this.last?.scene,
        this.last ? ACTIVITY_LABEL[this.last.activity] : undefined,
        target.target,
        target.title,
        { lastHash: this.lastHash, changeThreshold: this.cfg.changeThreshold ?? 3 },
      )
      if (outcome.skipped) {
        this.unchangedSkips++
        if (outcome.hash) this.lastHash = outcome.hash
        this.lastFailure = ''
        return
      }
      if (!outcome.reading) {
        this.lastFailure = outcome.error || this.screen.errorText() || '这一拍没看到屏幕'
        this.callbacks.onChange?.()
        return
      }
      this.lastFailure = ''
      if (outcome.hash) this.lastHash = outcome.hash
      this.accept(outcome.reading, true, now)
    } finally {
      this.busy = false
    }
  }

  /** 手动看一眼：不受间隔、变化门控和每小时上限限制；但仍遵守敏感窗口隐私保护。 */
  async lookNow(): Promise<{ reading?: DesktopReading; error?: string }> {
    if (!this.cfg.enabled) return { error: '屏幕监视没开（在“② 屏幕监视”里开启）。' }
    if (!this.screen.ready()) return { error: this.screen.blockedReason() || '视觉模型还没配好。' }
    const foreground = this.callbacks.foreground()
    if (isPrivateScreen(foreground)) return { error: '当前窗口可能包含密码、验证码或支付信息，已跳过抓图。' }
    if (this.busy) return { error: '上一次屏幕观察还没完成，稍等片刻。' }
    this.busy = true
    this.lastLookAt = this.now()
    try {
      const target = this.callbacks.target()
      const outcome = await this.screen.lookDesktop(
        this.last?.scene,
        this.last ? ACTIVITY_LABEL[this.last.activity] : undefined,
        target.target,
        target.title,
        { lastHash: this.lastHash, changeThreshold: this.cfg.changeThreshold ?? 3, force: true },
      )
      if (!outcome.reading) {
        this.lastFailure = outcome.error || this.screen.errorText() || '这一拍没看到屏幕'
        this.callbacks.onChange?.()
        return { error: this.lastFailure }
      }
      this.lastFailure = ''
      if (outcome.hash) this.lastHash = outcome.hash
      this.accept(outcome.reading, false, this.now())
      return { reading: outcome.reading }
    } finally {
      this.busy = false
    }
  }

  private accept(r: DesktopReading, countTowardHour: boolean, at: number): void {
    this.looks++
    if (countTowardHour) this.lookTimes.push(at)
    this.last = r
    this.history.push(r)
    if (this.history.length > 12) this.history = this.history.slice(-12)
    if (!this.stopped) this.maybeReach(r)
    this.callbacks.onChange?.()
  }

  private maybeReach(r: DesktopReading): void {
    if (!r.speak) return
    const key = momentKey(r.moment)
    if (!key || key === this.lastMomentKey) return
    if (!this.callbacks.canReach()) return
    const gap = Math.max(30, Number(this.cfg.speakGapSec) || 180) * 1000
    if (this.now() - this.lastSpeakAt < gap) return
    this.lastSpeakAt = this.now()
    this.lastMomentKey = key
    this.callbacks.noteReach()
    const target = this.callbacks.target()
    const scope = target.target || target.title ? '指定窗口' : '屏幕'
    const text = `刚刚的${scope}观察：${r.moment}（画面：${r.scene}）`
    try {
      const pushed = this.callbacks.pushEvent(r, text)
      if (pushed instanceof Promise) void pushed.catch(() => {})
    } catch { /* 推不出去不影响下一拍 */ }
  }
}
