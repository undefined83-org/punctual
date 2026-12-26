---
title: Glossary
description: "The words the product uses."
sidebar:
  order: 4
---

- **Job:** something that should run on a schedule.
- **Check-in:** the web request a job sends when it finishes.
- **Due:** the moment a run is expected.
- **Grace:** the allowed delay after the due moment. Shown on the screen as the alert delay.
- **Slot:** one due moment. Each slot ends in exactly one run.
- **Open slot:** the next slot the product waits for (`next_due_at`).
- **Run:** one check-in, or one slot without a check-in.
- **Extra run:** a check-in that answers no slot, for example a job run by hand.
- **Outcome:** how a run ended: `ok`, `late`, `failed`, `missed` or `unknown`.
- **Status:** the state of a job: `new`, `ok`, `late`, `missed`, `failed` or `paused`.
- **Start signal:** a call to `/start`, so the next run knows how long it took.
- **Key:** the secret part of a check-in address.
