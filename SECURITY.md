# Security

Please report a vulnerability privately, not in a public issue:
<https://github.com/undefined83-org/punctual/security/advisories/new>

Say which version you run, how to reproduce the problem and what an attacker gains. We aim to answer
within 72 hours and publish the details once a fix is released.

Fixes go into the latest release.

**In scope:** sign-in and sessions, check-in addresses and their keys, stored job output (scripts in it,
secrets left in it), alert webhooks, and the defaults of the kit in `self-host/`.

**Out of scope:** a machine that is already compromised, and services you connect yourself, such as
your chat or your sign-in provider.
