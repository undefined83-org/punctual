---
title: Show a job on a status page
description: "Let your status page or uptime monitor follow a job, such as the nightly backup."
sidebar:
  order: 2
---

Some jobs matter to more people than you: the nightly backup, the import, the billing run. Every
job has a [health address](/reference/health-address/) that a status page can check like a website.

1. Open the job. Under **Show it on a status page**, copy the address. It looks like
   `https://jobs.example.com/health/<job id>`.
2. In your status page, add a check of the kind "website" or "HTTP" with this address. Any tool that
   treats `503` as down works, and it needs no password or token of yours.
3. Check it once a minute or less often.

The component goes down when the job failed, or did not run within its grace, and comes back
with the next good run. A paused or new job counts as fine.

The status page must be able to reach the address. If your Punctual is only on a private network,
the status page has to be in it too, or you let only `/health/` through your proxy.
