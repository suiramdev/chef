# Prototype: plug-in pages on the phone

A throwaway for [#549](https://github.com/suiramdev/chef/issues/549). It is not merged.

```sh
bun install
bun run --cwd apps/daemon build
bun run --cwd apps/mobile plugin-shell
node apps/mobile/tooling/plugin-pages/servers.mjs
```

The last command keeps two servers running, with their data in a temporary folder, and prints a
pairing link for each. In another terminal:

```sh
EXPO_PUBLIC_CHEF_PLUGIN_PAGES=1 bun run --cwd apps/mobile ios --configuration Release
xcrun simctl openurl booted "<the Kitchen link>"
```

Then open **More › Plug-in pages (prototype)**. The missions on Kitchen show the tool card.

It was built from a folder without a space in its path. One with a space wasn’t tried.

| Path                            | What                                                           |
| ------------------------------- | -------------------------------------------------------------- |
| `plugin-shell`                  | The web page that gives a plug-in React, `@chef/ui` and `chef` |
| `src/prototype/bridge.ts`       | What a plug-in's page may ask the phone                        |
| `src/prototype/plugin-view.tsx` | The web view, tied to one server and one plug-in               |
| `tooling/plugin-pages/pot`      | The demo plug-in, with a page that tries to break out          |
