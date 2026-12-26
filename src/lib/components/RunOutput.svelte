<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // What the job printed in one run, opened at its end: that is where an error says what went wrong.
  import { createQuery } from '@tanstack/svelte-query';
  import { outputQuery } from '#lib/jobs/queries.ts';
  import { m } from '#lib/paraglide/messages.js';
  import CopyButton from './CopyButton.svelte';

  let { job, run }: { job: string; run: string } = $props();
  const output = createQuery(() => outputQuery(job, run));
  const toEnd = (node: HTMLElement) => {
    node.scrollTop = node.scrollHeight;
  };
</script>

<section aria-busy={output.isPending}>
  {#if output.data}
    <div class="head">
      <h3>{m.output()}</h3>
      <CopyButton text={output.data.output} />
    </div>
    {#if output.data.cut}<p class="muted">{m.output_cut()}</p>{/if}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre tabindex="0" aria-label={m.output()} {@attach toEnd}>{output.data.output}</pre>
  {:else if output.isError}
    <p class="muted" role="status">{m.output_failed()}</p>
  {/if}
</section>

<style>
  section {
    display: grid;
    gap: 8px;
    min-width: 0;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h3,
  p {
    margin: 0;
    font-size: 14px;
  }
  h3 {
    font-weight: 600;
  }
  pre {
    max-height: 320px;
    margin: 0;
    padding: 12px;
    overflow: auto;
    border-radius: var(--radius-md);
    background: var(--color-code-bg);
    color: var(--color-code-text);
    font: 13px/1.5 var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
