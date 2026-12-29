---
name: decision-log
description: Record and look up the user's decisions with the Decisions plug-in. Use before choosing a library, a format or a convention, and when the user settles such a question.
---

# Decision log

1. Before you choose a library, a format or a convention, call `list_decisions`. Follow what you find, and say which decision you followed.
2. When the user settles a question that later missions will face too, call `record_decision` with the choice in one sentence, and the reason they gave.

Don't record your own choices, or anything only this mission needs. If a new decision contradicts an old one, ask the user which one holds.
