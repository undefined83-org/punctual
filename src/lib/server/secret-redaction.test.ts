// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { REDACTED, redactSecrets } from './secret-redaction.ts';

describe('secret-redaction unit tests', () => {
  it('redacts tokens, PEM keys, URL credentials, Bearer/Basic headers, and secret assignments', () => {
    const pem = [
      '-----BEGIN ',
      'RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA1234\n-----END ',
      'RSA PRIVATE KEY-----'
    ].join('');
    const cases: Array<[string, string, number]> = [
      [['glpat', 'abcdefghijklmnop'].join('-'), REDACTED, 1],
      [['glrt', '0123456789abcdef'].join('-'), REDACTED, 1],
      [['hvs', 'CAESIJ1234567890abcdef'].join('.'), REDACTED, 1],
      [['sk-ant-api03', 'abcdefghijklmnop'].join('-'), REDACTED, 1],
      [['sk-proj', 'abcdefghijklmnop1234'].join('-'), REDACTED, 1],
      [['ghp', '1234567890abcdefghij123456'].join('_'), REDACTED, 1],
      [['github_pat', '1234567890abcdefghij123456'].join('_'), REDACTED, 1],
      [['xoxb', '1234567890', 'abcdef'].join('-'), REDACTED, 1],
      [['AKIA', 'IOSFODNN7EXAMPLE'].join(''), REDACTED, 1],
      [['ASIA', 'IOSFODNN7EXAMPLE'].join(''), REDACTED, 1],
      [['AIza', 'SyA1234567890abcdefghijklmnopqrs'].join(''), REDACTED, 1],
      [
        ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3OCJ9', 'abcdefgh12345678'].join('.'),
        REDACTED,
        1
      ],
      ['Authorization: Bearer supersecrettoken123', `Authorization: Bearer ${REDACTED}`, 1],
      ['Authorization: Basic dXNlcjpwYXNzMTIzNA==', `Authorization: Basic ${REDACTED}`, 1],
      [`before ${pem} after`, `before ${REDACTED} after`, 1],
      [
        ['postgres+ssl://admin', 's3cr3tpass@db.internal:5432/app'].join(':'),
        `postgres+ssl://admin:${REDACTED}@db.internal:5432/app`,
        1
      ],
      ['DB_PASSWORD=my-prod-password', `DB_PASSWORD=${REDACTED}`, 1],
      ['"api_key": "live-secret-key-99"', `"api_key": "${REDACTED}"`, 1],
      ['"password": "my secret, with; spaces"', `"password": "${REDACTED}"`, 1],
      ["DB_PASSWORD='pass with \\'escaped\\' quote and space'", `DB_PASSWORD='${REDACTED}'`, 1],
      ['"Authorization": "Bearer supersecrettoken123"', `"Authorization": "Bearer ${REDACTED}"`, 1],
      ['__Host-app-session=deadbeef1234', `__Host-app-session=${REDACTED}`, 1]
    ];
    for (const [input, expected, count] of cases) {
      const res = redactSecrets(input);
      expect(res.text, input).toBe(expected);
      expect(res.redactionsCount, input).toBe(count);
      // Idempotent on second pass.
      const again = redactSecrets(res.text);
      expect(again.text, `idempotent: ${input}`).toBe(expected);
      expect(again.redactionsCount, `idempotent count: ${input}`).toBe(0);
    }
  });

  it('avoids false positives on code diffs, commit SHAs, hashes, TypeScript types, manifests, and IAM inventory metadata', () => {
    const cleanSamples = [
      'commit 93c601dc002a904d844b4e86b497acb07a30f00f\nAuthor: Dev <dev@example.com>',
      'sha256: 71a85930728f367a2086077b7ae1411319421549d18473a3e8258b6451520433',
      'diff --git a/src/auth/token.ts b/src/auth/token.ts\n+export interface Auth { token: string; password?: string | null; secret: boolean; }',
      'const token = req.headers.get("authorization");\nconst password = config.password;',
      'API_KEY=${API_KEY}\nSECRET_TOKEN=$MY_SECRET\nDB_PASSWORD=process.env.DB_PASSWORD',
      'password: null, token: undefined, secret: false, session: true',
      'token=<your-token-here> password=changeme api_key=*** secret=[redacted]',
      'https://example.com/path/to/file.ts',
      // ExternalSecret & IAM credential inventory metadata.
      'secretKey: HCLOUD_TOKEN\nsecretName: app-secrets\nsecretRef: openbao-store\nsecret_store: shop-prices-gitlab-store',
      '{"secretKey":"S3_REGION","secretName":"app-secrets","token_association":"historical record from 2026"}',
      '{"secret":"shop-prices-gitlab-store","current_credential_reference":"gitlab:pat/349","token_status":"active"}',
      '{"secretKey":"username","token":"historical","api_key":"HCLOUD_TOKEN"}',
      // IAM feed summary/provenance fields.
      '{"secrets":"no token, hash, cookie, or raw secret is present in this inventory payload"}',
      '{"native_secret_controller_acceptance":"accepted by controller"}',
      '{"credential_replacement_provenance":"rotated via MR 12345; token: verified clean after rollout"}',
      '{"retained_previous_credentials":"none retained; old keys are revoked"}',
      '{"secret_name":"app-runtime-k8s-config-bundle"}'
    ];
    for (const sample of cleanSamples) {
      const res = redactSecrets(sample);
      expect(res.redactionsCount, sample).toBe(0);
      expect(res.text, sample).toBe(sample);
    }
    // Prefixed tokens inside excluded metadata keys are still caught by TOKEN_PATTERNS.
    const leakedInRef = `{"secretKey":"${['glpat', 'abcdefghijklmnop'].join('-')}"}`;
    expect(redactSecrets(leakedInRef)).toEqual({
      text: `{"secretKey":"${REDACTED}"}`,
      redactionsCount: 1
    });
    // Bare `secret` with a generic hyphenated value, raw non-space values under plural keys,
    // and nested secret fields inside metadata objects remain redacted.
    expect(redactSecrets('{"secret":"app-runtime-k8s-config-bundle"}')).toEqual({
      text: `{"secret":"${REDACTED}"}`,
      redactionsCount: 1
    });
    expect(redactSecrets('{"secrets":"raw_secret_value_99"}')).toEqual({
      text: `{"secrets":"${REDACTED}"}`,
      redactionsCount: 1
    });
    expect(redactSecrets('{"retained_previous_credentials":"old_raw_secret_99"}')).toEqual({
      text: `{"retained_previous_credentials":"${REDACTED}"}`,
      redactionsCount: 1
    });
    expect(redactSecrets('{"token_audit":{"token":"real_nested_secret_99"}}')).toEqual({
      text: `{"token_audit":{"token":"${REDACTED}"}}`,
      redactionsCount: 1
    });
  });

  it('runs in linear time on multi-MB pathological ReDoS inputs', () => {
    const run2m = 'a'.repeat(2_000_000);
    const base64Json = `{"image":"${'A1b2C3d4'.repeat(250_000)}=="}`;
    const longScheme = `${'a'.repeat(2_000_000)}://`;
    const unclosedPems = ['-----BEGIN ', 'PRIVATE KEY-----\n'].join('').repeat(20_000);
    const tokenRun = 'token'.repeat(400_000);

    const started = performance.now();
    expect(redactSecrets(run2m)).toEqual({ text: run2m, redactionsCount: 0 });
    expect(redactSecrets(base64Json)).toEqual({ text: base64Json, redactionsCount: 0 });
    expect(redactSecrets(longScheme)).toEqual({ text: longScheme, redactionsCount: 0 });
    expect(redactSecrets(unclosedPems)).toEqual({ text: REDACTED, redactionsCount: 1 });
    expect(redactSecrets(tokenRun)).toEqual({ text: tokenRun, redactionsCount: 0 });
    expect(redactSecrets(`${run2m} glpat-abcdefghijklmnop ${run2m}`).redactionsCount).toBe(1);
    const elapsed = performance.now() - started;
    expect(elapsed, `pathological multi-MB redaction took ${Math.round(elapsed)} ms`).toBeLessThan(
      3_000
    );
  });

  it('redacts a private key whose first or last line was cut off', () => {
    const [begin, end] = ['BEGIN', 'END'].map((w) => `-----${w} PRIVATE KEY-----`);
    expect(redactSecrets(`MIIabc\n${end}\ndone`).text).toBe(`${REDACTED}\ndone`);
    expect(redactSecrets(`start\n${begin}\nMIIabc`).text).toBe(`start\n${REDACTED}`);
    expect(redactSecrets(`a ${begin}\nx\n${end} b ${begin}\ny\n${end} c`).text).toBe(
      `a ${REDACTED} b ${REDACTED} c`
    );
  });

  it('redacts password-only URLs without corrupting host:port before @ across delimiters', () => {
    const redis = ['redis://', 's3cr3tp4ss@redis.internal:6379'].join(':');
    const basic = ['https://', 'my-api-token@api.example/v1'].join(':');
    expect(redactSecrets(redis)).toEqual({
      text: `redis://:${REDACTED}@redis.internal:6379`,
      redactionsCount: 1
    });
    expect(redactSecrets(basic)).toEqual({
      text: `https://:${REDACTED}@api.example/v1`,
      redactionsCount: 1
    });
    expect(redactSecrets(`redis://:${REDACTED}@redis.internal:6379`).redactionsCount).toBe(0);

    const jsonLine = '{"url":"https://app.example:8443","owner":"ops@example.com"}';
    const queryUrl = ['http://host:8080?email=ops', 'example.com'].join('@');
    expect(redactSecrets(jsonLine)).toEqual({ text: jsonLine, redactionsCount: 0 });
    expect(redactSecrets(queryUrl)).toEqual({ text: queryUrl, redactionsCount: 0 });
  });

  it('does not cross newlines on empty secret assignments or leak the next line secret', () => {
    const emptyThenQuoted = 'DB_PASSWORD=\nAPI_TOKEN="super_secret_999"';
    expect(redactSecrets(emptyThenQuoted)).toEqual({
      text: `DB_PASSWORD=\nAPI_TOKEN="${REDACTED}"`,
      redactionsCount: 1
    });
    const emptyThenHost = 'DB_PASSWORD=\nHOST=db.example.com';
    expect(redactSecrets(emptyThenHost)).toEqual({ text: emptyThenHost, redactionsCount: 0 });
  });

  it('redacts a value alone on the line after its key', () => {
    for (const [input, expected] of [
      ['password:\n  hunter2222\ndone', `password:\n  ${REDACTED}\ndone`],
      ['"password":\n  "hunter2222"', `"password":\n  "${REDACTED}"`],
      ['client_secret:\nYWJjZGVmZw==', `client_secret:\n${REDACTED}`]
    ])
      expect(redactSecrets(input)).toEqual({ text: expected, redactionsCount: 1 });
    const prose = 'Enter password:\nERROR no such user';
    expect(redactSecrets(prose)).toEqual({ text: prose, redactionsCount: 0 });
  });

  it('redacts unescaped URL passwords that hold ?, # or braces', () => {
    for (const pass of ['pa?ss1234', 'pa#ss1234', '{pass}1234', '12ab?34'])
      expect(redactSecrets(['postgres://app:', '@db/main'].join(pass))).toEqual({
        text: `postgres://app:${REDACTED}@db/main`,
        redactionsCount: 1
      });
  });

  it('redacts unquoted Authorization credentials for Token, ApiKey, and colon-containing Bearer schemes', () => {
    const cases: Array<[string, string]> = [
      ['Authorization: Token 9f8a7b6c5d4e3f2a1b0c', `Authorization: Token ${REDACTED}`],
      ['Authorization: ApiKey live_key_987654', `Authorization: ApiKey ${REDACTED}`],
      ['Authorization: Bearer abcdefghij:secretpart', `Authorization: Bearer ${REDACTED}`],
      ['Authorization: Bearer 123:supersecretpassword', `Authorization: Bearer ${REDACTED}`]
    ];
    for (const [input, expected] of cases) {
      expect(redactSecrets(input), input).toEqual({ text: expected, redactionsCount: 1 });
      expect(redactSecrets(expected), `idempotent: ${input}`).toEqual({
        text: expected,
        redactionsCount: 0
      });
    }
    expect(redactSecrets('Authorization: failed')).toEqual({
      text: 'Authorization: failed',
      redactionsCount: 0
    });
    expect(redactSecrets('Authorization: Bearer $MY_TOKEN')).toEqual({
      text: 'Authorization: Bearer $MY_TOKEN',
      redactionsCount: 0
    });
  });
});
