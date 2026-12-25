# Chef plug-ins

A Chef plug-in adds to Chef's interface, or changes it: pages, tabs and buttons of its own, and any component, button or function Chef already has. This page is for people who write one.

A plug-in that changes how agents work is a Pi extension instead: see [Pi extensions in Chef](extensions.md). One package can hold both.

> The plug-in API is new. It is at version 0.1, and can change until 1.0. The SDK isn't on npm yet, so an editor has no types for it. [#308](https://github.com/suiramdev/chef/issues/308) lists what comes next, starting with code that runs in the daemon.

## Write one

A plug-in is a folder with two files.

`package.json`:

```json
{
  "name": "chef-hello",
  "version": "1.0.0",
  "type": "module",
  "chef": {
    "id": "hello",
    "name": "Hello",
    "sdk": "^0.1.1",
    "app": "dist/app.js"
  }
}
```

| Field  | Meaning                                                                                       |
| ------ | --------------------------------------------------------------------------------------------- |
| `id`   | Its permanent name: lowercase letters, digits and `-`. Two installed plug-ins can't share one |
| `name` | What Chef shows. Optional                                                                     |
| `sdk`  | The versions of the plug-in SDK it works with                                                 |
| `app`  | Its interface code: one JavaScript module that is ready to run                                |

`dist/app.js`:

```js
import { definePlugin } from "@chef/plugin-sdk/app";
import { createElement as h } from "react";

export default definePlugin((chef) => {
  chef.page({
    id: "hello",
    title: "Hello",
    sidebar: true,
    component() {
      const missions = chef.useSnapshot()?.missions ?? [];

      return h("p", { className: "hello" }, `You have ${missions.length} missions.`);
    },
  });

  chef.styles(".hello { margin: auto; color: var(--muted-foreground); }");
});
```

Then:

1. Open **Marketplace › Plug-ins › Add plug-in** and enter the folder's full path. A package on npm installs with `npm:` and its name.
2. After a change, click **Refresh** on the Installed tab. Chef loads the new version. If it doesn't start, the previous one keeps running.

To write JSX or TypeScript, build with any bundler and leave Chef's modules out of the bundle:

```sh
npx esbuild src/app.tsx --bundle --format=esm --jsx=automatic --outfile=dist/app.js \
  --external:react --external:react-dom --external:react/jsx-runtime \
  --external:@chef/plugin-sdk/app "--external:@chef/ui/*"
```

Chef provides `react`, `react-dom`, `react/jsx-runtime`, `@chef/plugin-sdk/app` and every module of `@chef/ui`. Bundle anything else.

## Add pages, tabs and buttons

These calls stay the same within a major version of the SDK. Make them while the plug-in starts. Each `id` is lowercase letters, digits and `-`.

| Call                                                          | Effect                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `chef.page({ id, title, icon, sidebar, component })`          | A page that opens as a tab, at `/plugins/<plug-in id>/<id>`. `sidebar: true` adds a link to it. `icon` is optional |
| `chef.missionTab({ id, title, component })`                   | A tab in the mission's sidebar, after Activity, Changes and Files. `component` gets the current `mission`          |
| `chef.button("composer", { id, label, icon, onPress })`       | A button in every message composer. `onPress` gets `{ draft, projectId, missionId, agentId }`                      |
| `chef.button("mission-header", { id, label, icon, onPress })` | A button at the top of a mission. `onPress` gets `{ mission }`                                                     |

- `icon` is a component that gets a `className`. Put it on your `<svg>`, and draw with `currentColor`.
- A page's component gets `path`: what follows its address. `chef.open({ type: "page", id: "hello", path: "today" })` shows it with `path` set to `today`, in the same tab.
- `draft.text` is the message being written, and `draft.setText(text)` changes it. Mentions in the text you keep stay.
- `chef.AgentAvatar` draws an agent, from its `agentId`. `null` is Pi.

## Read Chef's data and act on it

| Call                    | Effect                                                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chef.useSnapshot()`    | A hook: the projects, missions, agents and activity Chef shows, kept up to date. In a mission, it is the data of that mission's server. `null` until loaded |
| `chef.useSnapshots()`   | A hook: the same for this computer and every connected server, as a list                                                                                    |
| `chef.request(command)` | Sends a command to the daemon and resolves with its reply. It rejects when the daemon refuses                                                               |
| `chef.open(place)`      | Opens `{ type: "mission", missionId }`, `{ type: "new-mission" }`, or `{ type: "page", id, path }`                                                          |

The snapshot and the commands are Chef's own protocol, in `packages/protocol`. They can change in any release.

## Style it

- `chef.styles(css)` applies only to the elements your plug-in creates, and to Chef's components it gives a `className`. A rule for `button` leaves Chef's buttons alone.
- `chef.globalStyles(css)` applies to all of Chef, for a theme. **Show what it changes** tells the user about it.
- Use Chef's theme variables, such as `var(--foreground)`, `var(--muted-foreground)` and `var(--border)`. They follow the light and dark themes, and `.dark` is on the page's root in the dark one.
- Chef's own class names, such as `ring` or `hidden`, also work on your elements. Don't reuse one for something else, or both apply.
- `chef.styles` renames your `@keyframes`, so use `animation` without `var()` in it. It refuses `@font-face`, `@property` and `@scope`, which can't be kept to one plug-in: put those in `chef.globalStyles`.
- To write the CSS in its own file, bundle it as text: `--loader:.css=text`.

## Find the address of a part

Everything in the interface has an address, such as `desktop:app/Layout#Layout/Button[Reconnect]`. It gives the file, the component, and for an element its tag and label.

Choose **Inspect interface** in Marketplace › Plug-ins › Installed › **⋯**, or **Help › Inspect Interface** (`Cmd/Ctrl+Shift+E`), which also works while a menu is open. Point at a part and click it. Chef lists every part around it, and copies its address or a starter override.

A copied address ends with a fingerprint, such as `@1c9e4f`. If Chef changes that part later, the override turns off instead of doing the wrong thing, and **Show what it changes** says so. An address without a fingerprint keeps working as long as the part exists. Parts that share a label, such as `Button[Reconnect]~2`, always need one.

## Change what Chef already has

| Call                                      | Effect                                                                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `chef.component(address, Override)`       | Draws `Override` instead. It gets `Original` and `props`. Render `Original` to add to Chef's version, or leave it out to replace it |
| `chef.element(address, change)`           | Changes the props of one element. `change` gets its props and returns the new ones                                                  |
| `chef.press(address, handler)`            | Runs `handler(next, event)` when the user clicks a button or link. Call `next()` to do what it did before, now or later             |
| `chef.function(address, override)`        | Runs `override(next, ...args)` instead of a function. Call `next(...args)` for the original                                         |
| `chef.onDispose(callback)`, `chef.signal` | Clean up when the plug-in is turned off or replaced                                                                                 |

- Render `Original`, not the component imported from `@chef/ui`, inside an override of that same component. Otherwise it draws itself forever.
- A hook, such as `useMissionMenu`, is a function: `chef.function` can change what it returns. An override of a hook may use hooks itself.
- `chef.press` acts on clicks. A menu that opens as soon as the pointer is down needs `chef.element`.
- The addresses, props and functions behind them are Chef's own code. They can change in any release.

## When several plug-ins change the same part

They apply in order, the first one outermost. If that one doesn't render `Original` or call `next`, the others have no effect there. A new plug-in goes last, so what already works stays.

The Installed tab says which plug-ins change the same part. To choose which goes first, open **⋯ › Change order…**. Pages, tabs and buttons follow the same order.

## When something fails

- **A component that throws** is replaced by Chef's own. A page or tab that throws says so, and the rest of Chef keeps working.
- **A button or function that throws** stops there. Chef doesn't run the original, which may already have done part of the work.
- **A plug-in that doesn't let Chef start** within 15 seconds puts Chef in safe mode, where no plug-in interface loads. The next start tries again.

Safe mode is also in **Help › Restart in Safe Mode**, and starting Chef with `--safe-mode` turns it on.

When a plug-in is off, its open pages say so and can be closed, and a mission that showed its tab goes back to Activity.

Turning a plug-in on or off redraws the interface. Open tabs and unsent messages stay. Chef asks you to save open files first.

## Limits

- **It has your permissions.** There is no sandbox: a plug-in can do anything you can do in Chef, including approving commands. Only install ones you trust.
- **It can't change** Electron's main process, how plug-ins load, safe mode, a single line inside a function, constants, or the inside of libraries such as the terminal and the code editor.
- **It runs on this computer's desktop app only.** Chef never loads interface code from a remote server, and the phone app loads none.
