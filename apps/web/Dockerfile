FROM ghcr.io/pnpm/pnpm:12.30.1@sha256:3124aecab7198bf53e203bad0cb9bb21e07840bffaad6482737bc7ec28c4a448 AS build
ENV PNPM_HOME=/pnpm CI=true
WORKDIR /src
COPY package.json ./
COPY pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contract/package.json packages/contract/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=yato-pnpm,target=/pnpm/store --mount=type=secret,id=ca \
  if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && \
  pnpm install --frozen-lockfile --filter '@yato/web...'
COPY packages/contract/tsconfig.json packages/contract/
COPY packages/contract/src packages/contract/src
COPY apps/web/tsconfig.json apps/web/react-router.config.ts apps/web/vite.config.ts apps/web/uno.config.ts apps/web/paraglide.options.ts apps/web/
COPY apps/web/app apps/web/app
COPY apps/web/public apps/web/public
COPY apps/web/project.inlang/settings.json apps/web/project.inlang/settings.json
COPY apps/web/messages apps/web/messages
RUN pnpm --filter @yato/contract run build && pnpm --filter @yato/web run build
RUN --mount=type=cache,id=yato-pnpm,target=/pnpm/store --mount=type=secret,id=ca \
  if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi && \
  pnpm --filter @yato/web deploy --prod --legacy /out && rm -rf /out/app /out/public

FROM gcr.io/distroless/nodejs26-debian13:nonroot-amd64@sha256:19ae39dc0e10e18958f5f2ad69e469368a4dea0bebe8f2db5f9643dcac0157d7
# What the footer shows (see app/lib/build-info.server.ts); docker/prod.sh passes them.
ARG YATO_VERSION=0.0.0
ARG YATO_COMMIT=
ENV NODE_ENV=production PORT=3000 YATO_VERSION=${YATO_VERSION} YATO_COMMIT=${YATO_COMMIT}
WORKDIR /app
COPY --from=build /out ./
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["build/server/index.js"]
