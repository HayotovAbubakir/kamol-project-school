import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Windows + Vitest 4: lowercase drive letter (`c:\`) loads a second runtime
// so describe() throws "Cannot read properties of undefined (reading 'config')".
const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const cwd = process.platform === 'win32' ? realpathSync.native(projectRoot) : projectRoot
const vitest = join(cwd, 'node_modules/vitest/vitest.mjs')
const result = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
  env: process.env,
})
process.exit(result.status ?? 1)
