#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(scriptDir, '..')
const vueDir = join(repoRoot, 'mail-vue')
const workerDir = resolve(process.env.CLOUD_MAIL_WORKER_TEST_DIR || join(repoRoot, 'mail-worker'))
const executableSuffix = process.platform === 'win32' ? '.cmd' : ''
const deploy = process.argv.includes('--deploy')
const workers = deploy ? Number(process.env.CLOUD_MAIL_TEST_WORKERS || 3) : 1
if (![1, 2, 3].includes(workers)) {
  throw new Error('CLOUD_MAIL_TEST_WORKERS must be 1, 2 or 3')
}

function localExecutable(projectDir, name) {
  return join(projectDir, 'node_modules', '.bin', `${name}${executableSuffix}`)
}

const frontendTests = readdirSync(join(vueDir, 'test'))
  .filter(name => name.endsWith('.test.mjs'))
  .sort()
  .map(name => join('test', name))

const steps = [
  {
    id: 'release-config-tests',
    cwd: repoRoot,
    command: process.execPath,
    args: ['--test', join('scripts', 'verify-release.test.mjs'), join('scripts', 'publish-v130.test.mjs')]
  },
  {
    id: 'worker-tests',
    cwd: workerDir,
    command: localExecutable(workerDir, 'vitest'),
    args: ['run', `--maxWorkers=${workers}`]
  },
  {
    id: 'frontend-tests',
    cwd: vueDir,
    command: process.execPath,
    args: ['--test', ...(deploy ? ['--test-concurrency=2'] : []), ...frontendTests]
  },
  {
    id: 'frontend-release-build',
    cwd: vueDir,
    command: localExecutable(vueDir, 'vite'),
    args: ['build', '--mode', 'release']
  }
]

const [configTests, workerTests, vueTests, build] = steps
// The Worker reads dist via its assets binding. Only start Vite after both suites finish.
const stages = workers > 1
  ? [[configTests], [workerTests, vueTests], [build]]
  : steps.map(step => [step])

if (process.argv.includes('--dry-run')) {
  process.stdout.write(`${JSON.stringify(stages.flatMap((stage, index) => stage.map(step => ({
    stage: index,
    id: step.id,
    cwd: relative(repoRoot, step.cwd),
    command: relative(repoRoot, step.command),
    args: step.args
  }))), null, 2)}\n`)
  process.exit(0)
}

async function run(step) {
  if (!existsSync(step.command)) {
    throw new Error(`Missing executable for ${step.id}: ${step.command}`)
  }

  const start = performance.now()
  console.log(`[verify] ${step.id}`)
  const command = process.platform === 'win32' && step.command.endsWith('.cmd')
    ? 'cmd.exe'
    : step.command
  const args = command === 'cmd.exe'
    ? ['/d', '/s', '/c', step.command, ...step.args]
    : step.args
  const child = spawn(command, args, {
    cwd: step.cwd,
    stdio: 'inherit',
    windowsHide: true
  })

  const [status, signal] = await once(child, 'close')
  const elapsed = ((performance.now() - start) / 1000).toFixed(1)
  if (status !== 0) {
    throw new Error(`${step.id} failed after ${elapsed}s (${signal || status})`)
  }
  console.log(`[verify] ${step.id} passed in ${elapsed}s`)
}

for (const stage of stages) {
  const results = await Promise.allSettled(stage.map(run))
  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length) {
    for (const failure of failures) console.error('[verify]', failure.reason.message)
    process.exit(1)
  }
}
