<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // The page once the jobs are known; before that, the sign-in screen or what went wrong.
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import type { Snippet } from 'svelte';
  import { clock } from '#lib/clock.svelte.ts';
  import { browserZone } from '#lib/dates.ts';
  import { moment } from '#lib/jobs/format.ts';
  import { isSignedOut, jobsQuery, persister } from '#lib/jobs/queries.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Message from './Message.svelte';
  import SignIn from './SignIn.svelte';

  let { children }: { children: Snippet } = $props();
  const client = useQueryClient();
  // The kept copy shows first, and is checked at once however new it is.
  const jobs = createQuery(() => ({
    ...jobsQuery(browserZone()),
    refetchOnMount: 'always' as const
  }));
  const signedOut = $derived(isSignedOut(jobs.error));

  /** Drops what this browser kept, so the next person here sees none of it. */
  async function forget() {
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'jobs' });
    await persister.removeClient();
  }
  $effect(() => {
    if (signedOut) void forget();
  });

  async function signOut(event: SubmitEvent) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    client.clear();
    try {
      await persister.removeClient();
    } finally {
      form.submit();
    }
  }
</script>

<div class="page">
  {#if jobs.data && !signedOut}
    <header>
      <span>{m.product_name()}</span>
      <form method="POST" action="/auth/logout" onsubmit={signOut}>
        <button type="submit">{m.sign_out()}</button>
      </form>
    </header>
  {/if}
  <main aria-busy={jobs.isPending}>
    {#if signedOut}
      <SignIn />
    {:else if jobs.data}
      {#if jobs.isError}
        <p class="stale" role="status">
          {m.stale({ when: moment(new Date(jobs.dataUpdatedAt), clock.now) })}
        </p>
      {/if}
      {@render children()}
    {:else if jobs.isError}
      <Message title={m.load_failed()}>
        {#snippet action()}
          <button class="button" type="button" onclick={() => jobs.refetch()}
            >{m.try_again()}</button
          >
        {/snippet}
      </Message>
    {/if}
  </main>
</div>

<style>
  .page {
    max-width: 1080px;
    margin-inline: auto;
    padding: 12px 24px 64px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
    margin-block-end: 16px;
    color: var(--color-text-muted);
  }
  header span {
    font-weight: 600;
  }
  header button {
    min-height: 44px;
    padding-inline: 8px;
    margin-inline-end: -8px;
    border: 0;
    background: none;
  }
  header button:hover {
    color: var(--color-text);
  }
  .stale {
    margin-block-end: 20px;
    color: var(--color-text-muted);
  }
  @media (max-width: 720px) {
    .page {
      padding: 8px 16px 48px;
    }
    header {
      margin-block-end: 8px;
    }
  }
</style>
