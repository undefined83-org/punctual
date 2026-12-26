<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // The last 90 days of a job, a square a day, a column a week.
  import { clock } from '#lib/clock.svelte.ts';
  import { browserZone, weekdayOf } from '#lib/dates.ts';
  import { longDay } from '#lib/jobs/format.ts';
  import { dayCells, isProblem, type DayCell } from '#lib/jobs/marks.ts';
  import type { Job } from '#lib/jobs/schema.ts';
  import { dayWords } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Strip from './Strip.svelte';

  let { job }: { job: Job } = $props();
  const cells = $derived(dayCells(job.days, clock.now, browserZone()));
  const summary = $derived(
    m.history_summary({ count: cells.filter((c) => isProblem(c.worst)).length })
  );

  const label = ({ date, day }: DayCell) =>
    day
      ? m.day_runs({ date: longDay(date), parts: dayWords(day) })
      : m.day_none({ date: longDay(date) });
</script>

<section>
  <h2>{m.history()}</h2>
  <p>{summary}</p>
  <Strip
    items={cells}
    {label}
    name={summary}
    help={m.history_help()}
    shape="grid"
    step={7}
    offset={weekdayOf(cells[0].date) - 1}
  >
    {#snippet item(cell)}<i class={cell.worst ?? 'none'}></i>{/snippet}
  </Strip>
</section>

<style>
  p {
    margin-block: 2px 10px;
    color: var(--color-text-muted);
  }
  i {
    display: grid;
    place-content: center;
    width: 100%;
    aspect-ratio: 1;
    max-height: 28px;
    border-radius: var(--radius-sm);
    background: var(--color-success);
  }
  .none {
    border: 1px solid var(--color-border-strong);
    background: none;
  }
  .unknown {
    border: 1.5px dashed var(--color-text-muted);
    background: none;
  }
  .late {
    background: var(--color-warning);
  }
  .missed,
  .failed {
    background: var(--color-danger);
  }
  /* A sign beside the colour: a dot for late, a cross for a run that did not work. */
  .late::after,
  .missed::after,
  .failed::after {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-bg);
  }
  .missed::after,
  .failed::after {
    width: 12px;
    height: 12px;
    border-radius: 0;
    clip-path: polygon(
      20% 0,
      50% 30%,
      80% 0,
      100% 20%,
      70% 50%,
      100% 80%,
      80% 100%,
      50% 70%,
      20% 100%,
      0 80%,
      30% 50%,
      0 20%
    );
  }
</style>
