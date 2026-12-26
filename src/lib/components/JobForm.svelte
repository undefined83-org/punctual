<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
  // Adds a job, or edits one.
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { api } from '#lib/api.ts';
  import { browserZone } from '#lib/dates.ts';
  import { span } from '#lib/jobs/format.ts';
  import {
    emptyForm,
    fromForm,
    GRACES,
    INTERVALS,
    KINDS,
    toForm,
    validTime,
    withValue
  } from '#lib/jobs/form.ts';
  import { hrefWith } from '#lib/jobs/links.ts';
  import { keepJob } from '#lib/jobs/queries.ts';
  import type { Job } from '#lib/jobs/schema.ts';
  import { formError, weekday } from '#lib/jobs/words.ts';
  import { m } from '#lib/paraglide/messages.js';
  import Dialog from './Dialog.svelte';

  let { job, onclose }: { job?: Job; onclose: () => void } = $props();
  const client = useQueryClient();
  const zone = browserZone();
  // The form keeps what was there when it opened, whatever a refresh brings.
  const start = (() => job)();
  let name = $state(start?.name ?? '');
  let grace = $state(start?.grace_seconds ?? 1800);
  let form = $state(start ? toForm(start.schedule) : emptyForm());
  let nameMissing = $state(false);
  let timeMissing = $state(false);

  const kinds = {
    daily: m.kind_daily,
    weekly: m.kind_weekly,
    monthly: m.kind_monthly,
    every: m.kind_every,
    cron: m.kind_cron
  };
  const save = createMutation(() => ({
    mutationFn: () => {
      const input = { name: name.trim(), schedule: fromForm(form), grace_seconds: grace };
      return start ? api.change(start.id, zone, input) : api.add(zone, input);
    },
    onSuccess: async (saved) => {
      keepJob(client, zone, saved);
      onclose();
      if (!start) await goto(hrefWith(page.url, { job: saved.id }), { reset: false });
    }
  }));
  const problem = $derived(save.error && formError(save.error));
  // Another zone than this browser's stays visible, so it is not saved unseen.
  const zoneShown = $derived(form.kind !== 'every' && (form.kind === 'cron' || form.tz !== zone));

  function submit(event: SubmitEvent) {
    event.preventDefault();
    nameMissing = !name.trim() || name.trim().length > 100;
    const needsTime = form.kind === 'daily' || form.kind === 'weekly' || form.kind === 'monthly';
    timeMissing = needsTime && !validTime(form.time);
    if (!nameMissing && !timeMissing) save.mutate();
  }
</script>

<Dialog title={job ? m.edit_title({ name: job.name }) : m.add_title()} {onclose}>
  <form onsubmit={submit} novalidate>
    <label>
      {m.field_name()}
      <input
        bind:value={name}
        maxlength="100"
        placeholder={m.name_example()}
        aria-invalid={nameMissing}
        aria-describedby={nameMissing ? 'name-error' : undefined}
      />
    </label>
    {#if nameMissing}<p id="name-error" class="is-failed" role="alert">{m.error_name()}</p>{/if}

    <label>
      {m.field_runs()}
      <select bind:value={form.kind}>
        {#each KINDS as kind (kind)}<option value={kind}>{kinds[kind]()}</option>{/each}
      </select>
    </label>
    <div class="pair">
      {#if form.kind === 'every'}
        <label>
          {m.field_every()}
          <select bind:value={form.seconds}>
            {#each withValue(INTERVALS, form.seconds) as s (s)}
              <option value={s}>{span(s, 'long')}</option>
            {/each}
          </select>
        </label>
      {:else if form.kind === 'cron'}
        <label>
          {m.field_cron()}
          <input
            class="mono"
            bind:value={form.expr}
            maxlength="100"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            aria-invalid={problem?.field === 'schedule'}
            aria-describedby="cron-help"
          />
          <span id="cron-help">{m.cron_help()}</span>
        </label>
      {:else}
        {#if form.kind === 'weekly'}
          <label>
            {m.field_weekday()}
            <select bind:value={form.weekday}>
              {#each [1, 2, 3, 4, 5, 6, 0] as d (d)}<option value={d}>{weekday(d)}</option>{/each}
            </select>
          </label>
        {:else if form.kind === 'monthly'}
          <label>
            {m.field_day()}
            <select bind:value={form.day}>
              {#each Array.from({ length: 31 }, (_, i) => i + 1) as d (d)}
                <option value={d}>{d}</option>
              {/each}
            </select>
          </label>
        {/if}
        <label
          >{m.field_time()}<input
            type="time"
            required
            bind:value={form.time}
            aria-invalid={timeMissing}
          /></label
        >
      {/if}
    </div>
    {#if timeMissing}<p class="is-failed" role="alert">{m.error_schedule()}</p>{/if}
    {#if !timeMissing && problem?.field === 'schedule'}<p class="is-failed" role="alert">
        {problem.text}
      </p>{/if}
    {#if zoneShown}
      <label>
        {m.field_zone()}
        <input
          bind:value={form.tz}
          maxlength="64"
          autocomplete="off"
          spellcheck="false"
          aria-invalid={problem?.field === 'zone'}
        />
      </label>
      {#if problem?.field === 'zone'}<p class="is-failed" role="alert">{problem.text}</p>{/if}
    {/if}

    <label>
      {m.field_grace()}
      <select bind:value={grace}>
        {#each withValue(GRACES, grace) as s (s)}<option value={s}>{span(s, 'long')}</option>{/each}
      </select>
    </label>
    {#if problem?.field === 'form'}<p class="is-failed" role="alert">{problem.text}</p>{/if}
    <div class="actions">
      <button class="button" type="button" onclick={onclose}>{m.cancel()}</button>
      <button class="button primary" type="submit" disabled={save.isPending}
        >{job ? m.save() : m.add_job()}</button
      >
    </div>
  </form>
</Dialog>

<style>
  form {
    display: grid;
    gap: 14px;
  }
  label {
    display: grid;
    align-content: start;
    gap: 6px;
    min-width: 0;
    color: var(--color-text-muted);
    font-size: 14px;
  }
  input,
  select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--color-text-subtle);
    border-radius: var(--radius-md);
    background: var(--color-bg);
    color: var(--color-text);
    font-size: 16px;
  }
  input[aria-invalid='true'] {
    border-color: var(--color-danger);
  }
  .mono {
    font-family: var(--font-mono);
  }
  .pair {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    gap: 12px;
  }
  p {
    margin-block-start: -6px;
    font-size: 14px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-block-start: 6px;
  }
</style>
