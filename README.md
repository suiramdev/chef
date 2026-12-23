# Chef

Chef is a desktop app for working with coding agents on your own projects. You open a project, start threads with an agent, and review what it changes: terminals, diffs, commits and pull requests sit next to the conversation. A local daemon runs the agents, Git and terminals, and keeps running when the window closes. Your projects, threads and credentials stay on your machine, in a local SQLite database.

## Install

Download Chef from the [latest release](https://github.com/suiramdev/chef/releases/latest). You need `git`, and the CLI for your forge (`gh`, `glab`, `tea` or `fj`) to work with pull requests.

- **macOS on Apple silicon**: unzip `Chef-darwin-arm64.zip` and move Chef to Applications. If the release notes say the app is not notarized, macOS blocks it the first time you open it: go to System Settings > Privacy & Security and click **Open Anyway**.
- **Linux on x86-64** (glibc 2.35 or later, such as Ubuntu 22.04): extract `Chef-linux-x64.tar.gz` and run `./Chef-linux-x64/Chef`.

To run only the daemon on a server, see the [daemon guide](apps/daemon/README.md#install). Chef does not update itself: download the new release to update.

## Get it running

You need [Bun](https://bun.sh) 1.4.4, Node.js 22.19 or later, and `git`. To work with pull requests, install and sign in to the CLI for your forge (`gh`, `glab`, `tea` or `fj`).

```bash
git clone https://github.com/suiramdev/chef.git
cd chef
bun install
bun run start
```

`bun run start` builds the daemon and opens the desktop app in development mode. Development data is stored in `.chef-dev/` at the root of the checkout; set `CHEF_DATA_DIR` to use another folder.

To build a packaged desktop app, run `bun run package:desktop`.

## Contributing

Read [`.github/CONTRIBUTING.md`](.github/CONTRIBUTING.md). Pull requests target `dev`.

## Support

Report a problem or request a feature in [GitHub Issues](https://github.com/suiramdev/chef/issues/new/choose).

## License

Chef has no license file yet, so no license is granted.

Chef was originally created by Romariin ([@Romariin](https://github.com/Romariin)); this repository continues it.
