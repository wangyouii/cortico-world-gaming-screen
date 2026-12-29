import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GAMING } from '../src/definition.ts'
import { GAMING_TOOL_SPECS } from '../src/specs.ts'

function makeCtx(cfgOverrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gaming-contract-'))
  const cfg = GAMING.defaults()
  Object.assign(cfg, cfgOverrides)
  if (cfgOverrides.watch) cfg.watch = { ...cfg.watch, ...cfgOverrides.watch }
  if (cfgOverrides.screen) cfg.screen = { ...cfg.screen, ...cfgOverrides.screen }
  return {
    dir,
    ctx: {
      id: 'gaming',
      cfg,
      timezone: 'Asia/Shanghai',
      botName: '测试角色',
      botDir: dir,
      packageDir: process.cwd(),
      dataDir: join(dir, 'data'),
      repoRoot: dir,
      secret: () => '',
      storeSecret: () => {},
      persist: () => {},
      restart: async () => {},
    },
  }
}

test('describe.json matches runtime tools() and specs.ts', () => {
  const disk = JSON.parse(readFileSync(new URL('../describe.json', import.meta.url), 'utf8'))
  const expected = Object.values(GAMING_TOOL_SPECS).map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags }))
  const onDisk = disk.tools.map(({ name, description, parameters, tags }) => ({ name, description, parameters, tags }))
  assert.deepEqual(onDisk.map((t) => t.name).sort(), expected.map((t) => t.name).sort())
  for (const item of onDisk) {
    assert.deepEqual(item, expected.find((t) => t.name === item.name))
  }
})

test('GAMING definition exposes every runtime tool and keeps private keys out of panel', () => {
  const { ctx, dir } = makeCtx()
  try {
    GAMING.preflight(ctx)
    const world = GAMING.create(ctx)
    const names = world.tools().map((t) => t.name)
    const describedNames = GAMING.describe.tools.map((t) => t.name)
    assert.deepEqual([...names].sort(), [...describedNames].sort())
    const ui = world.webUi('zh')
    assert.equal(ui.promptDocs?.some((p) => p.key === 'worlds.gaming.envPrompt' && p.role === 'envPrompt'), true)
    const allProps = (ui.config ?? []).flatMap((g) => Object.keys(g.schema.properties))
    assert.ok(!allProps.includes('worlds.gaming.enabled'))
    assert.ok(!allProps.some((k) => k.endsWith('.apiKey')), 'apiKey 不应出现在 WebUI 明文配置里')
    assert.ok(allProps.includes('worlds.gaming.screen.enabled'))
    assert.ok(allProps.includes('worlds.gaming.screen.reachOut'))
    assert.ok(allProps.includes('worlds.gaming.screen.changeThreshold'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('screen monitor settings are x-hot and defaults are conservative', () => {
  const d = GAMING.defaults()
  assert.equal(d.screen.enabled, false)
  assert.equal(d.screen.reachOut, false)
  assert.equal(d.builtinGames, true)
  const group = worldGroup('world:gaming.screen')
  assert.equal(group.schema.properties['worlds.gaming.screen.enabled']['x-hot'], true)
  assert.equal(group.schema.properties['worlds.gaming.screen.changeThreshold']['x-hot'], true)
})

function worldGroup(id) {
  const { ctx, dir } = makeCtx()
  try {
    return GAMING.create(ctx).webUi('zh').config.find((g) => g.id === id)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
