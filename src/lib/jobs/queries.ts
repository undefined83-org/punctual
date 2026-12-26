// SPDX-License-Identifier: AGPL-3.0-or-later

// The screen's server data: query options, and the cache that keeps the last
// answers in IndexedDB for a day, so the screen opens with content.

import { version } from '$app/env';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import {
  defaultShouldDehydrateQuery,
  infiniteQueryOptions,
  QueryClient,
  queryOptions,
  type Query,
  type QueryClient as Client
} from '@tanstack/svelte-query';
import { del, get, set } from 'idb-keyval';
import { api, ApiHttpError } from '#lib/api.ts';
import { PAGE, type Job, type JobsOutput } from './schema';

const POLL = 30_000;
const KEEP = 24 * 60 * 60_000;

/** An answer that the same request will get again: signed out, no access, no such job. */
const final = (error: Error) => error instanceof ApiHttpError && error.status < 500;

export const isSignedOut = (error: Error | null) =>
  error instanceof ApiHttpError && error.status === 401;

export const newQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: KEEP,
        staleTime: POLL / 2,
        retry: (count, error) => !final(error) && count < 2
      }
    }
  });

export const persister = createAsyncStoragePersister({
  key: 'punctual-queries',
  storage: { getItem: (k) => get<string>(k), setItem: set, removeItem: del }
});

/** Outputs are big and rarely read twice; they are not kept in the browser. */
export const persistOptions = {
  persister,
  maxAge: KEEP,
  buster: version,
  dehydrateOptions: {
    shouldDehydrateQuery: (query: Query) =>
      defaultShouldDehydrateQuery(query) && query.queryKey[0] !== 'output'
  }
};

export const jobsKey = (zone: string) => ['jobs', zone] as const;

export const jobsQuery = (zone: string) =>
  queryOptions({
    queryKey: jobsKey(zone),
    queryFn: ({ signal }) => api.jobs(zone, signal),
    refetchInterval: (query) => (isSignedOut(query.state.error) ? false : POLL)
  });

export const runsQuery = (id: string, bad: boolean, find = '') =>
  infiniteQueryOptions({
    queryKey: ['runs', id, bad ? 'bad' : 'all', find],
    queryFn: ({ pageParam, signal }) => api.runs(id, { bad, before: pageParam, find }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => (page.runs.length < PAGE ? null : page.next),
    refetchInterval: (query) => (query.state.error && final(query.state.error) ? false : POLL)
  });

/** What a job printed in a run. A late check-in can still change it, so it is read again when opened. */
export const outputQuery = (id: string, run: string) =>
  queryOptions({
    queryKey: ['output', id, run],
    queryFn: ({ signal }) => api.output(id, run, signal)
  });

/** Puts a job the server just answered into the list, replacing the old copy. */
export function keepJob(client: Client, zone: string, job: Job) {
  client.setQueryData<JobsOutput>(jobsKey(zone), (old) =>
    old ? { ...old, jobs: [job, ...old.jobs.filter((j) => j.id !== job.id)] } : old
  );
  void client.invalidateQueries({ queryKey: jobsKey(zone) });
  void client.invalidateQueries({ queryKey: ['runs', job.id] });
}

export function dropJob(client: Client, zone: string, id: string) {
  client.setQueryData<JobsOutput>(jobsKey(zone), (old) =>
    old ? { ...old, jobs: old.jobs.filter((j) => j.id !== id) } : old
  );
  client.removeQueries({ queryKey: ['runs', id] });
  client.removeQueries({ queryKey: ['output', id] });
}
