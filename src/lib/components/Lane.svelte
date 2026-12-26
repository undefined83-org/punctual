<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // A job's line in the board: its runs over the day or the week, or a cell per day.
  // The same facts are in the opened job, so this is hidden from screen readers.
  import { clock } from '#lib/clock.svelte.ts';
  import { browserZone } from '#lib/dates.ts';
  import { momentIn } from '#lib/jobs/format.ts';
  import type { Range } from '#lib/jobs/links.ts';
  import { dayCells, marksOf, position, spanOf } from '#lib/jobs/marks.ts';
  import type { Job } from '#lib/jobs/schema.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Glyph from './Glyph.svelte';

  let { job, range }: { job: Job; range: Range } = $props();
  let width = $state(700);

  const span = $derived(range === '90' ? null : spanOf(range, clock.now));
  // 11 px from one mark to the next.
  const marks = $derived(span ? marksOf(job, span, (11 / Math.max(width, 200)) * 100) : []);
  const cells = $derived(range === '90' ? dayCells(job.days, clock.now, browserZone()) : []);
  const last = $derived(job.last_run && (job.last_run.finished_at ?? job.last_run.due_at));
  const empty = $derived.by(() => {
    if (!last) return m.lane_none();
    const at = momentIn(last, clock.now);
    return job.next_due_at
      ? m.lane_ends({ last: at, next: momentIn(job.next_due_at, clock.now) })
      : m.lane_last({ last: at });
  });
</script>

<span class="lane" aria-hidden="true" bind:clientWidth={width}>
  {#if span}
    <em style:inset-inline-start="{position(clock.now.getTime(), span)}%"></em>
    {#each marks as mark (mark.at)}
      <b style:inset-inline-start="{mark.x}%"><Glyph kind={mark.kind} /></b>
    {:else}
      <small>{empty}</small>
    {/each}
  {:else if job.days.length}
    <span class="days">
      {#each cells as cell (cell.date)}<i class={cell.worst ?? 'none'}></i>{/each}
    </span>
  {:else}
    <small>{empty}</small>
  {/if}
</span>

<style>
  .lane {
    position: relative;
    display: block;
    height: 60px;
  }
  .lane::before {
    content: '';
    position: absolute;
    inset: 50% 0 auto;
    height: 1px;
    background: var(--color-border);
  }
  em {
    position: absolute;
    inset-block: 0;
    width: 1px;
    background: var(--color-text-muted);
  }
  b {
    position: absolute;
    inset-block: 0;
    width: 0;
    display: grid;
    place-content: center;
  }
  small {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    padding-inline-end: 10px;
    background: var(--ds-row-bg, var(--color-bg));
    color: var(--color-text-muted);
    font-size: 14px;
  }
  .days {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    gap: 1px;
  }
  .days i {
    flex: 1;
    height: 16px;
    border-radius: 1px;
    background: var(--color-success);
  }
  .days .none {
    height: 3px;
    background: var(--color-border-strong);
  }
  .days .late {
    height: 24px;
    background: var(--color-warning);
  }
  .days .missed,
  .days .failed {
    height: 34px;
    background: var(--color-danger);
  }
  .days .unknown {
    height: 8px;
    background: var(--color-text-subtle);
  }
  @media (max-width: 720px) {
    .lane {
      height: 38px;
      --ds-glyph: 6px;
    }
  }
</style>
