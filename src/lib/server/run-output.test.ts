// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { cleanOutput, readOutput } from './run-output.ts';

const post = (body: BodyInit) =>
  new Request('http://jobs.example/in/x', { method: 'POST', body, duplex: 'half' } as RequestInit);

it('has no output without a body or text in it', async () => {
  expect(await readOutput(new Request('http://jobs.example/in/x'))).toBeNull();
  expect(await readOutput(post(''))).toBeNull();
  expect(cleanOutput({ text: '\u001b[0m \r\n', cut: false }, 'key')).toBeNull();
});

it('keeps what arrived when a body stalls or breaks off', async () => {
  const start = (end: (c: ReadableStreamDefaultController<Uint8Array>) => void) =>
    new ReadableStream<Uint8Array>({
      start: (c) => c.enqueue(new TextEncoder().encode('so far')),
      pull: end
    });
  const stalled = readOutput(post(start(() => new Promise(() => undefined))), 50);
  expect(await stalled).toEqual({ text: 'so far', cut: true });
  const broken = readOutput(post(start((c) => c.error(new Error('gone')))));
  expect(await broken).toEqual({ text: 'so far', cut: true });
});

it('redacts before it shortens, so a secret at the cut is not kept in part', () => {
  const secret = ['glpat', 'a'.repeat(40)].join('-');
  const out = cleanOutput({ text: `${secret} ${'x'.repeat(99_980)}`, cut: false }, 'key');
  expect(out?.text).not.toContain('aaaa');
  expect(out?.cut).toBe(false);
});
