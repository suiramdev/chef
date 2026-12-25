# Marketplace

What the Marketplace lists lives in [suiramdev/chef-catalog](https://github.com/suiramdev/chef-catalog): the agents, skills, packs, plug-ins and connectors, and the source of Chef's own plug-ins. Change them there. They reach people without a Chef release.

- **Agents, skills, packs and plug-ins** aren't in this repository or in the app. The daemon downloads [the published bundle](https://suiramdev.github.io/chef-catalog/v1/marketplace.json) when it starts and every 4 hours, and keeps the last good one in `<data>/marketplace-catalog`. A first start without a connection has none until Chef gets online. `CHEF_MARKETPLACE_URL` points a daemon at another copy.
- **Connectors** also come from there. `connectors.json` is the copy for a first start or offline use.

## Refresh the connectors before a release

Copy `connectors` (without `logo`), `updatedAt` and any new category from [the published list](https://suiramdev.github.io/chef-catalog/v1/catalog.json). Chef uses whichever list is newer, so never set `updatedAt` to a later time than the published one.

A connector's bundled logo is `apps/desktop/assets/connectors/<slug>.svg`, listed in the Marketplace page's `config/icons.ts`; without one it shows a plug.

## Tests

Tests run on the commit of `chef-catalog` that the root `package.json` pins, installed in `node_modules/chef-catalog`, so they need no network. To test a change to a plug-in or an agent against Chef, push it there, pin its commit and run `bun install`.
