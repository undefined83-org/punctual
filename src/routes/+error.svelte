<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { page } from '$app/state';
  import Message from '#lib/components/Message.svelte';
  import { m } from '#lib/paraglide/messages.js';

  const title = $derived(page.status === 404 ? m.not_found() : m.page_failed());
</script>

<svelte:head><title>{title} · {m.product_name()}</title></svelte:head>

<Message {title}>
  {#snippet action()}<a class="button" href="/">{m.to_all_jobs()}</a>{/snippet}
</Message>
