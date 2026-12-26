<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // One run on a time line. Every outcome has its own shape, not only its own colour.
  import type { Kind } from '#lib/jobs/marks.ts';
  let { kind }: { kind: Kind } = $props();
</script>

<i class={kind}></i>

<style>
  i {
    display: block;
    flex: none;
    width: var(--ds-glyph, 8px);
    height: 20px;
    border-radius: var(--radius-sm);
    background: var(--color-success);
  }
  .late {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--color-warning);
  }
  .missed,
  .failed {
    width: 13px;
    height: 28px;
    border: 2px solid var(--color-danger);
    background: var(--color-bg);
  }
  .failed {
    background: var(--color-danger);
  }
  .unknown {
    border: 1.5px dashed var(--color-text-muted);
    background: var(--color-bg);
  }
  .due {
    border: 1.5px solid var(--color-text-subtle);
    background: var(--color-bg);
  }
</style>
