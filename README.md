<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-dark.webp">
  <img src="docs/assets/readme-light.webp" alt="What are we cooking today? Chef is a desktop app for working with coding agents on your own projects. Next to the words, fourteen agents, each a felt shape in its own color with a chef's hat, lie in a pile as if they had fallen from above.">
</picture>

# Chef

Chef is a desktop app for working with coding agents on your own projects. Describe what you want, let your agents work on it, then review the result without leaving the app.

[Download Chef](https://github.com/suiramdev/chef/releases/latest) for macOS on Apple silicon or Linux · [Contribute](#contributing)

## What you can do

- **Start missions.** Each mission is one piece of work, with its own conversation. It can run in its own Git worktree.
- **Build your team.** Lead plans, Dev writes the code and Reviewer looks for bugs. Change them, or add agents with their own job and model.
- **Review the work.** Terminals, diffs, commits and pull requests sit next to the conversation.
- **Connect your tools.** Add agents, skills, plug-ins and connectors from the Marketplace.
- **Close the window.** A local daemon runs the agents, Git and terminals, and keeps going without the window.
- **Keep your data at home.** Projects, conversations and credentials are stored on your machine. Agents send what they work on to the model you choose.

## Install

| Your computer              | Download                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **macOS on Apple silicon** | [`Chef-darwin-arm64.zip`](https://github.com/suiramdev/chef/releases/latest/download/Chef-darwin-arm64.zip) |
| **Linux on x86-64**        | [`Chef-linux-x64.tar.gz`](https://github.com/suiramdev/chef/releases/latest/download/Chef-linux-x64.tar.gz) |

You also need `git`. To work with pull requests, install and sign in to the CLI for your forge: `gh`, `glab`, `tea` or `fj`.

**On macOS**, unzip the file and move Chef to Applications. If the [release notes](https://github.com/suiramdev/chef/releases/latest) say the app is not notarized, macOS blocks it the first time you open it: go to System Settings > Privacy & Security and click **Open Anyway**.

**On Linux**, you need glibc 2.35 or later, such as Ubuntu 22.04. Extract the archive and start Chef:

```bash
tar -xzf Chef-linux-x64.tar.gz
./Chef-linux-x64/Chef
```

Then sign in to a model provider in **Settings > Models**, add a project and start your first mission.

Chef tells you when a new version is out, and updates itself from the notification or from **Settings > General**. To run only the daemon on a server, see the [daemon guide](apps/daemon/README.md#install).

## Contributing

Anyone can contribute, and you don't need to ask before opening a pull request for a fix.

1. **Find something to do.** Issues labelled [`good first issue`](https://github.com/suiramdev/chef/labels/good%20first%20issue) are small and fully specified. [`help wanted`](https://github.com/suiramdev/chef/labels/help%20wanted) has more. Comment on an issue to claim it.
2. **Make the change.** [Get Chef running](#get-it-running) from source, then run `bun run lint`, `bun run typecheck` and `bun run format:check`, plus the tests your change needs.
3. **Open a pull request.** Target the `dev` branch and fill in the template.

The [contributing guide](.github/CONTRIBUTING.md) has the details. To report a problem or suggest a feature, [open an issue](https://github.com/suiramdev/chef/issues/new/choose).

### Get it running

You need [Bun](https://bun.sh) 1.4.4, Node.js 22.19 or later, and `git`. To work with pull requests, install and sign in to the CLI for your forge (`gh`, `glab`, `tea` or `fj`).

```bash
git clone https://github.com/suiramdev/chef.git
cd chef
bun install
bun run start
```

`bun run start` builds the daemon and opens the desktop app in development mode. Development data is stored in `.chef-dev/` at the root of the checkout; set `CHEF_DATA_DIR` to use another folder.

To build a packaged desktop app, run `bun run package:desktop`.

## License

Chef is open source under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). You can use, change and share it. If you distribute a modified version, or let people use one over a network, you must offer them its source code under the same license.

Some bundled parts, such as Marketplace skills, keep their own license.

Chef was originally created by Romariin ([@Romariin](https://github.com/Romariin)); this repository continues it.
