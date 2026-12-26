// SPDX-License-Identifier: AGPL-3.0-or-later

// The current time for "3 hr ago" and "Today", moved on twice a minute.

let now = $state(new Date());

export const clock = {
  get now() {
    return now;
  }
};

/** Keeps the clock moving until the returned function is called. */
export function startClock(): () => void {
  const timer = setInterval(() => (now = new Date()), 30_000);
  return () => clearInterval(timer);
}
