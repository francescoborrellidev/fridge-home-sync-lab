// Real Worker (workerd) on a throwaway local D1 with the migrations applied.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8792;
const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' };

export default async function setup(): Promise<() => Promise<void>> {
  const state = mkdtempSync(join(tmpdir(), 'sync-lab-'));
  execFileSync(
    'npx',
    ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state],
    { env, stdio: 'pipe' },
  );

  // Detached so that teardown can stop the whole process group, and nothing else.
  const server = spawn(
    'npx',
    [
      'wrangler',
      'dev',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--inspector-port',
      '0',
      '--persist-to',
      state,
    ],
    { env, detached: true, stdio: 'pipe' },
  );
  let output = '';
  server.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  server.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));

  const stop = async (): Promise<void> => {
    if (server.exitCode === null && server.pid) {
      const closed = new Promise((resolve) => server.once('close', resolve));
      process.kill(-server.pid, 'SIGTERM');
      await closed;
    }
    rmSync(state, { recursive: true, force: true });
  };

  // Wait for *our* process to announce itself: another server on the port must not be tested.
  const deadline = Date.now() + 60_000;
  while (!output.includes('Ready on')) {
    if (server.exitCode !== null || Date.now() > deadline) {
      await stop();
      throw new Error(`wrangler dev did not start:\n${output}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return stop;
}
