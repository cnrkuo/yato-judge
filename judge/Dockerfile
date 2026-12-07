FROM docker.io/library/debian:trixie-20261123@sha256:3cda3ca472ce45507a5109c6a3907093e24d9ae67d55954c9a07a45665dafba2 AS base
RUN sed -i 's|http://deb.debian.org/debian$|http://opensource.nchc.org.tw/debian|' \
  /etc/apt/sources.list.d/debian.sources \
  && echo 'Acquire::Retries "5";' > /etc/apt/apt.conf.d/80-retries

FROM base AS build
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends \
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
ARG JUDGE_COVERAGE=OFF
RUN cmake -S judge -B build -DCMAKE_BUILD_TYPE=Release -DJUDGE_COVERAGE="$JUDGE_COVERAGE" \
  && cmake --build build -j"$(nproc)"

FROM base AS exec
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends \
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

# judge/scripts/coverage.sh builds this with JUDGE_COVERAGE=ON: the self-test
# writes its .gcda counts next to the build's .gcno files, for gcovr, which
# also reads the headers the judge was built with.
FROM exec AS coverage
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends gcovr libssl-dev \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=judge:judge /src /src

# The default target: the release image.
FROM exec
