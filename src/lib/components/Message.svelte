<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // A whole-page message with one action: sign in, an error, a missing page.
  import type { Snippet } from 'svelte';
  let { title, text = '', action }: { title: string; text?: string; action?: Snippet } = $props();
</script>

<section>
  <h1>{title}</h1>
  {#if text}<p>{text}</p>{/if}
  {@render action?.()}
</section>

<style>
  section {
    max-width: 420px;
    margin: 12vh auto 0;
    text-align: center;
  }
  p {
    margin: 8px 0 0;
    color: var(--color-text-muted);
    text-wrap: balance;
  }
  section :global(.button) {
    margin-block-start: 24px;
  }
</style>
