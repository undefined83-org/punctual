<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // The line that makes a job check in, and the address that says whether it is fine.
  import { m } from '#lib/paraglide/messages.js';
  import CopyButton from './CopyButton.svelte';
  let { url, health }: { url: string; health: string } = $props();
  const line = $derived(`curl -fsS -m 10 --retry 5 ${url}`);
</script>

<section>
  <h2>{m.connect()}</h2>
  <p class="muted">{m.connect_text()}</p>
  <code>{line}</code>
  <CopyButton text={line} />
</section>
<section>
  <h2>{m.health()}</h2>
  <p class="muted">{m.health_text()}</p>
  <code>{health}</code>
  <CopyButton text={health} />
</section>

<style>
  p {
    margin-block: 2px 8px;
  }
  code {
    display: block;
    margin-block-end: 8px;
    padding: 12px;
    border-radius: var(--radius-md);
    background: var(--color-code-bg);
    color: var(--color-code-text);
    font: 13px/1.5 var(--font-mono);
    overflow-wrap: anywhere;
  }
</style>
