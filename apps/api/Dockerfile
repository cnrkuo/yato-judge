FROM ghcr.io/pnpm/pnpm:12.30.1@sha256:3124aecab7198bf53e203bad0cb9bb21e07840bffaad6482737bc7ec28c4a448 AS build
ENV PNPM_HOME=/pnpm CI=true
WORKDIR /src
COPY package.json ./
COPY pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contract/package.json packages/contract/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=yato-pnpm,target=/pnpm/store --mount=type=secret,id=ca \
  if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && \
  pnpm install --frozen-lockfile --filter '@yato/api...'
COPY packages/contract/tsconfig.json packages/contract/
COPY packages/contract/src packages/contract/src
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/
COPY apps/api/src apps/api/src
COPY apps/api/migrations apps/api/migrations
RUN pnpm --filter '@yato/api...' run build
RUN --mount=type=cache,id=yato-pnpm,target=/pnpm/store --mount=type=secret,id=ca \
  if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && \
  pnpm --filter @yato/api deploy --prod --legacy /out && rm -rf /out/src && \
  mkdir -p /data

FROM gcr.io/distroless/nodejs26-debian13:nonroot-amd64@sha256:dec06edd845b7013cf2ac27e1cce712c60462b2461e78be97f3f620fd3bfb0b7
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 DATA_DIR=/var/lib/yato/data
WORKDIR /app
COPY --from=build /out ./
COPY --from=build --chown=nonroot:nonroot /data /var/lib/yato/data
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3001/auth/me',{method:'POST'}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["dist/main.js"]
