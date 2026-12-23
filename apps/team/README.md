# Chef team host

The team host, `chef-team`, holds a team: the people who share access to missions, their roles and their invites. You run it yourself, on a machine you choose. It is a different program from the [Chef daemon](../daemon/README.md), which is the server that missions run on. You can run both on the same machine, or either one alone.

The team host never sees missions, devices or servers, and no mission traffic goes through it. It signs short-lived **member tokens**, and a server linked to the team checks them by itself.

- [Install](#install)
- [Run](#run)
- [Set up the team](#set-up-the-team)
- [Run it as a service](#run-it-as-a-service)
- [Docker](#docker)
- [Reach it from other machines](#reach-it-from-other-machines)
- [GitHub sign-in](#github-sign-in)
- [Back up and update](#back-up-and-update)
- [Configuration](#configuration)
- [Build the artifacts](#build-the-artifacts)

## Install

The team host runs on Linux x64 and ARM64 with glibc 2.31 or later, and on macOS on Apple silicon. Each target has a tarball, `chef-team-<version>-<target>.tar.gz`, which contains its own Node.js, and an install script. Where they are downloaded from isn't decided yet while the repository is private, so [build them](#build-the-artifacts) and copy them to the host.

Install as the user that will run the team host, not as root:

```bash
sh install.sh chef-team-<version>-linux-x64.tar.gz
```

It unpacks into `~/.local/share/chef-team` and links `~/.local/bin/chef-team`. `CHEF_TEAM_HOME` and `CHEF_TEAM_BIN_DIR` change the two locations.

## Run

```bash
chef-team serve --url https://team.example.com
```

| Command                | What it does                                                                      |
| ---------------------- | --------------------------------------------------------------------------------- |
| `chef-team serve`      | Runs the team host in the foreground. This is the default command.                |
| `chef-team setup-code` | Prints a new setup code while nobody has joined. The previous code stops working. |

## Set up the team

While the team has no member, `serve` prints a **setup code** each time it starts. In Chef, open **Settings > Team > Join a team**, and enter the team host's address and this code. You name the team and become its first admin. The code works once.

Everyone else joins with an invite from an admin. An invite is for one email, works once, and expires after 7 days.

Removing a member ends their sign-in at once. Servers linked to the team may still accept a token the member already has, for up to 15 minutes.

## Run it as a service

On Linux, save this as `~/.config/systemd/user/chef-team.service`:

```ini
[Unit]
Description=Chef team host

[Service]
ExecStart=%h/.local/bin/chef-team serve --env-file %h/.config/chef/team.env
Restart=on-failure

[Install]
WantedBy=default.target
```

Put the [settings](#configuration) in `~/.config/chef/team.env`, one `KEY=value` per line, readable only by you. Then start it, and keep it running after you log out:

```bash
systemctl --user enable --now chef-team
loginctl enable-linger
journalctl --user -u chef-team
```

The setup code is in that log.

## Docker

The image runs `chef-team serve` as the user `chef` (uid 1000) and keeps its data in the `/data` volume. It listens on port 7430 inside the container. Publish the port on the host's loopback only, and put a [reverse proxy](#reach-it-from-other-machines) in front of it.

```yaml
services:
  chef-team:
    image: chef-team
    restart: unless-stopped
    ports:
      - "127.0.0.1:7430:7430"
    environment:
      CHEF_TEAM_URL: https://team.example.com
      CHEF_TEAM_TRUST_PROXY: "1"
    volumes:
      - chef-team:/data

volumes:
  chef-team:
```

`docker logs` shows the setup code, and `docker exec <container> chef-team setup-code` prints a new one.

## Reach it from other machines

The team host speaks plain HTTP and never terminates TLS. Keep it on loopback and let [Tailscale serve](https://tailscale.com/kb/1312/serve) or a reverse proxy terminate TLS in front of it. Chef refuses a plain `http` address, except on the same computer or a private overlay network.

```caddy
team.example.com {
	reverse_proxy 127.0.0.1:7430
}
```

The team host limits failed attempts per address, which it reads from the last entry of `X-Forwarded-For` when the proxy runs on the same machine. Caddy and Tailscale serve set that header. With nginx, add `proxy_set_header X-Forwarded-For $remote_addr;`.

When the proxy reaches the team host from another address, as it does with Docker, set `CHEF_TEAM_TRUST_PROXY=1`. Set it only when nothing but the proxy can reach the port, because anyone else could then forge their address.

## GitHub sign-in

People sign in with an email and a password. To also offer GitHub, [register an OAuth app](https://github.com/settings/developers) of your own:

1. Set **Homepage URL** to the team host's address.
2. Set **Authorization callback URL** to that address followed by `/v1/github/callback`, for example `https://team.example.com/v1/github/callback`.
3. Generate a client secret.

Then set these and restart the team host. It refuses to start when only some of them are set.

```bash
CHEF_TEAM_URL=https://team.example.com
CHEF_TEAM_GITHUB_CLIENT_ID=<client id>
CHEF_TEAM_GITHUB_CLIENT_SECRET=<client secret>
```

For GitHub Enterprise Server, also set `CHEF_TEAM_GITHUB_URL` to its address.

A GitHub account doesn't admit anyone by itself. Joining with GitHub needs an invite, and the invited email must be one of the account's verified emails. A member who joined with a password uses GitHub only after connecting it while signed in. The team host asks GitHub for the account's emails (`user:email`), reads them once, and doesn't keep the access token.

## Back up and update

Everything is in the data directory: `team.sqlite`, which holds the people, and `signing-key.pem`, the private key member tokens are signed with. Back up both, and keep the key secret: whoever has it can sign in to linked servers as any member. If the key is lost, the team host refuses to start, because linked servers accept no other key.

To update, run the install script again with the new tarball, or recreate the container with a new image. The script restarts the service if one is installed.

## Configuration

Flags win over `--env-file`, which wins over the environment.

| Variable                         | Flag         | Meaning                                                                                      |
| -------------------------------- | ------------ | -------------------------------------------------------------------------------------------- |
| `CHEF_TEAM_DATA_DIR`             | `--data-dir` | Data directory. Default `~/.chef-team`.                                                      |
| `CHEF_TEAM_LISTEN`               | `--listen`   | `host:port` to listen on. Default `127.0.0.1:7430`.                                          |
| `CHEF_TEAM_URL`                  | `--url`      | Address people reach the team host at. Needed for GitHub.                                    |
| `CHEF_TEAM_TRUST_PROXY`          |              | `1` reads the client's address from `X-Forwarded-For` even when the proxy isn't on loopback. |
| `CHEF_TEAM_GITHUB_CLIENT_ID`     |              | Client ID of your GitHub OAuth app.                                                          |
| `CHEF_TEAM_GITHUB_CLIENT_SECRET` |              | Its client secret.                                                                           |
| `CHEF_TEAM_GITHUB_URL`           |              | Address of a GitHub Enterprise Server. Default `https://github.com`.                         |

## Build the artifacts

From the repository root, after `bun install`:

```bash
bun run package:team         # tarball for this machine
bun run package:team:linux   # linux-x64 and linux-arm64 tarballs, built in Docker
bun run docker:team          # the Docker image for this machine's architecture, tagged chef-team
```

Tarballs land in `apps/team/out/`, each with a `.sha256` file.
