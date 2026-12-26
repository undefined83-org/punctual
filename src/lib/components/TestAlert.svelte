<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // Sends a test alert to the phone and says how it went.
  import { createMutation } from '@tanstack/svelte-query';
  import { api } from '#lib/api.ts';
  import { m } from '#lib/paraglide/messages.js';
  const send = createMutation(() => ({ mutationFn: () => api.testAlert() }));
</script>

<p>
  <button class="button" type="button" disabled={send.isPending} onclick={() => send.mutate()}
    >{m.test_alert()}</button
  >
  <span role="status">{send.isSuccess ? m.test_sent() : send.isError ? m.test_failed() : ''}</span>
</p>

<style>
  p {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 14px;
    margin-block-start: 28px;
  }
</style>
