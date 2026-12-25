![What’s new in 0.3: Chef for Windows, follow missions from Android, use your Google AI plan, press Tab for the next prompt, find issues with #.](thumbnail.png)

Chef now runs on Windows, and an Android app lets you follow and direct your missions from your phone.

## New

- **Chef for Windows.** It needs Windows 10 or later and [Git for Windows](https://git-scm.com/downloads/win). Extract the archive, then open `Chef.exe`.
- **Chef for Android.** Start missions, answer your agents, approve commands, view changes and use the terminal. To connect it, open Settings > Devices on your computer and scan the code. The phone and the computer must be on the same Tailscale or NetBird network. Notifications only arrive while the app is running.
- **Google AI plans.** Install `chef-antigravity-bridge` from Marketplace > Plug-ins to run missions through Google's Antigravity command.
- **Suggested prompts.** After an agent replies, Chef suggests your next message. Press Tab to use it. You can turn this off in Settings > Behavior.
- **Issues and connectors in the composer.** Type `#` to find an issue. Type `@` or `/` to point an agent at a connector.
- **The next pull request step.** When an agent finishes its work, Chef offers to open the pull request, fix its conflicts, mark it as ready or merge it.
- **Compaction window.** In Settings > Behavior, choose how long a conversation gets before Chef compacts it. Chef now shows when it is compacting.

## Changed

- Conversations now compact at 400k tokens by default, which also applies to the ones you already have. To keep the previous limit, choose Model maximum.
- Agents, skills and plug-ins in the Marketplace now get updates without a new version of Chef. The first start needs an internet connection to download them.

## Fixed

- Deleted missions disappear from the sidebar right away.
- The sidebar highlights the row under the pointer after a mission changes place.
