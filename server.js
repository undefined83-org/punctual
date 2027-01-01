// SPDX-License-Identifier: AGPL-3.0-or-later

// Production entry: serves the adapter-node build on PUNCTUAL_LISTEN_ADDR
// (":8080" or "host:port"), logs JSON lines, and shuts down gracefully on
// SIGINT/SIGTERM. Importing build/handler.js runs the SvelteKit `init` hook
// (config, Postgres, background jobs) before we listen, so a
// bad config exits non-zero without ever accepting a request.

import http from 'node:http';
import { readListenAddr, setOrigin } from './src/lib/server/config.ts';
import { log } from './src/lib/server/log.ts';

function parseListenAddr(addr) {
  const i = addr.lastIndexOf(':');
  if (i < 0) throw new Error('PUNCTUAL_LISTEN_ADDR must be host:port or :port');
  const host = addr.slice(0, i).replace(/^\[(.*)\]$/, '$1');
  const rawPort = addr.slice(i + 1);
  const port = /^\d+$/.test(rawPort) ? Number(rawPort) : NaN;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PUNCTUAL_LISTEN_ADDR has a bad port');
  }
  return { host: host || undefined, port };
}

function fail(err, reason) {
  log.fatal({ err, reason }, 'server_start_failed');
  process.exit(1);
}

const listenAddr = readListenAddr();
let host, port;
try {
  ({ host, port } = parseListenAddr(listenAddr));
} catch {
  // The message would carry nothing the reason does not; the value is never logged.
  fail(undefined, 'bad_listen_addr');
}

// adapter-node builds request addresses from ORIGIN; it is the public address.
setOrigin();

let handler;
try {
  ({ handler } = await import('./build/handler.js'));
} catch (err) {
  fail(err, 'init');
}

const server = http.createServer(handler);
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
// Above the gateway's 60 s idle pool: a shorter timeout closes sockets Envoy is reusing (503s).
server.keepAliveTimeout = 120_000;
// EADDRINUSE, EACCES: a bind failure is fatal, with its code and no stack.
server.on('error', (err) => fail(err, 'listen'));

server.listen(port, host, () => {
  log.info({ host: host ?? '', port }, 'listening');
});

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  log.info('shutting_down');
  const force = setTimeout(() => process.exit(1), 25_000);
  force.unref();
  // In-flight requests finish first while pg-boss and Postgres remain open, then
  // running jobs drain and the Postgres pool closes cleanly.
  const requests = new Promise((resolve) => server.close(resolve));
  server.closeIdleConnections();
  const stopJobs = globalThis[Symbol.for('punctual.shutdown')];
  try {
    await requests;
    if (typeof stopJobs === 'function') await stopJobs();
  } catch (err) {
    log.error({ err }, 'shutdown_failed');
    process.exit(1);
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
