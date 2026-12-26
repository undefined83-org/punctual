<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // One run in the list. Opened, it says how it kept to its schedule and what the job printed.
  import { clock } from '#lib/clock.svelte.ts';
  import { drift, moment, seconds, span } from '#lib/jobs/format.ts';
  import type { ListedRun } from '#lib/jobs/schema.ts';
  import { outcomeWord } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';
  import RunOutput from './RunOutput.svelte';

  let {
    job,
    run,
    open,
    ontoggle
  }: { job: string; run: ListedRun; open: boolean; ontoggle: () => void } = $props();

  const at = $derived(run.due_at ?? run.finished_at);
  const what = $derived(
    run.outcome === 'failed' && run.exit_code !== null
      ? m.failed_code({ code: String(run.exit_code) })
      : outcomeWord(run.outcome)
  );
  const when = $derived(at ? moment(at, clock.now) : '');
  const took = $derived(seconds(run.started_at, run.finished_at));
  const length = $derived(took === null ? '' : span(took));
  const began = $derived(run.started_at ?? run.finished_at);
</script>

{#snippet cells()}
  <span>{when}</span>
  <span class="is-{run.outcome}">{what}</span>
  <span class="muted">{length}</span>
{/snippet}

<li>
  {#if run.finished_at}
    <button type="button" class="line" aria-expanded={open} onclick={ontoggle}>
      <i aria-hidden="true"></i>{@render cells()}
    </button>
  {:else}
    <div class="line"><i aria-hidden="true"></i>{@render cells()}</div>
  {/if}
  {#if open}
    <div class="more">
      <dl>
        {#if run.due_at}<div>
            <dt>{m.run_due()}</dt>
            <dd>{moment(run.due_at, clock.now)}</dd>
          </div>{/if}
        {#if began}<div>
            <dt>{run.started_at ? m.run_started() : m.run_finished()}</dt>
            <dd>{run.due_at ? drift(run.due_at, began) : moment(began, clock.now)}</dd>
          </div>{/if}
      </dl>
      {#if run.has_output}
        <RunOutput {job} run={run.id} />
      {:else}
        <p class="muted">{m.output_none()}</p>
      {/if}
    </div>
  {/if}
</li>

<style>
  li {
    border-block-end: 1px solid var(--color-border);
  }
  .line {
    display: grid;
    grid-template-columns: 10px 1fr auto 84px;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
  }
  @media (max-width: 480px) {
    .line {
      grid-template-columns: 10px 1fr auto 56px;
    }
  }
  button.line {
    cursor: pointer;
  }
  .line span:first-of-type {
    white-space: nowrap;
  }
  .line span:last-child {
    text-align: end;
  }
  button i {
    width: 7px;
    height: 7px;
    border: solid var(--color-text-muted);
    border-width: 0 1.5px 1.5px 0;
    rotate: -45deg;
  }
  button[aria-expanded='true'] i {
    rotate: 45deg;
  }
  .is-ok {
    color: inherit;
  }
  .more {
    display: grid;
    gap: 12px;
    padding-block: 4px 16px;
    padding-inline-start: 22px;
    min-width: 0;
  }
  dl {
    display: grid;
    gap: 6px;
    margin: 0;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 16px;
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
    text-align: end;
  }
  p {
    margin: 0;
  }
</style>
