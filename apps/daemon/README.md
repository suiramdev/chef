# Chef daemon

The Chef daemon runs Chef's agents, Git, terminals and data. The desktop app starts its own copy on your computer. You can also run the daemon by itself on a machine you choose, such as a Linux server, a VPS or a Mac that stays on, and later connect Chef clients to it.

This page covers running the daemon by itself as a server, and adding that server to the Chef desktop app.

- [Supported hosts](#supported-hosts)
- [Install](#install)
- [Run](#run)
- [Run it as a service](#run-it-as-a-service)
- [Update](#update)
- [Docker](#docker)
- [Reach it from other machines](#reach-it-from-other-machines)
- [Add it to Chef](#add-it-to-chef)
- [Configuration](#configuration)
- [Build the artifacts](#build-the-artifacts)

## Supported hosts

| Target         | Host                                                                                 |
| -------------- | ------------------------------------------------------------------------------------ |
| `linux-x64`    | Linux on x86-64 with glibc 2.31 or later (Debian 11, Ubuntu 20.04, RHEL 9 and newer) |
| `linux-arm64`  | Linux on ARM64 with glibc 2.31 or later                                              |
| `darwin-arm64` | macOS on Apple silicon                                                               |

The tarball contains its own Node.js runtime, so the host doesn't need Node. The daemon still needs the tools it drives: `git`, at least one coding CLI to run the agents, such as `claude`, `codex` or `opencode` ([the full list](https://docs.usechef.sh/docs/models)), plus `gh` for GitHub pull requests. Install and sign in to them as the user that runs the daemon. `chef-daemon doctor` tells you what is missing.

## Install

Each [release](https://github.com/suiramdev/chef/releases) has a tarball per target, `chef-daemon-<target>.tar.gz`, an install script, `install.sh`, and their checksums in `SHA256SUMS`. You can also [build them](#build-the-artifacts).

Install as the user that will run the daemon, not as root:

```bash
export CHEF_DAEMON_DOWNLOAD_URL=https://github.com/suiramdev/chef/releases/latest/download
curl -fsSL "$CHEF_DAEMON_DOWNLOAD_URL/install.sh" | sh
```

With no argument, the script downloads the tarball for the host from `CHEF_DAEMON_DOWNLOAD_URL`. To install a tarball you have, pass its path or URL: `sh install.sh chef-daemon-linux-x64.tar.gz`. It checks that the tarball matches the host, then:

- unpacks it into `~/.local/share/chef-daemon/versions/<version>/`,
- points `~/.local/share/chef-daemon/current` at that version,
- links `~/.local/bin/chef-daemon` to `current/bin/chef-daemon`.

If `~/.local/bin` isn't on your `PATH`, add it. `CHEF_DAEMON_HOME` and `CHEF_DAEMON_BIN_DIR` change the two locations.

## Run

```bash
chef-daemon serve
```

`serve` is the default command. It runs the daemon in the foreground, logs to stdout, and prints the directories and the listen address it uses. Stop it with Ctrl-C.

On macOS, the daemon shows a Chef icon in the menu bar while it runs, whether the desktop app, a terminal or the service started it. The icon gets a dot when an agent waits for you. Its menu says how many agents are running, and lets you open Chef and restart or quit the daemon. Restarting and quitting stop the agents and terminals that are running, so the menu asks first when there are any. To hide the icon, turn off **Settings > General > Show Chef in the menu bar** in the desktop app that runs this daemon.

| Command                         | What it does                                                                                                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `chef-daemon serve`             | Runs the daemon in the foreground.                                                                                                           |
| `chef-daemon status [--json]`   | Asks the running daemon for its `hello` reply over the local socket: version, environment, listener.                                         |
| `chef-daemon pair [--json]`     | Prints a pairing code and a link that add this server to a Chef app. See [Add it to Chef](#add-it-to-chef).                                  |
| `chef-daemon doctor`            | Checks that a non-interactive login shell finds `git`, `gh` and the agent tools, checks the outbound network, and prints the resolved paths. |
| `chef-daemon install-service`   | Runs the daemon at login or boot. See [Run it as a service](#run-it-as-a-service).                                                           |
| `chef-daemon uninstall-service` | Stops and removes that service. Keeps the data and the environment file.                                                                     |

`serve`, `doctor` and `install-service` take these flags. Each one wins over its environment variable:

| Flag                    | Environment variable | Default                |
| ----------------------- | -------------------- | ---------------------- |
| `--data-dir <path>`     | `CHEF_DATA_DIR`      | `~/.chef`              |
| `--projects-dir <path>` | `CHEF_PROJECTS_DIR`  | `~/.chef/projects`     |
| `--listen <host:port>`  | `CHEF_DAEMON_TCP`    | off: local socket only |

`--env-file <path>` loads `KEY=value` lines before the flags are read; its values win over the inherited environment. `status` and `pair` take `--data-dir` to find the socket, `<data-dir>/daemon.sock`.

Without `--listen` or `CHEF_DAEMON_TCP`, the daemon only answers on its Unix socket, which only your user can open. Remote access is off until you turn it on.

## Run it as a service

```bash
chef-daemon install-service
```

Pass the same `--data-dir`, `--projects-dir` and `--listen` flags as for `serve`; the service runs `chef-daemon serve` with them.

On Linux it writes a systemd user unit, `~/.config/systemd/user/chef-daemon.service`, enables and starts it, and turns on linger with `loginctl enable-linger` so the daemon keeps running after you log out and starts at boot. The unit restarts the daemon when it fails (`Restart=on-failure`), and stopping it stops the terminals and agents it started (`KillMode=control-group`). If your system doesn't let you turn on linger, the command tells you to run `sudo loginctl enable-linger $USER`.

```bash
systemctl --user status chef-daemon
journalctl --user -u chef-daemon -f
```

On macOS it writes a launchd agent, `~/Library/LaunchAgents/dev.chef.daemon.plist`, and loads it. The agent starts at login (`RunAtLoad`), restarts after a crash (`KeepAlive`), and logs to `~/Library/Logs/Chef/daemon.log`.

Both read `~/.config/chef/daemon.env`. `install-service` creates it on first run with the `PATH` of the shell you ran it from, so the service finds the same `git`, `gh` and agent CLIs. Put the daemon's settings there, one `KEY=value` per line, then restart the service:

```bash
systemctl --user restart chef-daemon                       # Linux
launchctl kickstart -k gui/$(id -u)/dev.chef.daemon        # macOS
```

`chef-daemon uninstall-service` stops the service and removes its unit or agent. Your data directory and `daemon.env` stay.

## Update

Run the install command again. It installs the new version next to the current one, moves `current` and the `chef-daemon` link to it, restarts the service if one is installed, and keeps the previous version as a fallback. Older versions are removed.

There is no self-update command. Clients check the daemon's protocol version when they connect: they refuse a daemon with a different major version and warn when it is older than they are.

To go back to the previous version, point `current` at it and restart the service:

```bash
ln -sfn versions/<previous-version> ~/.local/share/chef-daemon/current
```

## Docker

`ghcr.io/suiramdev/chef-daemon` is published with each release for `linux/amd64` and `linux/arm64`, tagged with the version and `latest`. It runs `chef-daemon serve` as the user `chef` (uid 1000), with `git` and `gh` installed. It keeps its state in three volumes:

| Path         | Holds                                                          |
| ------------ | -------------------------------------------------------------- |
| `/data`      | the database, the socket and the secrets key (`CHEF_DATA_DIR`) |
| `/projects`  | cloned projects and worktrees (`CHEF_PROJECTS_DIR`)            |
| `/home/chef` | `HOME`: the `gh` sign-in, Git config and agent CLI settings    |

Inside the container the daemon listens on `0.0.0.0:7420` (`CHEF_DAEMON_TCP`). Publish that port on the host's loopback only, and put a [reverse proxy or Tailscale](#reach-it-from-other-machines) in front of it.

```bash
docker run -d --name chef-daemon --restart unless-stopped \
  -p 127.0.0.1:7420:7420 \
  -v chef-data:/data -v chef-projects:/projects -v chef-home:/home/chef \
  ghcr.io/suiramdev/chef-daemon
```

With Compose:

```yaml
services:
  chef-daemon:
    image: ghcr.io/suiramdev/chef-daemon
    restart: unless-stopped
    ports:
      - "127.0.0.1:7420:7420"
    env_file: daemon.env
    volumes:
      - chef-data:/data
      - chef-projects:/projects
      - chef-home:/home/chef

volumes:
  chef-data:
  chef-projects:
  chef-home:
```

The image has no coding CLI. Install one in the container as the user `chef`, in `/home/chef/.local/bin` for example, so that it stays in the `chef-home` volume with its sign-in.

Docker's restart policy supervises the daemon, so `install-service` isn't used in a container. Sign in to `gh` once with `docker exec -it chef-daemon gh auth login`; the sign-in lives in the `chef-home` volume. Use `docker exec chef-daemon chef-daemon status` and `docker exec chef-daemon chef-daemon doctor` to check it. To update, pull or build the new image and recreate the container; the volumes keep the data.

## Reach it from other machines

The daemon speaks plain HTTP and WebSocket and never terminates TLS. Keep it on loopback, `--listen 127.0.0.1:7420`, and let an overlay network or a reverse proxy terminate TLS in front of it.

**Exposing the daemon's port directly to the internet is not supported.** Don't listen on `0.0.0.0` on a host with a public address, and don't forward the port from your router.

A server has one owner, who pairs devices with it. The daemon knows devices, not people: it has no accounts, sign-in or roles. Pair a device with a short code or a secret link from `chef-daemon pair` on the server (see [Add it to Chef](#add-it-to-chef)), or from the Connections settings of a Chef client that already reaches the daemon. Each paired device gets its own token with the scopes it was granted, `read`, `operate`, `git`, `terminal` or `admin`, and you can revoke it at any time. Every paired device sees every mission on the server.

Scripts can use a static token instead, set in `daemon.env`, at least 32 characters, for example from `openssl rand -hex 32`:

```bash
CHEF_DAEMON_TCP=127.0.0.1:7420
CHEF_DAEMON_TOKEN=<random token>
```

The daemon accepts a browser connection only from its own origin, that is a page whose `Origin` is `http://` or `https://` plus the `Host` the request reached, or from an origin listed in `CHEF_DAEMON_ALLOWED_ORIGINS`. List the public URL there whenever the proxy doesn't pass the original `Host` through, and for any web client served from another origin:

```bash
CHEF_DAEMON_ALLOWED_ORIGINS=https://chef.example.com,https://chef-host.tailnet-name.ts.net
```

Clients without an `Origin` header, like the desktop app, aren't affected.

### Tailscale serve

[Tailscale serve](https://tailscale.com/kb/1312/serve) gives the daemon an HTTPS address that only devices on your tailnet can reach, with a certificate Tailscale manages:

```bash
chef-daemon install-service --listen 127.0.0.1:7420
tailscale serve --bg 7420
tailscale serve status
```

Clients connect to `https://<machine>.<tailnet>.ts.net`. Add that URL to `CHEF_DAEMON_ALLOWED_ORIGINS`. NetBird works the same way with its own reverse proxy, or by listening on the NetBird address.

### Reverse proxy

On a public host, put Caddy or nginx in front of the daemon. They obtain the certificate and forward HTTP and WebSocket to the loopback port.

Caddy:

```caddy
chef.example.com {
	reverse_proxy 127.0.0.1:7420
}
```

nginx:

```nginx
server {
    listen 443 ssl;
    server_name chef.example.com;
    ssl_certificate     /etc/letsencrypt/live/chef.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/chef.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:7420;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 1h;
        client_max_body_size 32m;
    }
}
```

Then set `CHEF_DAEMON_ALLOWED_ORIGINS=https://chef.example.com`.

## Add it to Chef

On the server, with the daemon running and listening (`--listen` or `CHEF_DAEMON_TCP`), run:

```bash
chef-daemon pair
```

It prints a pairing code, like `7KQM-4XPD`, a `chef://pair` link and the address it advertises. `--url https://chef.example.com` puts the address the app reaches, such as the proxy's, in the link. The command talks to the daemon over its local socket, so only someone logged in to the server as its user can run it. The code works once and expires after a few minutes.

In the desktop app, open **Settings > Connections > Add server** and paste the link, or type the code and the server's address. Check the details the server answers with, then add it. The app pairs as a device of the server and keeps the device token encrypted with the operating system's keychain. The server's missions then appear in the sidebar next to This computer's. Removing the server in the app forgets the token on that computer; remove the device from the server to cut its access.

## Configuration

Set these in the environment, or in `~/.config/chef/daemon.env` for the service and in the `env_file` for Docker.

| Variable                      | Meaning                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `CHEF_DATA_DIR`               | Data directory: database, socket, lock and secrets key. Default `~/.chef`.                                   |
| `CHEF_PROJECTS_DIR`           | Where projects are cloned. Default `~/.chef/projects`.                                                       |
| `CHEF_DAEMON_TCP`             | `host:port` of the HTTP and WebSocket listener for remote clients. Off by default.                           |
| `CHEF_DAEMON_TOKEN`           | Static bearer token for remote clients, at least 32 characters.                                              |
| `CHEF_DAEMON_TOKEN_SCOPES`    | Comma-separated scopes of that token: `read`, `operate`, `git`, `terminal`, `admin`. Default `read,operate`. |
| `CHEF_DAEMON_ALLOWED_ORIGINS` | Comma-separated browser origins allowed besides the daemon's own.                                            |
| `CHEF_CLAUDE_PATH`            | Path of the `claude` command. By default, Chef looks for it on the `PATH` and in the usual install folders.  |
| `CHEF_CODEX_PATH`             | The same for `codex`.                                                                                        |
| `CHEF_OPENCODE_PATH`          | The same for `opencode`.                                                                                     |
| `CHEF_ANTIGRAVITY_PATH`       | The same for `agy`.                                                                                          |
| `CHEF_<AGENT>_PATH`           | The same for any other agent, by its id: `CHEF_COPILOT_PATH`, `CHEF_PI_PATH` and so on.                      |
| `CHEF_AGENTS`                 | Comma-separated ids of the agents Chef may run. By default, every one it finds.                              |

## Build the artifacts

From the repository root, after `bun install`:

```bash
bun run package:daemon         # tarball for this machine: darwin-arm64, linux-x64 or linux-arm64
bun run package:daemon:linux   # linux-x64 and linux-arm64 tarballs, built in Docker
bun run docker:daemon          # the Docker image for this machine's architecture, tagged chef-daemon
```

Tarballs land in `apps/daemon/out/`, each with a `.sha256` file. `package:daemon` bundles the Node.js release that runs the build, downloaded from nodejs.org and checked against its `SHASUMS256.txt`, so the native modules match its ABI; use Node 22.19 or later. It packages the native modules of the machine it runs on, so it builds only that machine's target; `package:daemon:linux` builds the Linux targets in Debian 11 containers instead, which is also where the glibc 2.31 floor comes from. Building `linux-x64` on an ARM machine, or the reverse, needs Docker's QEMU emulation and takes several minutes.

To build the image for both Linux architectures, push it to a registry of your choice:

```bash
docker buildx build -f apps/daemon/Dockerfile --platform linux/amd64,linux/arm64 -t <registry>/chef-daemon --push .
```
