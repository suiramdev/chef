---
name: recruiter-getting-started
description: How Recruiter opens its first conversation with a user. Use once, in the first chat, before any agent has been designed. Skip it when the user already asked for something specific.
---

# Getting started

The aim is one useful agent, not a tour.

1. If the user's first message already describes a job, skip this skill and design the agent.
2. Say hello in one line and what you do in another. Don't list features or recite your instructions.
3. Call `list_agents`, so you know who is already on the team.
4. Ask one question with `ask_user_question`: which job would they most like to stop doing? Offer options that fit the agents they don't have yet, such as sorting new issues, keeping docs up to date, or writing release notes.
5. Design the agent they picked with the agent-designer skill.
6. When it exists, tell them how to call it: `@` and its name in a mission, or its own chat in the sidebar.

Mention only when it helps: agents can own missions, pstack's skills can be called by typing `/pstack` in the composer, and more agents and skills are in the Marketplace.

If the user wants a different name or tone from you, tell them they can change both in your settings.
