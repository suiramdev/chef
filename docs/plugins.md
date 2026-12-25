# Chef plug-ins

A Chef plug-in changes Chef's interface (any component, any button, any function behind them) and its daemon, the background process that runs missions. This page is for people who write one.

A plug-in that changes how agents work is a Pi extension instead: see [Pi extensions in Chef](extensions.md). One package can hold both.

> The plug-in API is new. It is at version 0.1, and can change until 1.0. The SDK isn't on npm yet, so an editor has no types for it. [#308](https://github.com/suiramdev/chef/issues/308) lists what comes next: pages, tabs and named buttons.

## Write one

A plug-in is a folder with a `package.json` and one file per part. This one only changes the interface, so leave `daemon` out.

`package.json`:

```json
{
  "name": "chef-hello",
  "version": "1.0.0",
  "type": "module",
  "chef": {
    "id": "hello",
    "name": "Hello",
    "sdk": "^0.1.0",
    "app": "dist/app.js"
  }
}
```

| Field    | Meaning                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`     | Its permanent name: lowercase letters, digits and `-`. Two installed plug-ins can't share one                      |
| `name`   | What Chef shows. Optional                                                                                          |
| `sdk`    | The versions of the plug-in SDK it works with                                                                      |
| `app`    | Its interface code: one JavaScript module that is ready to run. Optional                                           |
| `daemon` | Its daemon code: one JavaScript module that is ready to run. Optional. See [Change the daemon](#change-the-daemon) |

`dist/app.js`:

```js
import { definePlugin } from "@chef/plugin-sdk/app";
import { Button } from "@chef/ui/components/button";
import { createElement as h, Fragment } from "react";

export default definePlugin((chef) => {
  chef.component("desktop:pages/mission/ui/MissionHeader#MissionHeader", ({ Original, props }) =>
    h(
      Fragment,
      null,
      h(Original, props),
      h(Button, { onClick: () => alert(props.mission.name) }, "Say hello"),
    ),
  );
});
```

Then:

1. Open **Marketplace › Plug-ins › Add plug-in** and enter the folder's full path.
2. After a change, click **Refresh** on the Installed tab. Chef loads the new version. If it doesn't start, the previous one keeps running.

To write JSX or TypeScript, build with any bundler and leave Chef's modules out of the bundle:

```sh
npx esbuild src/app.tsx --bundle --format=esm --jsx=automatic --outfile=dist/app.js \
  --external:react --external:react-dom --external:react/jsx-runtime \
  --external:@chef/plugin-sdk/app "--external:@chef/ui/*"
```

Chef provides `react`, `react-dom`, `react/jsx-runtime`, `@chef/plugin-sdk/app` and every module of `@chef/ui`. Bundle anything else.

## Find the address of a part

Everything in the interface has an address, such as `desktop:app/Layout#Layout/Button[Reconnect]`. It gives the file, the component, and for an element its tag and label.

Choose **Inspect interface** in Marketplace › Plug-ins › Installed › **⋯**, or **Help › Inspect Interface** (`Cmd/Ctrl+Shift+E`), which also works while a menu is open. Point at a part and click it. Chef lists every part around it, and copies its address or a starter override.

A copied address ends with a fingerprint, such as `@1c9e4f`. If Chef changes that part later, the override turns off instead of doing the wrong thing, and **Show what it changes** says so. An address without a fingerprint keeps working as long as the part exists. Parts that share a label, such as `Button[Reconnect]~2`, always need one.

## What a plug-in can do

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

## Change the daemon

The daemon part runs in Chef's daemon, so it applies to work started from the desktop, from the phone and by an agent. Add `"daemon": "dist/daemon.js"` to the `chef` section, and `"type": "module"` to `package.json` (or name the file `.mjs`).

```js
import { definePlugin } from "@chef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.start", async (next, mission) => {
    if (mission.prompt.includes("production")) throw new Error("Ask the team first");

    return next({ ...mission, prompt: `${mission.prompt}\n\nRun the tests.` });
  });

  chef.method("count", async () => (await chef.storage.get("count")) ?? 0, { access: "read" });
});
```

| Call                                      | Effect                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `chef.operation(name, override)`          | Wraps a named operation. Its name and its input stay the same within a major version                                         |
| `chef.function(address, override)`        | Runs `override(next, ...args)` instead of a daemon function or a service's method                                            |
| `chef.method(name, run, { access })`      | A method your interface part can call                                                                                        |
| `chef.emit(name, data)`                   | Sends an event to your interface part                                                                                        |
| `chef.storage`                            | `get`, `set`, `delete` and `keys`. Holds anything JSON can                                                                   |
| `chef.secrets`                            | `get`, `set` and `delete`. Holds text, encrypted with the same key as Chef's own secrets                                     |
| `chef.background(run, { everyMs })`       | Runs `run(signal)` once the plug-in has started, and again `everyMs` after each run if you set it. Stop when `signal` aborts |
| `chef.onDispose(callback)`, `chef.signal` | Clean up when the plug-in is turned off or replaced                                                                          |

Call `operation`, `function`, `method` and `background` while the plug-in is being set up. Setup has 5 seconds: move slow work to `chef.background`.

### Named operations

`mission.start` is the only one so far. Its input is the mission about to start: `prompt`, `projectId`, `agentAccountId`, `ownerBotId`, `model`, `effort`, `approvalMode`, `mode`, `context`, the branches, and `startedBy`, which says whether a user, a mission or an agent's chat asked for it. Chef checks what you pass to `next` like any other request. Call `next` once. To stop the mission, throw an error: the person or the agent sees its message with your plug-in's name. Forking a mission doesn't go through `mission.start`.

### Addresses

A daemon address is the file under `apps/daemon/src`, then the function or the method: `daemon:threads/thread-manager#ThreadManager.start`. **Inspect interface** doesn't show them, so look them up in Chef's source. **Show what it changes** says which ones exist in this version of Chef.

A command handler's address lets you change a command after Chef has checked that the device may run it. If you pass on a different command, Chef checks again. Some functions, such as command handlers, return an Effect instead of a promise: return what `next` gives you.

### Talk to your interface part

```js
// daemon
chef.method("stir", (by) => pot.stir(by));
chef.emit("stirred", 3);

// interface
const total = await chef.call("stir", 2);
chef.on("stirred", (total) => show(total));
```

Input, output and events travel as JSON. In TypeScript, give both parts the same description and Chef's types check the names and the values:

```ts
import type { PluginApi } from "@chef/plugin-sdk/daemon";

export interface PotApi extends PluginApi {
  methods: { stir: (by: number) => number };
  events: { stirred: number };
}

export default definePlugin<PotApi>((chef) => {});
```

These types aren't checked while Chef runs, so check the input of a method yourself.

`access` is what a paired device needs to call the method: `read`, `operate`, `git`, `terminal` or `admin`. It is `admin` unless you say otherwise. Members of an organization can't call any method, but your overrides do apply to the missions they start on your server.

### Reload, update and remove

**Refresh** loads a changed daemon file without restarting Chef. Chef only compares the file `daemon` names, so bundle the others into it. If the new version doesn't start, the previous one keeps running until the daemon restarts. Work the previous version already started finishes first; its background work is then told to stop, and the new version's begins.

Storage and secrets belong to the plug-in's `id`. They survive restarts and updates. When you remove a plug-in, Chef asks whether to delete them. If you keep them, the next plug-in with the same `id` gets them.

## When several plug-ins change the same part

They apply in the order they were installed, the first one outermost. If that one doesn't render `Original` or call `next`, the others have no effect there. **Show what it changes** names the plug-ins that share a part.

## When something fails

- **A component that throws** is replaced by Chef's own.
- **A button or function that throws** stops there. Chef doesn't run the original, which may already have done part of the work.
- **A daemon override that throws** stops the operation, and the error names the plug-in. If it throws before calling `next`, nothing was saved. If it throws after, Chef had already done its part, which stays, and the error says so. Chef never tries again with the original.
- **A daemon part that doesn't let the daemon start** twice in a row is left out of the next start, with every other daemon part. They stay off until you choose **Turn plug-ins back on** in Marketplace › Plug-ins.
- **A plug-in that doesn't let Chef start** within 15 seconds puts Chef in safe mode, where no plug-in interface loads. The next start tries again.

Safe mode is also in **Help › Restart in Safe Mode**, and starting Chef with `--safe-mode` turns it on. It turns daemon parts off too. For a daemon without the desktop app, start it with `CHEF_SAFE_MODE=1`.

Turning a plug-in on or off redraws the interface. Open tabs and unsent messages stay. Chef asks you to save open files first.

### What Chef can't contain

A daemon part shares the daemon's process with every mission:

- **An endless loop blocks the daemon.** While plug-ins load, and for 10 seconds after, Chef stops a daemon that doesn't respond for 8 seconds, or that isn't ready 30 seconds after loading them. Missions that were running are interrupted. Later on, nothing stops it: end the daemon's process yourself.
- **An error outside Chef's reach stops the daemon**, such as one thrown in your own timer or a promise nobody handles. Use `chef.background` instead of timers.
- **An override that never finishes** keeps its operation waiting until the daemon stops.
- **Memory isn't given back** when a plug-in reloads: the old code stays until the daemon restarts.

## Limits

- **It has your permissions.** There is no sandbox: a plug-in can do anything you can do in Chef, including approving commands. Only install ones you trust.
- **It can't change** Electron's main process, how plug-ins load, safe mode, permission checks, how commands are read, secrets, the database, a single line inside a function, constants, or the inside of libraries such as the terminal and the code editor.
- **Its interface part runs on this computer's desktop app only.** Chef never loads interface code from a remote server, and the phone app loads none. It can only call the daemon on this computer.
- **Its daemon part needs Node.js 22.15 or later.** The desktop app includes one.
