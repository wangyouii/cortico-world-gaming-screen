/**
 * 从 src/definition.ts 生成 describe.json，并在 --check 模式下校验它与代码一致。
 * 优先使用 Cortico 的 exportDescribe（完整干装载，连提示词模板一起导出）；
 * 若运行环境无法加载完整 Cortico 内部模块，则退化为仅用公开声明生成。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { GAMING } from '../src/definition.ts'
import { describeTools } from 'cortico/world.ts'
import { GAMING_TOOL_SPECS, GAMING_TOOL_SUMMARIES, GAMING_TOOL_ORDER } from '../src/specs.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'describe.json')
const check = process.argv.includes('--check')

let describe = null
try {
  const { exportDescribe } = await import('cortico/extensions/describe-export.ts')
  const scratchDir = mkdtempSync(join(tmpdir(), 'gaming-describe-'))
  try {
    describe = await exportDescribe('world', GAMING, { packageDir: ROOT, scratchDir })
  } finally {
    rmSync(scratchDir, { recursive: true, force: true })
  }
} catch {
  // 回退路径：不依赖宿主内部 dry-mount，仅按 definition.describe 与 envPrompt 模板导出。
  const envPath = join(ROOT, 'src', 'ENV_PROMPT.md')
  describe = {
    tools: describeTools(GAMING_TOOL_ORDER.map((key) => GAMING_TOOL_SPECS[key]), GAMING_TOOL_SUMMARIES),
    events: [...GAMING.describe.events],
    ...(existsSync(envPath)
      ? { prompts: [{ key: 'worlds.gaming.envPrompt', title: '陪玩 · 环境提示词', role: 'envPrompt', content: readFileSync(envPath, 'utf8') }] }
      : {}),
  }
}

if (!describe) {
  console.error('未能生成 describe.json。')
  process.exit(1)
}

if (check) {
  let current = null
  try {
    current = JSON.parse(readFileSync(OUT, 'utf8'))
  } catch (err) {
    console.error(`读不到 ${OUT}：${err.message}`)
    process.exit(1)
  }
  if (!isDeepStrictEqual(current, describe)) {
    console.error('describe.json 与源码不一致；请运行 npm run build:describe 后提交。')
    process.exit(1)
  }
  console.log(`describe.json 一致：${describe.tools.length} 个工具，${describe.events.length} 个事件。`)
} else {
  writeFileSync(OUT, `${JSON.stringify(describe, null, 2)}\n`, 'utf8')
  console.log(`已生成 describe.json：${describe.tools.length} 个工具，${describe.events.length} 个事件。`)
}
