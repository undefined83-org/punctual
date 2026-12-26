// SPDX-License-Identifier: AGPL-3.0-or-later
// See https://svelte.dev/docs/kit/types#app.d.ts

declare global {
  namespace App {
    interface Locals {
      /** Echoed in X-Request-Id and in error bodies. */
      requestId: string;
    }
  }
}

export {};
