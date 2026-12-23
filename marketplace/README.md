# Marketplace catalog

`catalog.json` lists what the Marketplace offers. The daemon reads this folder when it starts, so adding or changing an entry needs no code.

Connectors also change without a Chef release: the daemon follows the hosted list in [suiramdev/chef-catalog](https://github.com/suiramdev/chef-catalog), and the ones here are the copy for a first start or offline use. Change a connector there first.

| Entry     | Files                                                                   |
| --------- | ----------------------------------------------------------------------- |
| Agent     | Its instructions, in `agents/<slug>.md`                                 |
| Skill     | Its folder, in `skills/<slug>/`, with a `SKILL.md` named after the slug |
| Pack      | `packs/<slug>/skills/<name>/`, with a `LICENSE` and a `NOTICE.md`       |
| Plug-in   | None: it installs from a Pi package source                              |
| Connector | None: it is the address of an MCP server                                |

- Raise `version` whenever an entry or its files change. Installed copies offer the update when their version differs.
- To rename an agent, change its `name`, keep its slug and add the old name to `previousNames`. Updating an installed copy that still has an old name renames it.
- Never reuse a slug. To retire an entry, remove it: installed copies keep working.
- An entry with `upstream` is copied from another repository at a pinned commit. Change the commit, then run `node tooling/marketplace/vendor.mjs <slug>`. Don't edit those files by hand.
- `default: true` installs an entry once, on the first start.
- To refresh the connectors before a release, copy `connectors` (without `logo`) from [the published list](https://suiramdev.github.io/chef-catalog/v1/catalog.json), its `updatedAt` as `connectorsUpdatedAt`, and any new category. Chef uses whichever list is newer, so never set `connectorsUpdatedAt` to a later time than the published one.
- A connector signs in with OAuth when `signIn` is true, and `setup` says what to do before connecting. Its logo is `apps/desktop/assets/connectors/<slug>.svg`, listed in the Marketplace page's `config/icons.ts`; without one it shows a plug.
- The `dr-eggbot` agent and the `agent-designer` skill adapt [dr eggbot v2](https://grok.com/marketplace/bots/dr-eggbot-v2) by Lauren Tan (poteto). Its parts that need webhooks or routines are left out, because Chef has neither. The template states no license.
