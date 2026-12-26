<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts" generics="T">
  // A chart that can be read by keyboard: one stop in the tab order, arrow keys move
  // between its items, and the line below says what the current one stands for.
  import type { Snippet } from 'svelte';

  interface Props {
    items: T[];
    /** What an item stands for. */
    label: (item: T) => string;
    /** The chart's name, with its summary. */
    name: string;
    help: string;
    /** Items passed by the left and right keys; up and down pass one. */
    step?: number;
    /** 'grid' fills columns of seven, 'bars' one row. */
    shape: 'grid' | 'bars';
    /** Empty places before the first item of a grid. */
    offset?: number;
    item: Snippet<[T]>;
  }
  let { items, label, name, help, step = 1, shape, offset = 0, item }: Props = $props();

  let chosen = $state<number | null>(null);
  let shown = $state<number | null>(null);
  const current = $derived(Math.min(chosen ?? items.length - 1, items.length - 1));
  let root: HTMLElement;

  const KEYS: Record<string, (i: number) => number> = {
    ArrowLeft: (i) => i - step,
    ArrowRight: (i) => i + step,
    ArrowUp: (i) => i - 1,
    ArrowDown: (i) => i + 1,
    Home: () => 0,
    End: () => items.length - 1
  };
  function move(event: KeyboardEvent) {
    const next = KEYS[event.key]?.(current);
    if (next === undefined) return;
    event.preventDefault();
    if (next < 0 || next >= items.length) return;
    chosen = next;
    root.querySelectorAll<HTMLElement>('[role="img"]')[next]?.focus();
  }
  const show = (i: number) => {
    chosen = i;
    shown = i;
  };
</script>

<!-- The items take the keys; the group only passes them on. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class={shape}
  role="group"
  aria-label={name}
  bind:this={root}
  onkeydown={move}
  onmouseleave={() => (shown = null)}
  onfocusout={() => (shown = null)}
>
  {#each items as it, i (i)}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <span
      role="img"
      aria-label={label(it)}
      tabindex={i === current ? 0 : -1}
      style:grid-row-start={shape === 'grid' && i === 0 ? offset + 1 : undefined}
      onfocus={() => show(i)}
      onmouseenter={() => show(i)}>{@render item(it)}</span
    >
  {/each}
</div>
<p aria-hidden="true">{shown !== null && items[shown] ? label(items[shown]) : help}</p>

<style>
  div {
    display: grid;
    grid-auto-flow: column;
  }
  .grid {
    grid-template-rows: repeat(7, 1fr);
    grid-auto-columns: minmax(0, 28px);
    gap: 3px;
  }
  .bars {
    align-items: end;
    grid-auto-columns: minmax(0, 20px);
    height: 96px;
    border-block-end: 1px solid var(--color-border-strong);
  }
  .bars span {
    display: flex;
    align-items: end;
    height: 100%;
    padding-inline: 1.5px;
  }
  span:focus-visible {
    outline-offset: 1px;
    border-radius: 2px;
  }
  p {
    min-height: 1.45em;
    margin-block-start: 8px;
    color: var(--color-text-muted);
    font-size: 14px;
  }
</style>
