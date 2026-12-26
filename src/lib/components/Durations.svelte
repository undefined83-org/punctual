<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // How long each of the newest runs took. A run without a start or without a check-in
  // has no length; it stands as a short outlined bar.
  import { clock } from '#lib/clock.svelte.ts';
  import { moment, seconds, span } from '#lib/jobs/format.ts';
  import type { Run } from '#lib/jobs/schema.ts';
  import { outcomeWord } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Strip from './Strip.svelte';

  let { runs }: { runs: Run[] } = $props();
  const bars = $derived(
    runs.map((run) => ({ run, took: seconds(run.started_at, run.finished_at) })).reverse()
  );
  const known = $derived(
    bars.flatMap((b) => (b.took === null ? [] : [b.took])).sort((a, b) => a - b)
  );
  const longest = $derived(known.at(-1) ?? 0);
  const summary = $derived(
    m.durations_summary({
      typical: span(known[Math.floor(known.length / 2)] ?? 0),
      longest: span(longest)
    })
  );
  const label = ({ run, took }: (typeof bars)[number]) => {
    const at = run.due_at ?? run.finished_at;
    const words = { when: at ? moment(at, clock.now) : '', outcome: outcomeWord(run.outcome) };
    return took === null ? m.run_plain(words) : m.run_took({ ...words, span: span(took, 'long') });
  };
  const height = (took: number | null) =>
    took === null ? 10 : longest > 0 ? Math.max(4, (took / longest) * 100) : 4;
</script>

<section>
  <h2>{m.durations()}</h2>
  {#if known.length}
    <p>{summary}</p>
    <Strip items={bars} {label} name={summary} help={m.durations_help()} shape="bars">
      {#snippet item(bar)}
        <i
          class={bar.run.outcome}
          class:short={bar.took === null}
          style:height="{height(bar.took)}%"
        ></i>
      {/snippet}
    </Strip>
  {:else}
    <p>{m.durations_none()}</p>
  {/if}
</section>

<style>
  p {
    margin-block: 2px 10px;
    color: var(--color-text-muted);
  }
  i {
    width: 100%;
    border-radius: 2px 2px 0 0;
    background: var(--color-success);
  }
  .late {
    background: var(--color-warning);
  }
  .missed,
  .failed {
    background: var(--color-danger);
  }
  /* Bad runs carry a cap, so they stand out without colour. */
  .late,
  .missed,
  .failed {
    border-block-start: 4px double var(--color-text);
  }
  .short {
    border: 1.5px dashed currentColor;
    border-block-end: 0;
    background: none;
    color: var(--color-text-subtle);
  }
  .missed.short,
  .failed.short {
    color: var(--color-danger);
  }
</style>
