// SPDX-License-Identifier: AGPL-3.0-or-later

// Waits until a port answers: `node scripts/wait-for-port.mjs <host> <port>`.
// On a busy runner the CI database can start minutes after the job does.

import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const [host, port] = process.argv.slice(2);
const answers = () =>
  new Promise((resolve) => {
    const socket = connect({ host, port: Number(port), timeout: 2_000 });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.once('timeout', () => done(false));
  });

const deadline = Date.now() + 300_000;
while (!(await answers())) {
  if (Date.now() > deadline) {
    console.error(`${host}:${port} did not answer within 5 minutes`);
    process.exit(1);
  }
  await sleep(1_000);
}
