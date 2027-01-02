<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-dark.webp">
  <img src="docs/assets/readme-light.webp" alt="What are we cooking today? An open source agentic development environment. Next to the words, sixteen agents, each a chef's hat drawn in pixels with its own color, most with an accessory such as a crown, glasses or a fried egg, stand stacked in rows in front of a dusk sky.">
</picture>

# Chef

Chef is an open source agentic development environment. Describe what you want, let your agents work on it in your own projects, then review the result without leaving the desktop app.

[Download Chef](https://github.com/suiramdev/chef/releases/latest) for macOS on Apple silicon, Windows or Linux · [Documentation](https://suiramdev.github.io/chef/docs/) · [Contribute](#contributing)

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
| **Windows on x86-64**      | [`Chef-win32-x64.zip`](https://github.com/suiramdev/chef/releases/latest/download/Chef-win32-x64.zip)       |
| **Linux on x86-64**        | [`Chef-linux-x64.tar.gz`](https://github.com/suiramdev/chef/releases/latest/download/Chef-linux-x64.tar.gz) |

You also need `git`. To work with pull requests, install and sign in to the CLI for your forge: `gh`, `glab`, `tea` or `fj`.

**On macOS**, unzip the file and move Chef to Applications. If the [release notes](https://github.com/suiramdev/chef/releases/latest) say the app is not notarized, macOS blocks it the first time you open it: go to System Settings > Privacy & Security and click **Open Anyway**.

**On Windows**, you need Windows 10 or later and [Git for Windows](https://git-scm.com/downloads/win), whose Bash runs the agents' commands. Extract the whole archive to a folder you can write to, then open `Chef.exe`. The app is not signed: if SmartScreen stops it, click **More info**, then **Run anyway**.

**On Linux**, you need glibc 2.35 or later, such as Ubuntu 22.04. Extract the archive and start Chef:

```bash
tar -xzf Chef-linux-x64.tar.gz
./Chef-linux-x64/Chef
```

Then sign in to a model provider in **Settings > Models**, add a project and start your first mission. To use a Claude or Google AI plan, read [the next section](#use-a-claude-or-google-ai-plan) first.

Chef tells you when a new version is out, and updates itself from the notification or from **Settings > General**. To run only the daemon on a server, see the [daemon guide](apps/daemon/README.md#install).

### On your phone

Chef for Android connects to the computers and servers where Chef runs, so you can follow and direct your agents from anywhere. You need Android 7 or later.

1. Download [`Chef-android.apk`](https://github.com/suiramdev/chef/releases/latest/download/Chef-android.apk) on the phone, open it, and allow your browser to install apps when Android asks.
2. Put the phone and the computer on the same [Tailscale](https://tailscale.com) or [NetBird](https://netbird.io) network, or give the daemon an https address. The app refuses plain Wi-Fi addresses such as `192.168.1.20`.
3. In Chef on the computer, open **Settings > Connections**, choose **Pair a device**, say how devices reach the computer the first time, and scan the code with the app. On a server, run `chef-daemon pair`.

To update, install the newer APK over the old one. Your paired servers stay.

## Use a Claude or Google AI plan

Chef can use these plans in two ways:

|                                  | How it works                                                                              | Terms of service         |
| -------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------ |
| **Bridge plug-in** (recommended) | Runs the provider's own command on your computer, `claude` or `agy`, with its own sign-in | Made to stay within them |
| **Direct sign-in** (discouraged) | Chef signs in to Anthropic or Antigravity and calls the service itself                    | Breaks them              |

**We made the bridges to comply with the providers' terms of service.** The provider's unmodified program makes the requests, and Chef never handles its sign-in tokens. Install one from **Marketplace > Plug-ins**:

- [`chef-antigravity-bridge`](https://github.com/suiramdev/chef-catalog/tree/main/extensions/chef-antigravity-bridge) for Google AI plans. Google [explicitly allows](https://antigravity.google/docs/faq) other apps to run its command this way.
- [`chef-claude-bridge`](https://github.com/suiramdev/chef-catalog/tree/main/extensions/chef-claude-bridge) for Claude plans. Anthropic [sets conditions](https://code.claude.com/docs/en/legal-and-compliance) on using Claude Code in other products and hasn't approved this bridge, so check them first.

> [!WARNING]
> **Signing in to Antigravity or an Anthropic plan directly is supported but discouraged, because it breaks the provider's terms of service.** [Google](https://antigravity.google/docs/faq) and [Anthropic](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) don't allow it in other apps and may suspend your access. API keys aren't affected.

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

Plug-ins you make for Chef can use any license you choose, open source or not, as the [plug-in exception](PLUGIN-EXCEPTION.md) says.

Some parts keep their own license, such as the skills and plug-ins Chef downloads from [chef-catalog](https://github.com/suiramdev/chef-catalog).

Chef was originally created by Romariin ([@Romariin](https://github.com/Romariin)); this repository continues it.
