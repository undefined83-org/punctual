<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // Every job on one time axis. A row opens its details below it.
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { clock } from '#lib/clock.svelte.ts';
  import {
    browserZone,
    dayStarts,
    hourTicks,
    isFirstOfMonth,
    lastDays,
    middayOf
  } from '#lib/dates.ts';
  import { clock as time, shortMonth, shortWeekday } from '#lib/jobs/format.ts';
  import { hrefWith, openJobOf, RANGES, rangeOf } from '#lib/jobs/links.ts';
  import { position, spanOf, type Kind } from '#lib/jobs/marks.ts';
  import { DAYS, type Job } from '#lib/jobs/schema.ts';
  import { outcomeWord, sorted, statusLine } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Detail from './Detail.svelte';
  import Glyph from './Glyph.svelte';
  import Lane from './Lane.svelte';
  import StatusMark from './StatusMark.svelte';

  let { jobs }: { jobs: Job[] } = $props();
  const range = $derived(rangeOf(page.url));
  const open = $derived(openJobOf(page.url));
  const zone = browserZone();
  const names = { day: m.range_day, week: m.range_week, '90': m.range_90 };
  const PAST: Kind[] = ['ok', 'late', 'missed', 'failed', 'unknown'];
  const kinds = $derived(range === '90' ? PAST : [...PAST, 'due' as const]);

  const nowAt = $derived(
    range === '90' ? 100 : position(clock.now.getTime(), spanOf(range, clock.now))
  );
  const ticks = $derived.by(() => {
    if (range === '90') {
      return lastDays(clock.now, zone, DAYS).flatMap((date, i) =>
        isFirstOfMonth(date)
          ? [{ x: (i / DAYS) * 100, label: shortMonth(middayOf(date, zone), zone) }]
          : []
      );
    }
    const span = spanOf(range, clock.now);
    const [from, to] = [new Date(span.from), new Date(span.to)];
    const moments = range === 'day' ? hourTicks(from, to, zone, 6) : dayStarts(from, to, zone);
    return moments.map((at) => ({
      x: position(at.getTime(), span),
      label: range === 'day' ? time(at, zone) : shortWeekday(at, zone)
    }));
  });

  const toggle = (id: string) =>
    goto(hrefWith(page.url, { job: open === id ? null : id }), { reset: false });

  /** A job opened by its address, as from an alert, comes into view. */
  function reveal(row: HTMLElement) {
    const { top } = row.getBoundingClientRect();
    if (top < 0 || top > innerHeight * 0.75) row.scrollIntoView({ block: 'start' });
  }
</script>

<nav aria-label={m.range()}>
  {#each RANGES as r (r)}
    <a
      href={hrefWith(page.url, { range: r })}
      aria-current={r === range ? 'true' : undefined}
      data-sveltekit-reset="false">{names[r]()}</a
    >
  {/each}
</nav>

<div class="board">
  <div class="axis" aria-hidden="true">
    <div>
      {#each ticks as tick (tick.x)}
        <span style:inset-inline-start="{tick.x}%" class:hidden={Math.abs(tick.x - nowAt) < 9}
          >{tick.label}</span
        >
      {/each}
      <b class:end={range === '90'} style:inset-inline-start="{nowAt}%">{m.now()}</b>
    </div>
  </div>
  <ul aria-label={m.jobs()}>
    {#each sorted(jobs) as job (job.id)}
      {@const bad = job.status === 'missed' || job.status === 'failed'}
      <li class:bad>
        <button
          class="row"
          type="button"
          aria-expanded={open === job.id}
          onclick={() => toggle(job.id)}
        >
          <span class="who">
            <StatusMark status={job.status} />
            <span>
              <strong>{job.name}</strong>
              <span class="line is-{job.status}">{statusLine(job, clock.now)}</span>
            </span>
          </span>
          <Lane {job} {range} />
        </button>
        {#if open === job.id}<div class="more" use:reveal><Detail {job} /></div>{/if}
      </li>
    {/each}
  </ul>
</div>

<p class="key" aria-hidden="true">
  {#each kinds as kind (kind)}<span><Glyph {kind} />{outcomeWord(kind)}</span>{/each}
</p>

<style>
  nav {
    display: inline-flex;
    gap: 2px;
    margin-block-end: 20px;
    padding: 3px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
  }
  nav a {
    display: grid;
    place-content: center;
    min-height: 44px;
    padding-inline: 16px;
    border-radius: 7px;
    color: var(--color-text-muted);
    font-weight: 600;
    text-decoration: none;
  }
  nav a[aria-current] {
    background: var(--color-surface-2);
    color: var(--color-text);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    border-block-start: 1px solid var(--color-border);
    scroll-margin-top: 16px;
  }
  li:last-child {
    border-block-end: 1px solid var(--color-border);
  }
  .bad {
    background: var(--color-danger-soft);
    --ds-row-bg: var(--color-danger-soft);
  }
  .row,
  .axis {
    display: grid;
    grid-template-columns: 300px minmax(0, 1fr);
    align-items: center;
    gap: 20px;
    width: 100%;
    padding: 0 12px;
    border: 0;
    background: none;
    text-align: start;
  }
  .row {
    min-height: 60px;
  }
  .who {
    padding-block: 7px;
  }
  .row:focus-visible {
    outline-offset: -2px;
  }
  .axis div {
    position: relative;
    grid-column: 2;
    height: 26px;
    color: var(--color-text-muted);
    font-size: 13px;
  }
  .axis span,
  .axis b {
    position: absolute;
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .axis b {
    color: var(--color-text);
  }
  .axis .end {
    transform: translateX(-100%);
  }
  .axis .hidden {
    display: none;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .who > span {
    display: grid;
    min-width: 0;
  }
  strong {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .line {
    font-size: 14px;
  }
  .is-ok,
  .is-new,
  .is-paused {
    color: var(--color-text-muted);
  }
  .more {
    padding: 10px 12px 28px 42px;
  }
  .key {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 20px;
    margin-block-start: 18px;
    color: var(--color-text-muted);
    font-size: 14px;
  }
  .key span {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  @media (max-width: 720px) {
    nav {
      display: flex;
    }
    nav a {
      flex: 1;
    }
    .board {
      margin-inline: -16px;
    }
    .row,
    .axis {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
      padding-inline: 16px;
    }
    .axis div {
      grid-column: 1;
    }
    .row {
      padding-block: 5px 6px;
    }
    .more {
      padding-inline: 16px;
    }
  }
</style>
