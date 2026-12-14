FROM ghcr.io/pnpm/pnpm:12.28.0@sha256:197e2c8e9860be69d4ce0f7dd1bc856673f1fa5419da3df474049daf2d74d024 AS build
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

FROM gcr.io/distroless/nodejs26-debian13:nonroot-amd64@sha256:16c7da8df866907a5b5627e545ef57228927dcc921dbdd905c8df9ab3889d9a2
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
