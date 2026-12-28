# Ducter's container image (design/box.md): the image is the program, /data is everything that is yours.
#
# The binary is the release's own, never built here: the `bundle` context holds amd64/ducter and
# arm64/ducter. scripts/ci/image.sh lays it out and builds (release.yml, ci.yml).
FROM debian:13-slim
ARG TARGETARCH
ARG VERSION=0.0.0
ARG REVISION=

# What a task, an agent's own installer and the document check need. pipx is how Nowledge Mem's
# command line installs. No AI agent is here: those are the person's, installed into /data.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      tini ca-certificates curl git openssh-client procps lsof tzdata \
      poppler-utils fonts-noto-cjk pipx \
 && rm -rf /var/lib/apt/lists/*

# ssh refuses a user id the system has no name for, and looks for ~/.ssh where /etc/passwd says home
# is. Ducter runs as whoever owns /data, so every ordinary id is `ducter`, at home in /data: nothing
# to write at a start, with `user:` set or a read-only system too.
RUN awk -F: '{ print; seen[$3] = 1 } END { \
      line = "ducter:x:%d:%d:Ducter:/data:/bin/bash\n"; printf line, 1000, 1000; seen[1000] = 1; \
      for (i = 1; i < 65534; i++) if (!(i in seen)) printf line, i, i }' /etc/passwd >/tmp/passwd \
 && cat /tmp/passwd >/etc/passwd && rm /tmp/passwd \
 && mkdir /data && echo "$VERSION" >/etc/ducter-image

COPY --from=bundle --chmod=755 ${TARGETARCH}/ducter /usr/local/lib/ducter/ducter
COPY --chmod=755 ducter.sh /usr/local/bin/ducter

ENV HOME=/data USER=ducter SHELL=/bin/bash LANG=C.UTF-8 \
    PATH=/data/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin \
    DUCTER_HOST=0.0.0.0 DUCTER_PORT=7777
WORKDIR /data
EXPOSE 7777
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s \
  CMD curl -fsS "http://127.0.0.1:$DUCTER_PORT/health" >/dev/null || exit 1
ENTRYPOINT ["tini", "--", "/usr/local/bin/ducter"]
CMD ["up", "--headless"]

LABEL org.opencontainers.image.title="Ducter" \
      org.opencontainers.image.description="An open-source personal AI on your own computers" \
      org.opencontainers.image.url="https://ducter.ai" \
      org.opencontainers.image.documentation="https://ducter.ai/docs/install" \
      org.opencontainers.image.source="https://github.com/wey-gu/ducter" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$REVISION"
