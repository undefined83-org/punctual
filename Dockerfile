# syntax=docker/dockerfile:1.7

# Stage 1: build the SvelteKit app (adapter-node → build/) and assemble the
# runtime tree in /out; scripts/migrate.ts runs from source, so
# the server modules it imports go along.
# One RUN on purpose: on the CI disks every step after the install took one to
# four minutes. The runtime packages are a second, small install instead of a
# prune, because deleting the dev packages was slower still. Only /out is
# copied on, so /work needs no clean-up. The chmod is for a checkout made with a
# strict umask: the runtime user could not read its files.
# Trixie: bookworm's zlib1g carries CRITICAL CVE-2023-45853 with no Debian fix
# (#6).
ARG NODE_IMAGE=node:22-trixie-slim@sha256:8aab0e10f343ab58893adc2250a47ec2bd1d3bf0d255e2d971a3045abbaea4e1

FROM ${NODE_IMAGE} AS app
RUN --mount=type=bind,target=/src \
    --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    mkdir -p /work /out/app/src/lib /out/app/db && cd /src && \
    cp -a package.json pnpm-lock.yaml pnpm-workspace.yaml vendor \
      tsconfig.json vite.config.ts src static project.inlang messages /work/ && \
    cp -a package.json pnpm-lock.yaml pnpm-workspace.yaml vendor server.js scripts LICENSE THIRD_PARTY_NOTICES.md /out/app/ && \
    cp -a db/migrations /out/app/db/migrations && \
    cp -a src/lib/server /out/app/src/lib/server && \
    rm -f /out/app/src/lib/server/*.test.ts && \
    chmod -R a+rX /work /out/app && \
    corepack enable && cd /work && \
    pnpm config set store-dir /pnpm/store && \
    pnpm install --frozen-lockfile && \
    pnpm build && mv build /out/app/build && \
    cd /out/app && pnpm install --prod --frozen-lockfile --ignore-scripts && \
    rm -rf pnpm-lock.yaml pnpm-workspace.yaml vendor

# Stage 2: distroless Debian 13 runtime with no shell, package manager, npm or
# the slim OS packages that carry unfixed scanner findings (#6).
FROM gcr.io/distroless/nodejs22-debian13:nonroot@sha256:985b7a195968208e02e7af9713e0941b395b71a0cc861f218991076a73a28533 AS runtime
ENV PATH=/nodejs/bin:/usr/local/bin:/usr/bin:/bin NODE_ENV=production
WORKDIR /app
COPY --from=app /out/app/ /app/
USER 1000:1000

# The build fails unless the migration script loads its modules on this runtime:
# with a wrong command it prints its usage and exits with 2.
FROM runtime AS smoke
ENV PUNCTUAL_DATABASE_URL=postgres://unused
RUN ["node", "-e", "const r = require('node:child_process').spawnSync('node', ['scripts/migrate.ts', 'check'], { encoding: 'utf8' }); if (r.status !== 2) throw new Error(r.stderr); require('node:fs').writeFileSync('/tmp/smoke-ok', 'ok');"]

FROM runtime
COPY --from=smoke /tmp/smoke-ok /tmp/smoke-ok
ARG REVISION=unknown
ENV REVISION=$REVISION \
    PUNCTUAL_LISTEN_ADDR=:8080 \
    PUNCTUAL_MIGRATIONS_PATH=/app/db/migrations
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/nodejs/bin/node"]
CMD ["server.js"]
