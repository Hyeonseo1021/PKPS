import { spawn } from 'node:child_process';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import electron from 'electron';

const script = fileURLToPath(new URL('./benchmark-performance.mjs', import.meta.url));
const cwd = path.dirname(path.dirname(script));
const child = spawn(electron, [script], { cwd, env: process.env, stdio: 'inherit', windowsHide: true });

const [runResult] = await Promise.allSettled([new Promise((resolve, reject) => {
  child.once('error', reject);
  child.once('close', code => resolve(code ?? 1));
})]);

async function cleanupBenchmarkCache(pid) {
  if (!pid) return;
  const root = realpathSync(tmpdir());
  const target = path.join(root, `pkps-perf-${pid}`);
  if (path.dirname(target).toLowerCase() !== root.toLowerCase() || path.basename(target) !== `pkps-perf-${pid}`) {
    throw new Error(`Unexpected benchmark cache path: ${target}`);
  }
  for (let attempt = 0; attempt < 10 && existsSync(target); attempt++) {
    try {
      const resolved = realpathSync(target);
      if (path.dirname(resolved).toLowerCase() !== root.toLowerCase()) throw new Error(`Unexpected resolved path: ${resolved}`);
      rmSync(resolved, { recursive: true, force: true });
    } catch (error) {
      if (attempt === 9 || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(error.code)) throw error;
      await delay(500);
    }
  }
  console.log('Benchmark cache deleted');
}

const [cleanupResult] = await Promise.allSettled([cleanupBenchmarkCache(child.pid)]);
if (runResult.status === 'rejected' && cleanupResult.status === 'rejected') {
  throw new AggregateError([runResult.reason, cleanupResult.reason], 'Benchmark and cache cleanup failed');
}
if (runResult.status === 'rejected') throw runResult.reason;
if (cleanupResult.status === 'rejected') throw cleanupResult.reason;
process.exitCode = runResult.value;
