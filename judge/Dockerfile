# Build from the repository root:
# docker build -f judge/Dockerfile -t yato/judge .

ARG DEBIAN_IMAGE=docker.io/library/debian:trixie
FROM ${DEBIAN_IMAGE} AS base
RUN sed -i 's|http://deb.debian.org/debian$|http://opensource.nchc.org.tw/debian|' \
  /etc/apt/sources.list.d/debian.sources \
  && echo 'Acquire::Retries "5";' > /etc/apt/apt.conf.d/80-retries

FROM base AS build
RUN apt update && DEBIAN_FRONTEND=noninteractive apt install -y -q --no-install-recommends \
  ca-certificates cmake g++ make git pkg-config libssl-dev \
  bison flex protobuf-compiler libprotobuf-dev libnl-route-3-dev
COPY judge/scripts/install-nsjail.sh /tmp/install-nsjail.sh
RUN --mount=type=secret,id=ca \
  if [ -s /run/secrets/ca ]; then cp /run/secrets/ca /usr/local/share/ca-certificates/build-ca.crt && update-ca-certificates; fi && \
  PREFIX=/opt/nsjail /tmp/install-nsjail.sh
WORKDIR /src
COPY judge/CMakeLists.txt judge/
COPY judge/src judge/src
COPY judge/tests judge/tests
RUN cmake -S judge -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j"$(nproc)"

FROM base AS exec
# On Debian 13: GCC 14, Clang 19 with libc++, Python 3.13.
RUN apt update && DEBIAN_FRONTEND=noninteractive apt install -y -q --no-install-recommends \
  gcc g++ libc6-dev clang libc++-dev libc++abi-dev python3 \
  libprotobuf32t64 libnl-route-3-200 libssl3t64 ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN groupadd --system --gid 10001 judge \
  && useradd --system --uid 10001 --gid 10001 --create-home --home-dir /home/judge --shell /usr/sbin/nologin judge \
  && mkdir -p /var/lib/yato-judge /usr/local/share/yato-judge \
  && chown judge:judge /var/lib/yato-judge
COPY --from=build /opt/nsjail/bin/nsjail /usr/local/bin/nsjail
COPY --from=build /src/build/yato-judge /usr/local/bin/yato-judge
COPY --from=build /src/build/judge_tests /usr/local/bin/judge-selftest
COPY --from=build /src/build/testlib.h /usr/local/share/yato-judge/testlib.h
ENV YATO_TESTLIB=/usr/local/share/yato-judge/testlib.h
ENV YATO_API_URL=http://api:3001
COPY --chmod=0755 judge/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
VOLUME /var/lib/yato-judge
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["yato-judge"]
