<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { page } from '$app/state';
  import Message from '#lib/components/Message.svelte';
  import { m } from '#lib/paraglide/messages.js';

  // The callback comes back to /?signin=refused or /?signin=failed.
  const result = $derived(page.url.searchParams.get('signin'));
  const text = $derived(
    result === 'refused'
      ? m.sign_in_refused()
      : result === 'failed'
        ? m.sign_in_failed()
        : m.sign_in_lead()
  );
  const returnTo = $derived.by(() => {
    const query = new URLSearchParams(page.url.search);
    query.delete('signin');
    return query.size > 0 ? `${page.url.pathname}?${query}` : page.url.pathname;
  });
</script>

<svelte:head><title>{m.sign_in()} · {m.product_name()}</title></svelte:head>

<Message title={m.product_name()} {text}>
  {#snippet action()}
    <a
      class="button primary"
      href="/auth/login?{new URLSearchParams({ returnTo })}"
      data-sveltekit-reload
      data-sveltekit-preload-data="false">{m.sign_in()}</a
    >
  {/snippet}
</Message>
