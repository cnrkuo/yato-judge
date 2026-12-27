FROM ghcr.io/pnpm/pnpm:12.31.0@sha256:e995993dd0438c025b50b4aa23206755956c391793a3ee3ad84afe34e843a881
# The image has pnpm but no Node: `pnpm install` puts the one that package.json's
# devEngines asks for in node_modules/.bin, where the API's health check finds it.
ENV PATH=/workspace/node_modules/.bin:$PATH CI=true \
  npm_config_store_dir=/workspace/node_modules/.pnpm-store
ENV NODE_EXTRA_CA_CERTS=/etc/yato-dev/extra-ca.pem
RUN --mount=type=secret,id=ca \
  mkdir -p /etc/yato-dev && cat /run/secrets/ca > /etc/yato-dev/extra-ca.pem 2>/dev/null || :
# apps/web/scripts/unpack-cppreference.ts, which `pnpm dev` runs, needs xz.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends xz-utils && \
  rm -rf /var/lib/apt/lists/*
# 1000 is the uid compose.yaml runs as by default.
RUN mkdir -p /workspace/node_modules /workspace/packages/contract/node_modules \
  /workspace/apps/api/node_modules /workspace/apps/web/node_modules && \
  chown -R 1000:1000 /workspace
WORKDIR /workspace
