<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  let { text }: { text: string } = $props();
  let state = $state<'idle' | 'copied' | 'failed'>('idle');
  const word = $derived({ idle: m.copy, copied: m.copied, failed: m.copy_failed }[state]());

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      state = 'copied';
    } catch {
      state = 'failed'; // no permission, or not a secure page
    }
  }
</script>

<button class="button" type="button" onclick={copy} aria-live="polite">{word}</button>
