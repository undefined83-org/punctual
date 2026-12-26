<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // A job's state as a shape: tick, clock, cross, dashed ring, pause bars.
  import type { Status } from '#lib/jobs/schema.ts';
  import { statusWord } from '#lib/jobs/words.ts';
  let { status }: { status: Status } = $props();
</script>

<svg
  class={status}
  viewBox="0 0 18 18"
  width="18"
  height="18"
  role="img"
  aria-label={statusWord(status)}
>
  {#if status === 'ok'}
    <circle cx="9" cy="9" r="8" /><path d="m5.5 9.3 2.4 2.4 4.6-5" />
  {:else if status === 'late'}
    <circle cx="9" cy="9" r="7.2" class="ring" /><path class="line" d="M9 5v4.3l2.8 1.6" />
  {:else if status === 'missed'}
    <circle cx="9" cy="9" r="8" /><path d="m6.2 6.2 5.6 5.6m0-5.6-5.6 5.6" />
  {:else if status === 'failed'}
    <circle cx="9" cy="9" r="8" /><path d="M9 4.8v5m0 3v.1" />
  {:else if status === 'paused'}
    <circle cx="9" cy="9" r="7.2" class="ring" /><path class="line" d="M7 6.3v5.4m4-5.4v5.4" />
  {:else}
    <circle cx="9" cy="9" r="7.2" class="ring" stroke-dasharray="3 3" />
  {/if}
</svg>

<style>
  svg {
    flex: none;
    display: block;
  }
  circle {
    fill: currentColor;
  }
  path {
    fill: none;
    stroke: var(--color-bg);
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ring {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
  }
  .line {
    stroke: currentColor;
  }
  .ok {
    color: var(--color-success);
  }
  .late {
    color: var(--color-warning);
  }
  .missed,
  .failed {
    color: var(--color-danger);
  }
  .new,
  .paused {
    color: var(--color-text-subtle);
  }
</style>
