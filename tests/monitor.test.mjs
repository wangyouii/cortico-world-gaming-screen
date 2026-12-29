import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildGameLibrary, BUILTIN_GAMES } from '../src/games-lib.ts'
import { parseDesktopReading, parseReading, buildDesktopPrompt, ACTIVITY_LABEL, dHashDistance, shouldSkipDesktopHash } from '../src/screen.ts'
import { DesktopMonitor, isPrivateScreen, PRIVATE_PROCESSES } from '../src/desktop-monitor.ts'

test('built-in game library works out of the box and custom entries override it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gaming-lib-test-'))
  try {
    const builtin = buildGameLibrary({ games: [], simple: undefined, builtinGames: true }, dir)
    assert.equal(builtin.games.length, BUILTIN_GAMES.length)
    assert.ok(builtin.games.some((g) => g.processes.includes('escapefromtarkov')))
    const off = buildGameLibrary({ games: [], simple: undefined, builtinGames: false }, dir)
    assert.equal(off.games.length, 0)
    const custom = buildGameLibrary({
      builtinGames: true,
      games: [{ id: 'my-eft', name: '我的塔科夫', processes: ['escapefromtarkov'], aliases: [] }],
    }, dir)
    assert.equal(custom.games.length, BUILTIN_GAMES.length)
    assert.equal(custom.games.find((g) => g.processes.includes('escapefromtarkov')).name, '我的塔科夫')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('desktop reading parses markdown, flags a new event and classifies activity', () => {
  const text = [
    '**活动**：看视频听音乐',
    '- **画面**：浏览器里正在播放一场游戏比赛视频，标题写着总决赛。',
    '**可说**：是',
    '**因由**：视频进入了最后一局决胜时刻。',
  ].join('\n')
  const r = parseDesktopReading(text, 123)
  assert.ok(r)
  assert.equal(r.at, 123)
  assert.equal(r.activity, 'media')
  assert.match(r.scene, /总决赛/)
  assert.equal(r.speak, true)
  assert.equal(r.moment, '视频进入了最后一局决胜时刻。')
  assert.equal(ACTIVITY_LABEL[r.activity], '看视频/听音乐')
})

test('static desktop observation is not speakable even if the model rambles', () => {
  const r = parseDesktopReading('活动：工作学习\n画面：编辑器里开着一个终端窗口。\n可说：否\n因由：没有新变化', 1)
  assert.ok(r)
  assert.equal(r.activity, 'work')
  assert.equal(r.speak, false)
  assert.equal(r.moment, '')
})

test('existing game reading parser still works after refactor', () => {
  const r = parseReading('局面：结算或战后\n画面：结算页面显示撤离成功，带出 120 万。\n可说：是\n因由：刚撤离成功', 2)
  assert.ok(r)
  assert.equal(r.phase, 'result')
  assert.equal(r.speak, true)
})

test('desktop prompt distinguishes full desktop and pinned window', () => {
  assert.match(buildDesktopPrompt('', '上次画面', '工作/学习'), /整个桌面/)
  assert.match(buildDesktopPrompt('chrome · 文档', undefined, undefined), /指定的窗口「chrome · 文档」/)
  assert.match(buildDesktopPrompt('', '上次画面', '工作/学习'), /上一次屏幕观察/)
})

test('sensitive windows are skipped before capture', () => {
  assert.equal(isPrivateScreen({ pid: 1, proc: 'KeePassXC.exe', desc: '', title: 'Vault' }), true)
  assert.equal(isPrivateScreen({ pid: 1, proc: 'msedge', desc: '', title: '网上银行 - 付款' }), true)
  assert.equal(isPrivateScreen({ pid: 1, proc: 'msedge', desc: '', title: 'Rust 文档 - 搜索' }), false)
  assert.ok(PRIVATE_PROCESSES.includes('logonui'))
})

test('dHash gate skips unchanged desktop frames and never confuses hash modes', () => {
  const same = 'd:1234567890abcdef'
  assert.equal(dHashDistance('0000000000000000', '0000000000000001'), 1)
  assert.equal(shouldSkipDesktopHash(same, same, 3), true)
  assert.equal(shouldSkipDesktopHash(same, 'd:1234567890abcdee', 3), true)
  assert.equal(shouldSkipDesktopHash(same, 'd:1234567890abcde0', 3), false)
  assert.equal(shouldSkipDesktopHash('d:' + '0'.repeat(16), 'd:' + 'f'.repeat(16), 3), false)
  assert.equal(shouldSkipDesktopHash('s:abc', 's:abc', 3), true)
  assert.equal(shouldSkipDesktopHash('s:abc', 's:abd', 3), false)
  assert.equal(shouldSkipDesktopHash('s:abc', 'd:abc', 3), false)
  assert.equal(shouldSkipDesktopHash(undefined, same, 3), false)
  assert.equal(shouldSkipDesktopHash(same, same, 0), true)
})

function fakeMonitor({ privateForeground = false, speak = true, outcomes = [] } = {}) {
  let target = ''
  let tick = 0
  let gate = null
  let clock = 1_000_000
  let foreground = { pid: 1, proc: privateForeground ? 'keepass' : 'Code', desc: '', title: 'main.ts' }
  const pushed = []
  const screen = {
    ready: () => true,
    blockedReason: () => '',
    errorText: () => '',
    async lookDesktop(previousScene, previousActivity, t, title, opts) {
      tick++
      gate = opts
      if (outcomes[tick - 1] === 'skip') return { skipped: true, hash: opts?.lastHash || 'd:' + '0'.repeat(16) }
      return {
        reading: {
          at: clock, activity: 'work', scene: `第 ${tick} 次看到编辑器`, speak,
          moment: speak ? '刚刚保存了文件' : '', raw: '',
        },
        hash: 'd:' + String(tick).padStart(16, '0'),
      }
    },
  }
  const monitor = new DesktopMonitor(
    { enabled: true, everySec: 120, maxLooksPerHour: 15, speakGapSec: 180, changeThreshold: 3, switchImmediately: true },
    screen,
    {
      foreground: () => foreground,
      target: () => ({ target, title: '' }),
      canReach: () => true,
      noteReach: () => {},
      pushEvent: (r, text) => { pushed.push({ r, text }) },
    },
    () => clock,
  )
  return {
    monitor, pushed, getTick: () => tick, gate: () => gate, advance: (ms) => { clock += ms },
    setTarget: (v) => { target = v }, setForeground: (v) => { foreground = v },
  }
}

test('monitor skips private windows and deduplicates repeated speak events', async () => {
  const privateRun = fakeMonitor({ privateForeground: true })
  await privateRun.monitor.tick()
  assert.equal(privateRun.getTick(), 0)
  assert.match(privateRun.monitor.skipped(), /暂停/)

  const run = fakeMonitor({ speak: true })
  await run.monitor.tick()
  run.advance(100_000)
  await run.monitor.tick()
  assert.equal(run.getTick(), 2)
  assert.equal(run.monitor.count(), 2)
  assert.equal(run.pushed.length, 1)
  assert.match(run.pushed[0].text, /刚刚保存了文件/)
  assert.equal(run.monitor.recent().length, 2)
})

test('unchanged desktop frames are skipped locally and do not count as model looks', async () => {
  const run = fakeMonitor({ speak: false, outcomes: ['read', 'skip', 'read'] })
  await run.monitor.tick()
  run.advance(100_000)
  await run.monitor.tick()
  run.advance(100_000)
  await run.monitor.tick()
  assert.equal(run.getTick(), 3)
  assert.equal(run.monitor.count(), 2)
  assert.equal(run.monitor.unchanged(), 1)
  assert.equal(run.monitor.countThisHour(), 2)
  assert.equal(run.gate().changeThreshold, 3)
})

test('switching foreground window triggers a prompt look without waiting for the next interval', async () => {
  const run = fakeMonitor({ speak: false })
  run.monitor.observeForeground() // first sample only establishes the baseline
  await run.monitor.tick()
  assert.equal(run.getTick(), 1)
  run.advance(10_000)
  run.setForeground({ pid: 2, proc: 'msedge', desc: '', title: 'Rust 文档' })
  run.monitor.observeForeground()
  await new Promise((resolve) => setTimeout(resolve, 1400))
  assert.equal(run.getTick(), 2)
  assert.equal(run.monitor.count(), 2)
})

test('manual look ignores the hourly budget but still respects private window guard', async () => {
  const run = fakeMonitor({ speak: false })
  const r = await run.monitor.lookNow()
  assert.ok(r.reading)
  assert.equal(run.getTick(), 1)
  assert.equal(run.gate().force, true)
  const p = fakeMonitor({ privateForeground: true })
  const blocked = await p.monitor.lookNow()
  assert.ok(blocked.error)
  assert.equal(p.getTick(), 0)
})
