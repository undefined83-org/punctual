<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import Board from '#lib/components/Board.svelte';
  import JobForm from '#lib/components/JobForm.svelte';
  import TestAlert from '#lib/components/TestAlert.svelte';
  import { browserZone } from '#lib/dates.ts';
  import { jobsQuery } from '#lib/jobs/queries.ts';
  import { headline } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';

  const query = createQuery(() => jobsQuery(browserZone()));
  const jobs = $derived(query.data?.jobs ?? []);
  let adding = $state(false);
</script>

<svelte:head>
  <title>{jobs.length ? `${headline(jobs)} · ${m.product_name()}` : m.product_name()}</title>
</svelte:head>

{#if query.data && !query.data.alerts}<p class="off" role="note">{m.alerts_off()}</p>{/if}
{#if jobs.length}
  <div class="top">
    <h1>{headline(jobs)}</h1>
    <button class="button primary" type="button" onclick={() => (adding = true)}
      >{m.add_job()}</button
    >
  </div>
  <Board {jobs} />
  {#if query.data?.alerts}<TestAlert />{/if}
{:else}
  <div class="empty">
    <h1>{m.empty_title()}</h1>
    <p class="muted">{m.empty_text()}</p>
    <button class="button primary" type="button" onclick={() => (adding = true)}
      >{m.add_first()}</button
    >
  </div>
{/if}
{#if adding}<JobForm onclose={() => (adding = false)} />{/if}

<style>
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-block-end: 24px;
  }
  .off {
    margin-block-end: 20px;
    padding: 10px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }
  .empty {
    display: grid;
    justify-items: start;
    gap: 14px;
    max-width: 520px;
    padding-block-start: 14vh;
  }
  @media (max-width: 720px) {
    .top {
      align-items: flex-start;
      margin-block-end: 18px;
    }
  }
</style>
