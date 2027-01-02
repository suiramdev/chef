![What’s new in 0.5: talk to your agents, one Inbox for what needs you, search every conversation, review changes with AI, a new look for every agent.](thumbnail.png)

You can now talk to your agents instead of typing, and answer everything that waits for you from one Inbox. Search reaches every conversation, and agents can review pull requests.

If you use Chef on a phone or connect to other servers, update them too: 0.5 doesn't connect to older versions.

## New

- **Voice.** In the desktop app, dictate a message or have a spoken conversation with an agent. Speech runs on your computer by default, once you download the models in Settings > Voice. You can use your own speech server instead.
- **Inbox.** See approvals, questions, credential requests, finished missions and agent replies one at a time, and answer them in place.
- **Search everything.** Press Ctrl+K, or Cmd+K on macOS, to find missions, agents, pages and actions, or any message in your conversations.
- **Review with AI.** An agent can review a pull or merge request. Chef can also write a guide that explains the changes section by section. Both use your model's budget.
- **A new look for agents.** Every agent is now a pixel chef's hat. Choose its color and accessory when you create or edit the agent.
- **Reactions.** React to a message with an emoji, on desktop or on your phone. The agent receives it like a message.
- **Guided setup.** On first launch, Chef helps you connect a provider, add a project, choose an agent and start a mission.
- **Prepare new worktrees.** In a project's settings, choose the ignored files to copy and a command to run before an agent starts in a new worktree.
- **Rules from your corrections.** When you correct an agent in a mission, it can propose a rule for next time. Nothing changes until you save it.
- **Rephrase when you send.** Chef can rewrite each message before sending it. Turn it on in Settings > Rephrase.
- **Plan limits.** Chef warns you when your model's plan is close to a limit, and says when the limit resets.
- **Keep the computer awake.** Stop your computer from sleeping while agents work, in Settings > Behavior.
- **Menu bar icon.** On macOS, see how many agents are running, open Chef, or restart or quit its daemon. Hide the icon in Settings > General.
- **Caps Lock light.** On a MacBook with macOS 26, the light can blink while an agent waits for you. This is experimental, in Settings > Notifications.
- **Add terminal text to a message.** Select text in a mission's terminal, then click Add to message.
- **Suggested messages on the phone.** Press Space in the empty message box to fill in the suggestion.

## Changed

- The desktop chat shows only messages. What an agent did is in the sidebar's Activity tab, and Show thoughts opens its reasoning.
- When agents pass a mission on, you get one message at the end instead of one from each agent.
- An agent's chat shows whether the agent is working or ready.
- Marketplace, Settings and Analytics are at the bottom of the sidebar, and you can collapse a mission's sub-missions.
- Sounds are new and quieter. By default, only the update sound plays. Choose a sound pack in Settings > Notifications.

## Fixed

- Installing a plug-in works when npm comes from fnm, nvm or another version manager.
- Conversations have more room in narrow windows.
