FROM docker.io/library/debian:sid-20261123@sha256:06889db0e48042b40d026b4505858812e4cb29f5cf7822189bb5be6522b4bee0 AS base
# sid changes daily: installing from a dated snapshot keeps the compilers and
# interpreters the same in every build. Change the date to upgrade them.
ARG DEBIAN_SNAPSHOT=20261215T000000Z
# A snapshot's Release file is past its Valid-Until, and snapshot.debian.org
# mixes up pipelined responses.
RUN sed -i -e "s|^URIs: .*|URIs: http://snapshot.debian.org/archive/debian/$DEBIAN_SNAPSHOT|" \
  -e '/^URIs: /a Check-Valid-Until: no' /etc/apt/sources.list.d/debian.sources \
  && printf '%s\n' 'Acquire::Retries "5";' 'Acquire::http::Pipeline-Depth "0";' > /etc/apt/apt.conf.d/80-snapshot

# nsjail and testlib.h, fetched by pinned commit.
FROM base AS fetch
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends \
  ca-certificates curl g++ make git pkg-config bison flex protobuf-compiler libprotobuf-dev libnl-route-3-dev
COPY judge/scripts/install-nsjail.sh /tmp/install-nsjail.sh
# renovate: datasource=github-tags depName=MikeMirzayanov/testlib tag=0.9.41
ARG TESTLIB_COMMIT=68f9f300b6abebec82d2a68d8ca04394f2664fb6
RUN --mount=type=secret,id=ca \
  if [ -s /run/secrets/ca ]; then cp /run/secrets/ca /usr/local/share/ca-certificates/build-ca.crt && update-ca-certificates; fi && \
  PREFIX=/opt/nsjail /tmp/install-nsjail.sh && \
  curl -fsSL --retry 5 -o /opt/testlib.h \
    "https://raw.githubusercontent.com/MikeMirzayanov/testlib/$TESTLIB_COMMIT/testlib.h"

# The daemon, the in-jail init (static: it needs nothing from the jail's
# /usr) and the integration tests, which judge-selftest runs in the image.
FROM docker.io/library/golang:1.27.5-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS build
ENV CGO_ENABLED=0 GOTOOLCHAIN=local GOFLAGS=-trimpath
WORKDIR /src/judge
COPY judge/go.mod ./
COPY judge/cmd cmd
COPY judge/internal internal
COPY judge/init init
RUN go build -o /out/yato-judge ./cmd/yato-judge \
  && gcc -static -O2 -Wall -Wextra -Werror -o /out/yato-init init/yato-init.c \
  && for package in cmd/yato-judge internal/cgroup internal/runner internal/sandbox; do \
    go test -c -o "/out/tests/${package##*/}.test" "./$package" || exit 1; done

FROM base AS exec
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends \
  gcc g++ libc6-dev clang libc++-dev libc++abi-dev python3 pypy3 \
  openjdk-21-jdk-headless openjdk-25-jdk-headless \
  libprotobuf32t64 libnl-route-3-200 ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# Debian links the JDKs' conf files into /etc, which a jail does not see.
RUN for version in 21 25; do \
    find "/usr/lib/jvm/java-$version-openjdk-amd64/conf" -type l -exec sh -c \
      'for link; do cp --remove-destination "$(readlink -f "$link")" "$link"; done' sh {} +; \
  done
RUN groupadd --system --gid 10001 judge \
  && useradd --system --uid 10001 --gid 10001 --create-home --home-dir /home/judge --shell /usr/sbin/nologin judge \
  && mkdir -p /var/lib/yato-judge /usr/local/share/yato-judge \
  && chown judge:judge /var/lib/yato-judge
COPY --from=fetch /opt/nsjail/bin/nsjail /usr/local/bin/nsjail
COPY --from=fetch /opt/testlib.h /usr/local/share/yato-judge/testlib.h
COPY --from=build /out/yato-judge /usr/local/bin/yato-judge
COPY --from=build /out/yato-init /usr/local/libexec/yato-judge/yato-init
COPY --from=build /out/tests /usr/local/libexec/yato-judge/tests
COPY --chmod=0755 judge/scripts/judge-selftest.sh /usr/local/bin/judge-selftest
ENV YATO_TESTLIB=/usr/local/share/yato-judge/testlib.h
ENV YATO_API_URL=http://api:3001
COPY --chmod=0755 judge/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
VOLUME /var/lib/yato-judge
# The daemon writes this file when its sandbox and toolchains passed their
# self-tests. On a slow machine those take a while.
ENV YATO_READY_FILE=/tmp/yato-judge.ready
HEALTHCHECK --interval=5s --timeout=3s --start-period=120s --retries=3 CMD test -e "$YATO_READY_FILE"
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["yato-judge"]

# judge/scripts/coverage.sh runs every test here, unit and integration, with
# the Go toolchain and the module's source, as the judge's uid.
FROM exec AS coverage
COPY --from=build /usr/local/go /usr/local/go
ENV PATH=/usr/local/go/bin:$PATH GOCACHE=/tmp/go-cache GOTOOLCHAIN=local CGO_ENABLED=0 GOFLAGS=-buildvcs=false
COPY --from=build /src/judge /src/judge
COPY judge/config.example.json /src/judge/

# The default target: the release image.
FROM exec
