<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  import '@fontsource-variable/hanken-grotesk';
  import '../app.css';
  import { PersistQueryClientProvider } from '@tanstack/svelte-query-persist-client';
  import { onMount, type Snippet } from 'svelte';
  import { startClock } from '#lib/clock.svelte.ts';
  import Frame from '#lib/components/Frame.svelte';
  import { newQueryClient, persistOptions } from '#lib/jobs/queries.ts';

  let { children }: { children: Snippet } = $props();
  const client = newQueryClient();
  onMount(startClock);
</script>

<PersistQueryClientProvider {client} {persistOptions}>
  <Frame>{@render children()}</Frame>
</PersistQueryClientProvider>
