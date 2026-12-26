<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // A modal dialog; Escape and its own buttons close it.
  import type { Snippet } from 'svelte';
  let { title, onclose, children }: { title: string; onclose: () => void; children: Snippet } =
    $props();
  const id = $props.id();
  const show = (dialog: HTMLDialogElement) => {
    dialog.showModal();
  };
</script>

<dialog use:show {onclose} aria-labelledby={id}>
  <h2 {id}>{title}</h2>
  {@render children()}
</dialog>

<style>
  dialog {
    width: min(440px, calc(100vw - 32px));
    padding: 22px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface);
    color: var(--color-text);
  }
  dialog::backdrop {
    background: var(--color-scrim);
  }
  h2 {
    margin-block-end: 16px;
    font-size: 19px;
    overflow-wrap: anywhere;
  }
</style>
