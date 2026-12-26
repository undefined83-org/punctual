<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // A job's runs: the chart of the newest, and the whole list with its filter.
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { runsQuery } from '#lib/jobs/queries.ts';
  import { PAGE } from '#lib/jobs/schema.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Durations from './Durations.svelte';
  import RunRow from './RunRow.svelte';

  let { id }: { id: string } = $props();
  const FEW = 10;
  let bad = $state(false);
  let shown = $state(FEW);
  let find = $state('');
  /** The run opened by hand; null when closed by hand. */
  let chosen = $state<string | null | undefined>();
  const newest = createInfiniteQuery(() => runsQuery(id, false));
  const listed = createInfiniteQuery(() => runsQuery(id, bad, find));
  const runs = $derived(listed.data?.pages.flatMap((p) => p.runs) ?? []);

  /** First the runs already here, then a page of older ones. */
  function more() {
    if (runs.length <= shown) void listed.fetchNextPage();
    shown = Math.max(runs.length, shown) + (runs.length <= shown ? PAGE : 0);
  }

  /** An outcome worth reading opens by itself: the newest run, when it failed and said why. */
  const first = $derived(
    !find && runs[0]?.outcome === 'failed' && runs[0].has_output ? runs[0].id : null
  );
  const opened = $derived(chosen === undefined ? first : chosen);
  const searchable = $derived(
    find !== '' || (newest.data?.pages.some((p) => p.runs.some((r) => r.has_output)) ?? false)
  );

  let waiting: ReturnType<typeof setTimeout> | undefined;
  function search(event: Event & { currentTarget: HTMLInputElement }) {
    const text = event.currentTarget.value.trim();
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      find = text;
      chosen = undefined;
      shown = FEW;
    }, 300);
  }
</script>

{#if newest.data?.pages[0]?.runs.length}<Durations runs={newest.data.pages[0].runs} />{/if}

<section aria-busy={listed.isPending}>
  <div class="head">
    <h2>{m.runs()}</h2>
    <label
      ><input
        type="checkbox"
        bind:checked={bad}
        onchange={() => (shown = FEW)}
      />{m.only_problems()}</label
    >
  </div>
  {#if searchable}
    <input
      class="find"
      type="search"
      maxlength="200"
      placeholder={m.output_find()}
      aria-label={m.output_find()}
      oninput={search}
    />
  {/if}
  {#if runs.length}
    <ul>
      {#each runs.slice(0, shown) as run (run.id)}
        <RunRow
          job={id}
          {run}
          open={opened === run.id}
          ontoggle={() => (chosen = opened === run.id ? null : run.id)}
        />
      {/each}
    </ul>
    {#if runs.length > shown || listed.hasNextPage}
      <button class="button" type="button" disabled={listed.isFetchingNextPage} onclick={more}
        >{m.show_more()}</button
      >
    {/if}
  {:else if listed.isError}
    <p class="muted" role="status">{m.runs_failed()}</p>
  {:else if listed.data}
    <p class="muted">{find ? m.output_no_match() : bad ? m.no_problems() : m.no_runs()}</p>
  {/if}
</section>

<style>
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  label input {
    width: 18px;
    height: 18px;
    accent-color: var(--color-accent);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .find {
    width: 100%;
    min-height: 44px;
    margin-block-end: 4px;
    padding: 0 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: inherit;
    font: inherit;
  }
  .button {
    margin-block-start: 12px;
  }
</style>
