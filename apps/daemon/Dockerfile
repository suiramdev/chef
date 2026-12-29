# syntax=docker/dockerfile:1.7
# Chef daemon image and Linux tarballs. Build from the repository root:
#   docker buildx build -f apps/daemon/Dockerfile -t chef-daemon .
#   docker buildx build -f apps/daemon/Dockerfile --target tarball --output apps/daemon/out .
# The builder uses Debian bullseye so the tarball's native modules need only glibc 2.31.
ARG NODE_VERSION=24.14.0
ARG BUN_VERSION=1.4.4

FROM node:${NODE_VERSION}-bullseye AS build
ARG BUN_VERSION
ARG CHEF_DAEMON_BUILD_VERSION=
RUN npm install --global "bun@${BUN_VERSION}"
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --filter @chef/daemon --filter @usechef/plugin-sdk --filter @chef/ui
RUN CHEF_DAEMON_BUILD_VERSION="${CHEF_DAEMON_BUILD_VERSION}" bun run --cwd apps/daemon package \
  && mkdir /dist \
  && cp apps/daemon/out/chef-daemon-*.tar.gz apps/daemon/out/chef-daemon-*.tar.gz.sha256 /dist/

FROM scratch AS tarball
COPY --from=build /dist/ /

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl git gnupg openssh-client tini \
  && install -d -m 0755 /etc/apt/keyrings \
  && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
  && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    > /etc/apt/sources.list.d/github-cli.list \
  && apt-get update \
  && apt-get install --yes --no-install-recommends gh \
  && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --home-dir /home/chef --shell /bin/bash --uid 1000 chef \
  && install -d -o chef -g chef -m 0700 /data /projects
RUN --mount=from=build,source=/dist,target=/dist \
  --mount=source=apps/daemon/install.sh,target=/install.sh \
  CHEF_DAEMON_HOME=/opt/chef-daemon CHEF_DAEMON_BIN_DIR=/usr/local/bin sh /install.sh /dist/chef-daemon-*.tar.gz
USER chef
ENV HOME=/home/chef \
  CHEF_DATA_DIR=/data \
  CHEF_PROJECTS_DIR=/projects \
  CHEF_DAEMON_TCP=0.0.0.0:7420 \
  CHEF_DAEMON_MANAGED=1
WORKDIR /home/chef
VOLUME ["/data", "/projects", "/home/chef"]
EXPOSE 7420
ENTRYPOINT ["tini", "--", "chef-daemon"]
CMD ["serve"]
