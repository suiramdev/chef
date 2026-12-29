![What’s new in 0.4: change Chef with plug-ins, ask an agent to build yours, keep secrets out of the chat, smoother long conversations, a faster model to explore code.](thumbnail.png)

You can now make Chef your own. Plug-ins can add to almost any part of the app, change it or replace it, and an agent can write one for you.

## New

- **Plug-ins that change Chef.** They can add pages, buttons, menu items and settings, replace the sidebar or the home page, or set rules for your missions. Install one from Marketplace > Plug-ins. A plug-in runs with your permissions, so only install the ones you trust.
- **Ask an agent to build your plug-in.** In Marketplace > Plug-ins, choose Create a plug-in and describe what you want. The agent leaves turning it on to you. To write the code yourself, follow [the guide](https://usechef.dev/docs/build-a-plugin/).
- **A way out if a plug-in misbehaves.** Help > Manage Plug-ins opens the list to turn it off. Help > Restart in Safe Mode starts Chef without plug-ins.
- **Credentials.** Agents can ask for an API key or a password in a secure form instead of the chat. Chef stores it encrypted and hides it in command results. Add, edit and share credentials in Settings > Credentials.
- **Exploration model.** Choose a faster model for the sub-agents that only read your code, in Settings > Models > More.
- **Continue after a lost connection.** When Chef loses the model provider, click Continue above the message field to resume the work.
- **Archive finished missions.** When a mission's pull request is merged, the desktop app suggests archiving or deleting the mission.
- **Choose what the sidebar shows.** Hide projects or the missions your agents start from the **⋯** menu beside Missions, and show them again from the same place.
- **Open what you mention.** In the desktop app, click a file, an image, an issue or another mention in the message field to open it.

## Changed

- Long conversations open faster and no longer jump while you scroll up.
- Chef uses less memory when many conversations are open.
- An agent's thinking now appears in the chat bubble of the message it leads to.
- When you mention another agent in a mission, the mission's agent keeps answering. It asks the other agent or gives it work when needed.
- Analytics is now a plug-in that comes with Chef. You can turn it off in Marketplace > Plug-ins.

## Fixed

- When you type `@` in an agent's chat, the projects that agent works on come first.
