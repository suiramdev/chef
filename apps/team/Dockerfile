# syntax=docker/dockerfile:1.7
# Chef team host image and Linux tarballs. Build from the repository root:
#   docker buildx build -f apps/team/Dockerfile -t chef-team .
#   docker buildx build -f apps/team/Dockerfile --target tarball --output apps/team/out .
# The builder uses Debian bullseye so the tarball's native module needs only glibc 2.31.
ARG NODE_VERSION=24.14.0
ARG BUN_VERSION=1.4.4

FROM node:${NODE_VERSION}-bullseye AS build
ARG BUN_VERSION
ARG CHEF_TEAM_BUILD_VERSION=
RUN npm install --global "bun@${BUN_VERSION}"
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --filter @chef/team
RUN CHEF_TEAM_BUILD_VERSION="${CHEF_TEAM_BUILD_VERSION}" bun run --cwd apps/team package \
  && mkdir /dist \
  && cp apps/team/out/chef-team-*.tar.gz apps/team/out/chef-team-*.tar.gz.sha256 /dist/

FROM scratch AS tarball
COPY --from=build /dist/ /

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --home-dir /home/chef --shell /bin/bash --uid 1000 chef \
  && install -d -o chef -g chef -m 0700 /data
RUN --mount=from=build,source=/dist,target=/dist \
  --mount=source=apps/team/install.sh,target=/install.sh \
  CHEF_TEAM_HOME=/opt/chef-team CHEF_TEAM_BIN_DIR=/usr/local/bin sh /install.sh /dist/chef-team-*.tar.gz
USER chef
ENV HOME=/home/chef \
  CHEF_TEAM_DATA_DIR=/data \
  CHEF_TEAM_LISTEN=0.0.0.0:7430
WORKDIR /home/chef
VOLUME ["/data"]
EXPOSE 7430
ENTRYPOINT ["tini", "--", "chef-team"]
CMD ["serve"]
