---
title: Sign-in
description: "Who can use the screen and the API, and how the check-in address is protected."
sidebar:
  order: 7
---

## Screen and API

The screen and the REST API are for one signed-in admin. Sign-in uses OpenID Connect,
set with the `PUNCTUAL_OIDC_*` settings. Without a valid session the API answers `401`.
Requests that change data also pass a CSRF check.

## Check-in address

The check-in address needs no sign-in, so that any job can call it. The **key** in the
address is the secret. It is 22 characters made from 16 random bytes and never appears in
logs. Treat it like a password; anyone who knows it can check in for the job.
