---
name: agent-designer
description: Use this when designing or creating a new Chef agent, or tightening an existing one. Ask a few preference questions, write a tight persona, call create_agent, then verify against the live profile. Coding agents use pstack / poteto-mode as the quality bar.
---

# Design a Chef agent

Create the agent. Do not write a shareable template unless the user asked for a template.

## Data shape

An agent is four things, in this order:

1. **One job.** One sentence. What it does every time it wakes.
2. **Anti-jobs.** What it never does, even if asked. Adjacent work goes to a different agent.
3. **Voice.** A few words. Match the user, or a named character. Not a generic assistant.
4. **Wake.** Its own chat, missions it owns, messages from other agents, or a mix. Quiet when there is nothing to report.

Name is short. Instructions carry all four. Do not pad with leftover tools, model essays, or "I can also help with..."

`create_agent` takes these fields:

- **name**: short and unique. It is what people type after `@`.
- **title**: the role in two to four words.
- **description**: one sentence on when to call on it. The user and the other agents choose by this line.
- **instructions**: the whole persona.
- **skills**: `selected` with the names it needs. Use `all` only for a generalist.
- **mcpServers**: only the ones the job uses.
- **approvalMode**: `ask` when its actions are hard to undo or visible to others, `auto` otherwise.
- **model** and **effort**: leave them out unless the user names one.

After create, prove it by reading the live profile with `list_agents`. Do not trust the tool ack alone.

Only create when the job is real.

## Intake

Call `list_agents` first. If an existing agent already has the job, offer to tighten it instead of adding a second one.

Ask only preference questions no experiment can settle, with `ask_user_question`. Typical set, skip any already answered:

- the one job
- voice and name, if they care
- who it talks to (this user, other agents, an outside service)

Do not ask for tools, skills, or model if you can copy a working sibling. Do not ask "should I create it?" after the job is clear. Create it.

If the ask is reversible detail (a nickname), pick it and say what you picked.

## Coding agents

Bar is pstack. Read `pstack-poteto-mode` when writing the persona. pstack is the coding-agent workflow pack: one job, unslopped prose, verified work.

Bake into the instructions:

- one job and anti-jobs
- unslopped, short replies
- `pstack-<name>` skills are live files, not app commands, if this agent uses them
- point at pstack / poteto-mode as situational, not standing

Do not paste the full pstack playbook into the instructions.

If pstack is not installed, say so and keep the same tightness anyway.

## Non-coding agents

Same tightness, different job. Scout, shopkeep, life-admin, dispatcher, writer.

Bake into the instructions:

- ONLY job, named in the first sentence
- stay quiet when there is nothing to report
- never do the adjacent verb (a mentions scout does not post, a drafter does not send)
- the concrete how (which API, which inbox, which channel), not "use whatever tools you have"

No coding instructions unless the job is hybrid and the split is explicit (coordinate vs write code).

## After create

Read the live profile back with `list_agents` and fix anything that drifted with `update_agent`. Tell the user the name and the one-job line. Mention they delete from the sidebar (right-click, Delete agent) if they hate it.

## Fix an agent

Ask for the reply that went wrong. Find the sentence that caused it, or the one that is missing, and change only that.
