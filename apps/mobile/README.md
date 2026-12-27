# Chef for phones

An Expo app that follows and directs the agents on your computers and servers. Nothing runs on the
phone: it connects straight to each Chef daemon you pair it with, with no relay in between.

It covers missions, chat, approvals, changes, files, the terminal, contributions, agents, drafts,
the Marketplace, analytics and settings, using the same protocol and models as the desktop app
(`@chef/protocol`, `@chef/domain`, `@chef/client-runtime`, `@chef/avatars`).

## Run it

The app uses native modules, so it needs a development build rather than Expo Go.

```sh
bun run --cwd apps/mobile ios       # Xcode and a simulator
bun run --cwd apps/mobile android   # Android Studio and an emulator
bun run --cwd apps/mobile start     # Metro, once a build is installed
```

`ios/` and `android/` are generated from `app.json` and `app.config.js`, and never committed.

Releases ship the Android app as `Chef-android.apk`. [Releasing](../../docs/releasing.md#sign-the-android-app)
explains its signing key. Pull requests that change the native setup build it too.

## Pair a phone

1. Put the phone and the computer on the same Tailscale or NetBird network, or give the daemon an
   https address.
2. In Chef on the computer, open Settings, Connections and choose "Pair a device". The first time, it asks how
   devices reach the computer. On a server, run `chef-daemon pair`.
3. Scan the code, open its `chef://` link, or type the address and the short code.

Plain http is accepted only for localhost, `100.64.0.0/10`, `*.ts.net`, `*.netbird.cloud` and the
domains in `EXPO_PUBLIC_CHEF_OVERLAY_DOMAINS` (comma-separated, read when Metro starts). Those
networks encrypt traffic themselves. For a self-hosted NetBird on a private range such as `10.99.x.x`,
the app asks you to confirm that the address is yours on NetBird. It refuses http anywhere else, which is why `app.json` lets the system pass http through. Tokens stay in the Keychain or Keystore.

## Where things are

| Path             | What                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `src/app`        | One file per screen (Expo Router)                                                         |
| `src/ui`         | The design system on native views                                                         |
| `src/model`      | Connections, remote reads, preferences, notifications                                     |
| `src/mission`, … | Parts of one area: `mission`, `contributions`, `marketplace`, `settings`                  |
| `*.dom.tsx`      | Web views: the prompt editor, agent interfaces, the terminal and drawing the felt avatars |

Colors come from `packages/ui` and icons from PixilUI. After changing a token or using a new icon,
run `bun run theme` or `bun run icons`; a test fails when they are out of date.

On iOS the bottom bar is the system tab bar (`src/app/(tabs)/_layout.ios.tsx`), which takes its icons as
images from `assets/tabs`. Android and the web draw their own in `_layout.tsx`.

The prompt editor is the desktop one, `ComposerEditor` from `@chef/ui`, in a web view
(`src/ui/composer-editor.dom.tsx`). Change it in `packages/ui` and both apps follow.

Hermes lacks some of what browsers have. `src/lib/polyfills.ts` fills the gaps, so check anything
new on a simulator and not only on the web.

## Notifications

They are local: the app raises them while it is connected, so they stop once the phone suspends it.
Reaching a sleeping phone would need a push service.

## On the web, for development

```sh
CHEF_DAEMON_ALLOWED_ORIGINS=http://localhost:8081 node apps/daemon/dist/index.js serve --listen 127.0.0.1:8787
bun run --cwd apps/mobile web
```

## Check

```sh
bun run --cwd apps/mobile typecheck
bun run --cwd apps/mobile test
```
