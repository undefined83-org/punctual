// SPDX-License-Identifier: AGPL-3.0-or-later

// Starts the production server (server.js over the adapter-node build) on a
// free port against the test database, so the gating test exercises the
// real hooks, routes and sign-in. Run `vite build` first
// (`pnpm test:integration` does).

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIGRATIONS_DIR } from './postgres.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export interface TestServer {
  url: string;
  /** What it has written so far. */
  output(): string;
  stop(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => (addr && typeof addr === 'object' ? resolve(addr.port) : reject()));
    });
  });
}

export async function startServer(
  databaseUrl: string,
  env: Record<string, string> = {}
): Promise<TestServer> {
  if (!existsSync(join(ROOT, 'build/handler.js'))) {
    throw new Error('build/ is missing: run `pnpm build` (or `pnpm test:integration`) first');
  }
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  let output = '';
  const child: ChildProcess = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      PUNCTUAL_DATABASE_URL: databaseUrl,
      PUNCTUAL_LISTEN_ADDR: `127.0.0.1:${port}`,
      PUNCTUAL_MIGRATIONS_PATH: MIGRATIONS_DIR,
      PUNCTUAL_LOG_LEVEL: 'warn',
      PUNCTUAL_WORKER: 'false',
      REVISION: 'test-revision',
      ...env
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout?.on('data', (d) => (output += d));
  child.stderr?.on('data', (d) => (output += d));

  const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (child.exitCode !== null) {
      throw new Error(`server exited with ${child.exitCode} before becoming healthy:\n${output}`);
    }
    try {
      const res = await fetch(url + '/healthz');
      if (res.ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      child.kill('SIGKILL');
      throw new Error(`server did not become healthy in 30s:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  return {
    url,
    output: () => output,
    async stop() {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await exited;
      }
    }
  };
}
