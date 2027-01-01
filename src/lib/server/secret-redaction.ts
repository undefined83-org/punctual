// SPDX-License-Identifier: AGPL-3.0-or-later

// Finds secrets in text in linear time.

export const REDACTED = '[redacted]';

export interface RedactionResult {
  text: string;
  redactionsCount: number;
}

// ---- 1. Linear-time PEM private key redaction --------------------------------

const PEM_BEGIN_RE = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/g;
const PEM_END_RE = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/g;

/** A key whose BEGIN or END line is missing (a log cut short) goes too, to that end of the text. */
function redactPemPrivateKeys(text: string): RedactionResult {
  if (!text.includes('PRIVATE KEY-----')) return { text, redactionsCount: 0 };
  let out = '';
  let from = 0;
  let redactionsCount = 0;
  while (from < text.length) {
    PEM_BEGIN_RE.lastIndex = from;
    PEM_END_RE.lastIndex = from;
    const begin = PEM_BEGIN_RE.exec(text);
    const end = PEM_END_RE.exec(text);
    if (!begin && !end) break;
    const start = begin && (!end || begin.index < end.index) ? begin.index : from;
    out += text.slice(from, start) + REDACTED;
    from = end ? end.index + end[0].length : text.length;
    redactionsCount++;
  }
  return { text: out + text.slice(from), redactionsCount };
}

// ---- 2. Prefixed high-confidence tokens (linear + literal fast-checks) -------

const TOKEN_PATTERNS: ReadonlyArray<readonly [string | null, RegExp]> = [
  ['eyJ', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g], // JWT
  ['hv', /\b(?:hvs|hvb|hvr)\.[A-Za-z0-9_-]{10,}\b/g], // OpenBao / Vault
  ['gl', /\bgl(?:pat|dt|ptt|rt|sa|oas|ft|cbt|imt)-[A-Za-z0-9_.-]{10,}\b/g], // GitLab
  ['sk-', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}\b/g], // Anthropic, OpenAI
  ['gh', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g], // GitHub classic
  ['github_pat_', /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g], // GitHub fine-grained
  ['xox', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g], // Slack
  ['AKIA', /\bAKIA[0-9A-Z]{16}\b/g], // AWS access key
  ['ASIA', /\bASIA[0-9A-Z]{16}\b/g], // AWS STS key
  ['AIza', /\bAIza[0-9A-Za-z_-]{30,}\b/g] // Google API key
];

const BEARER_RE = /\b(Bearer|Basic)(\s+)(?!\[redacted\])([A-Za-z0-9._~+/=:-]{8,})/gi;

// ---- 3. Linear-time URL embedded credentials (scheme://user:pass@host) -------

const isSchemeChar = (c: number) =>
  (c >= 48 && c <= 57) ||
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 43 ||
  c === 45 ||
  c === 46;
const isAlpha = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isSpace = (s: string, i: number) => {
  const c = s.charCodeAt(i);
  return c === 32 || (c >= 9 && c <= 13) || (c >= 160 && /\s/.test(s[i]));
};
const isInlineSpace = (s: string, i: number) => {
  const c = s.charCodeAt(i);
  return c === 32 || c === 9;
};
const isUrlStop = (s: string, i: number) => '/@"<>\\`'.includes(s[i]) || isSpace(s, i);
const isDigits = (s: string) => /^\d+$/.test(s);

function redactUrlCredentials(text: string): RedactionResult {
  let idx = text.indexOf('://');
  if (idx === -1) return { text, redactionsCount: 0 };
  const len = text.length;
  let out = '';
  let lastCopied = 0;
  let redactionsCount = 0;

  while (idx !== -1) {
    let schemeStart = idx;
    while (schemeStart > lastCopied && isSchemeChar(text.charCodeAt(schemeStart - 1)))
      schemeStart--;
    while (schemeStart < idx && !isAlpha(text.charCodeAt(schemeStart))) schemeStart++;
    if (schemeStart < idx) {
      let p = idx + 3;
      const userStart = p;
      while (p < len && text.charCodeAt(p) !== 58 && !isUrlStop(text, p)) p++;
      if (p >= userStart && p < len && text.charCodeAt(p) === 58) {
        const passStart = p + 1;
        let q = passStart;
        while (q < len && !isUrlStop(text, q)) {
          // `host:8080?email=a@b` is a port; any other `?` or `#` may be part of an unescaped password.
          if ((text[q] === '?' || text[q] === '#') && isDigits(text.slice(passStart, q))) break;
          q++;
        }
        if (q > passStart && q < len && text.charCodeAt(q) === 64) {
          const pass = text.slice(passStart, q);
          if (pass !== REDACTED && !isPlaceholderValue(pass)) {
            out += text.slice(lastCopied, passStart) + REDACTED;
            lastCopied = q;
            redactionsCount++;
          }
          idx = text.indexOf('://', q + 1);
          continue;
        }
      }
    }
    idx = text.indexOf('://', idx + 3);
  }

  return { text: lastCopied === 0 ? text : out + text.slice(lastCopied), redactionsCount };
}

// ---- 4. Linear-time high-confidence secret key=value / JSON / header pairs ---

const SECRET_PAIR_KEY =
  /authorization|cookie|token|secret|passw(?:or)?d|session|api[-_]?key|credential|private[-_]?key/i;

// Metadata/reference field names that describe or point to secrets rather than holding secret values.
const NON_SECRET_PAIR_KEY_CAMEL = new RegExp(
  [
    '(?:^|[-_.])secretKey$',
    '|(?:Reference|Status|Association|Store|Name|Ref|Namespace|Hash|Fingerprint|Count|Scope|Scopes',
    '|Enabled|Disabled|Acceptance|Provenance|Policy|Summary|Note|Notes|Description|Reason|Audit',
    '|Report|Mode|Strategy|Owner|Author|Date|Timestamp|At|Version)$'
  ].join('')
);
const NON_SECRET_PAIR_KEY_CI = new RegExp(
  [
    '(?:^|[-_.])secret[-_]?(?:name|ref|store|store[-_]?ref|namespace|path|type|kind|id)$',
    '|[-_](?:reference|ref|status|association|store|namespace|hash|fingerprint|count|ttl|expiry',
    '|scope|scopes|enabled|disabled|type|kind|acceptance|provenance|policy|summary|note|notes',
    '|description|reason|audit|report|mode|strategy|owner|author|date|timestamp|at|version)$'
  ].join(''),
  'i'
);
const PLURAL_DESCRIPTIVE_KEY_RE = /(?:^|[-_.])(?:secrets|credentials|tokens)$/i;

const NON_SECRET_VALUES = new Set([
  'null',
  'undefined',
  'true',
  'false',
  'none',
  'nil',
  'nan',
  'string',
  'number',
  'boolean',
  'object',
  'any',
  'unknown',
  'void',
  'never',
  'int',
  'integer',
  'bool',
  'redacted',
  '[redacted]',
  '<redacted>',
  'changeme',
  'placeholder',
  'example',
  'todo',
  'tbd',
  'empty'
]);

// Plain single English/metadata words (<= 12 ASCII letters, no digits/symbols), SCREAMING_SNAKE env/key
// names (e.g. HCLOUD_TOKEN, S3_REGION), resource references (e.g. gitlab:pat/349), and K8s store/secret
// resource names (e.g. shop-prices-gitlab-store) are metadata identifiers rather than raw secrets.
const PLAIN_WORD_RE = /^[A-Za-z]{4,12}$/;
const ENV_KEY_NAME_RE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const RESOURCE_REF_RE = /^[a-z][a-z0-9-]{1,31}:[a-z][a-z0-9._-]{0,31}\/[A-Za-z0-9._-]{1,64}$/;
const K8S_STORE_NAME_RE = /^[a-z][a-z0-9-]*-(?:store|secret|secrets)$/;
const REDACTED_AUTH_SCHEME_RE = /^(?:bearer|basic)\s+\[redacted\]$/i;

const PROCESS_ENV_PREFIX = ['process', 'env', ''].join('.');

function isPlaceholderValue(val: string): boolean {
  const lower = val.toLowerCase();
  if (NON_SECRET_VALUES.has(lower)) return true;
  if (val.startsWith('$') || val.startsWith(PROCESS_ENV_PREFIX) || val.startsWith('env.'))
    return true;
  if ((val.startsWith('<') && val.endsWith('>')) || (val.startsWith('{{') && val.endsWith('}}')))
    return true;
  if (/^[*xX.]{3,}$/.test(val)) return true;
  return false;
}

function isNonSecretPairValue(val: string): boolean {
  return (
    isPlaceholderValue(val) ||
    PLAIN_WORD_RE.test(val) ||
    ENV_KEY_NAME_RE.test(val) ||
    RESOURCE_REF_RE.test(val) ||
    K8S_STORE_NAME_RE.test(val)
  );
}

function isNonSecretPairKey(key: string): boolean {
  return NON_SECRET_PAIR_KEY_CAMEL.test(key) || NON_SECRET_PAIR_KEY_CI.test(key);
}

const isNameChar = (c: number) =>
  (c >= 48 && c <= 57) ||
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 95 ||
  c === 46 ||
  c === 45;
const isValueStop = (s: string, i: number) => {
  const c = s.charCodeAt(i);
  return (
    c === 34 ||
    c === 39 ||
    c === 38 ||
    c === 59 ||
    c === 44 ||
    c === 125 ||
    c === 41 ||
    c === 93 ||
    isSpace(s, i)
  );
};

function findQuotedEnd(text: string, start: number, quoteChar: number): number {
  for (let p = start; p < text.length; p++) {
    const ch = text.charCodeAt(p);
    if (ch === 10 || ch === 13) return -1;
    if (ch === 92 && p + 1 < text.length) {
      p++;
      continue;
    }
    if (ch === quoteChar) return p;
  }
  return -1;
}

/** `password:` may have its value alone on the next line; `NEXT_KEY=...` there is a pair of its own. */
function nextLineValue(text: string, at: number): number {
  if (at >= text.length || !isSpace(text, at)) return at;
  let start = at;
  while (start < text.length && isSpace(text, start)) start++;
  let end = start;
  while (end < text.length && !isSpace(text, end)) end++;
  let rest = end;
  while (rest < text.length && isInlineSpace(text, rest)) rest++;
  const alone = rest >= text.length || text[rest] === '\n' || text[rest] === '\r';
  const isPair = /^["']?[\w.-]+["']?[:=](?!=*$)/.test(text.slice(start, end));
  return alone && !isPair ? start : at;
}

function redactSecretPairs(text: string): RedactionResult {
  const len = text.length;
  let out = '';
  let lastCopied = 0;
  let scanFrom = 0;
  let redactionsCount = 0;
  const sepRe = /[:=]/g;

  while (scanFrom < len) {
    sepRe.lastIndex = scanFrom;
    const match = sepRe.exec(text);
    if (!match) break;
    const sep = match.index;
    scanFrom = sep + 1;

    // Neither ':' nor '=' is in \s, quotes, or [\w.-], so backward walks never overlap: strictly O(N).
    let keyEnd = sep;
    while (keyEnd > lastCopied && isInlineSpace(text, keyEnd - 1)) keyEnd--;
    if (
      keyEnd > lastCopied &&
      (text.charCodeAt(keyEnd - 1) === 34 || text.charCodeAt(keyEnd - 1) === 39)
    )
      keyEnd--;
    // Skip TypeScript optional property marker `password?: string`.
    if (keyEnd > lastCopied && text.charCodeAt(keyEnd - 1) === 63) keyEnd--;
    let keyStart = keyEnd;
    while (keyStart > lastCopied && isNameChar(text.charCodeAt(keyStart - 1))) keyStart--;
    if (keyEnd - keyStart < 5) continue;
    const key = text.slice(keyStart, keyEnd);
    if (!SECRET_PAIR_KEY.test(key)) continue;

    let valStart = sep + 1;
    while (valStart < len && isInlineSpace(text, valStart)) valStart++;
    valStart = nextLineValue(text, valStart);
    const quoteChar =
      valStart < len && (text.charCodeAt(valStart) === 34 || text.charCodeAt(valStart) === 39)
        ? text.charCodeAt(valStart)
        : 0;
    const quoted = quoteChar !== 0;

    if (isNonSecretPairKey(key)) {
      if (quoted) {
        const end = findQuotedEnd(text, valStart + 1, quoteChar);
        if (end > valStart) scanFrom = end + 1;
      }
      continue;
    }

    if (quoted) valStart++;
    if (valStart >= len) continue;

    let valEnd: number;
    let nextScan: number;
    if (quoted) {
      const end = findQuotedEnd(text, valStart, quoteChar);
      if (end <= valStart) continue;
      valEnd = end;
      nextScan = end + 1;
    } else {
      if (isValueStop(text, valStart)) continue;
      valEnd = valStart + 1;
      while (valEnd < len && !isValueStop(text, valEnd)) valEnd++;
      nextScan = valEnd;
    }

    if (text.startsWith(REDACTED, valStart) && (!quoted || valEnd - valStart === REDACTED.length)) {
      scanFrom = quoted ? nextScan : valStart + REDACTED.length;
      continue;
    }

    const val = text.slice(valStart, valEnd);
    const valLower = val.toLowerCase();
    // Unquoted Authorization headers carry "<scheme> <credential>" (Bearer, Basic, Token, ApiKey).
    if (
      !quoted &&
      /authorization$/i.test(key) &&
      (valLower === 'bearer' ||
        valLower === 'basic' ||
        valLower === 'token' ||
        valLower === 'apikey')
    ) {
      let credStart = valEnd;
      while (credStart < len && isInlineSpace(text, credStart)) credStart++;
      if (credStart > valEnd && credStart < len) {
        if (text.startsWith(REDACTED, credStart)) {
          scanFrom = credStart + REDACTED.length;
          continue;
        }
        if (!isValueStop(text, credStart)) {
          let credEnd = credStart + 1;
          while (credEnd < len && !isValueStop(text, credEnd)) credEnd++;
          const cred = text.slice(credStart, credEnd);
          if (cred.length >= 4 && !isNonSecretPairValue(cred)) {
            out += text.slice(lastCopied, credStart) + REDACTED;
            lastCopied = credEnd;
            scanFrom = credEnd;
            redactionsCount++;
            continue;
          }
          scanFrom = credEnd;
          continue;
        }
      }
      scanFrom = nextScan;
      continue;
    }

    const skipPluralProse = quoted && val.includes(' ') && PLURAL_DESCRIPTIVE_KEY_RE.test(key);
    if (val.length < 4 || isNonSecretPairValue(val) || skipPluralProse) {
      scanFrom = nextScan;
      continue;
    }

    // Avoid double-redacting "Authorization: Bearer [redacted]" already handled by BEARER_RE.
    if (quoted && REDACTED_AUTH_SCHEME_RE.test(val)) {
      scanFrom = nextScan;
      continue;
    }

    // Avoid false positives on unquoted code expressions like `const token = req.headers.get(...)`
    // or `password = config.password` when not wrapped in quotes and containing a function call.
    if (
      !quoted &&
      (val.includes('(') ||
        /^(?:req|res|ctx|this|self|config|opts|options|params|args|input|body|state|store)\./i.test(
          val
        ))
    ) {
      continue;
    }

    out += text.slice(lastCopied, valStart) + REDACTED;
    lastCopied = valEnd;
    scanFrom = nextScan;
    redactionsCount++;
  }

  return { text: lastCopied === 0 ? text : out + text.slice(lastCopied), redactionsCount };
}

/**
 * Redacts high-confidence secrets from UTF-8 text in strictly linear O(N) time.
 * Never throws; returns the redacted text and the number of secret values replaced.
 */
export function redactSecrets(input: string): RedactionResult {
  if (!input) return { text: input, redactionsCount: 0 };
  let total = 0;

  const pem = redactPemPrivateKeys(input);
  let out = pem.text;
  total += pem.redactionsCount;

  for (const [needle, pattern] of TOKEN_PATTERNS) {
    if (needle && !out.includes(needle)) continue;
    out = out.replace(pattern, () => {
      total++;
      return REDACTED;
    });
  }

  out = out.replace(BEARER_RE, (_m, scheme: string, ws: string) => {
    total++;
    return `${scheme}${ws}${REDACTED}`;
  });

  const urls = redactUrlCredentials(out);
  out = urls.text;
  total += urls.redactionsCount;

  const pairs = redactSecretPairs(out);
  out = pairs.text;
  total += pairs.redactionsCount;

  return { text: out, redactionsCount: total };
}
