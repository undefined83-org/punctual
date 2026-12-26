<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // An opened job: facts, history, runs, the line that connects it, and what can be done.
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { api } from '#lib/api.ts';
  import { clock } from '#lib/clock.svelte.ts';
  import { browserZone } from '#lib/dates.ts';
  import { moment, span } from '#lib/jobs/format.ts';
  import { hrefWith } from '#lib/jobs/links.ts';
  import { dropJob, keepJob } from '#lib/jobs/queries.ts';
  import type { Job } from '#lib/jobs/schema.ts';
  import { scheduleWords } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Connect from './Connect.svelte';
  import Dialog from './Dialog.svelte';
  import History from './History.svelte';
  import JobForm from './JobForm.svelte';
  import Runs from './Runs.svelte';

  let { job }: { job: Job } = $props();
  const client = useQueryClient();
  const zone = browserZone();
  let editing = $state(false);
  let deleting = $state(false);

  const pause = createMutation(() => ({
    mutationFn: () => api.change(job.id, zone, { paused: job.status !== 'paused' }),
    onSuccess: (changed) => keepJob(client, zone, changed)
  }));
  const remove = createMutation(() => ({
    mutationFn: () => api.remove(job.id),
    onSuccess: async () => {
      deleting = false;
      await goto(hrefWith(page.url, { job: null }), { reset: false });
      dropJob(client, zone, job.id);
    }
  }));
  const next = $derived(
    job.status === 'paused'
      ? m.not_while_paused()
      : job.next_due_at
        ? moment(job.next_due_at, clock.now)
        : m.after_first()
  );
  const last = $derived(job.last_run?.finished_at ?? null);
</script>

<div class="detail">
  <div class="side">
    <dl>
      <div>
        <dt>{m.schedule()}</dt>
        <dd>{scheduleWords(job.schedule)}</dd>
      </div>
      {#if last}<div>
          <dt>{m.last_ran()}</dt>
          <dd>{moment(last, clock.now)}</dd>
        </div>{/if}
      <div>
        <dt>{m.next_expected()}</dt>
        <dd>{next}</dd>
      </div>
      <div>
        <dt>{m.alert_after()}</dt>
        <dd>{m.alert_after_value({ span: span(job.grace_seconds, 'long') })}</dd>
      </div>
    </dl>
    {#if !job.last_run}<Connect url={job.checkin_url} health={job.health_url} />{/if}
    <div class="actions">
      <button class="button" type="button" onclick={() => (editing = true)}>{m.edit()}</button>
      <button class="button" type="button" disabled={pause.isPending} onclick={() => pause.mutate()}
        >{job.status === 'paused' ? m.resume() : m.pause()}</button
      >
      <button class="button" type="button" onclick={() => (deleting = true)}>{m.delete()}</button>
    </div>
    {#if pause.isError}<p class="is-failed" role="alert">{m.action_failed()}</p>{/if}
    {#if job.last_run}
      <History {job} />
      <Connect url={job.checkin_url} health={job.health_url} />
    {/if}
  </div>
  {#if job.last_run}<div class="side"><Runs id={job.id} /></div>{/if}
</div>

{#if editing}<JobForm {job} onclose={() => (editing = false)} />{/if}
{#if deleting}
  <Dialog title={m.delete_title({ name: job.name })} onclose={() => (deleting = false)}>
    <p>{m.delete_text()}</p>
    {#if remove.isError}<p class="is-failed" role="alert">{m.action_failed()}</p>{/if}
    <div class="actions end">
      <button class="button" type="button" onclick={() => (deleting = false)}>{m.cancel()}</button>
      <button
        class="button danger"
        type="button"
        disabled={remove.isPending}
        onclick={() => remove.mutate()}>{m.delete()}</button
      >
    </div>
  </Dialog>
{/if}

<style>
  .detail {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
    gap: 24px 48px;
  }
  .side {
    display: grid;
    align-content: start;
    gap: 24px;
    min-width: 0;
  }
  .side :global(h2) {
    font-size: 15px;
    font-weight: 650;
  }
  dl {
    display: grid;
    gap: 8px;
    margin: 0;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 16px;
  }
  dt {
    color: var(--color-text-muted);
  }
  dd {
    margin: 0;
    text-align: end;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .end {
    justify-content: flex-end;
    margin-block-start: 20px;
  }
</style>
