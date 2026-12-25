# Chef plug-ins

A Chef plug-in changes Chef's interface: any component, any button, any function behind them. This page is for people who write one.

A plug-in that changes how agents work is a Pi extension instead: see [Pi extensions in Chef](extensions.md). One package can hold both.

> The plug-in API is new. It is at version 0.1, and can change until 1.0. The SDK isn't on npm yet, so an editor has no types for it. [#308](https://github.com/suiramdev/chef/issues/308) lists what comes next: pages, tabs, named buttons, and code that runs in the daemon.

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
    "sdk": "^0.1.0",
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

## When several plug-ins change the same part

They apply in the order they were installed, the first one outermost. If that one doesn't render `Original` or call `next`, the others have no effect there. **Show what it changes** names the plug-ins that share a part.

## When something fails

- **A component that throws** is replaced by Chef's own.
- **A button or function that throws** stops there. Chef doesn't run the original, which may already have done part of the work.
- **A plug-in that doesn't let Chef start** within 15 seconds puts Chef in safe mode, where no plug-in interface loads. The next start tries again.

Safe mode is also in **Help › Restart in Safe Mode**, and starting Chef with `--safe-mode` turns it on.

Turning a plug-in on or off redraws the interface. Open tabs and unsent messages stay. Chef asks you to save open files first.

## Limits

- **It has your permissions.** There is no sandbox: a plug-in can do anything you can do in Chef, including approving commands. Only install ones you trust.
- **It can't change** Electron's main process, how plug-ins load, safe mode, a single line inside a function, constants, or the inside of libraries such as the terminal and the code editor.
- **It runs on this computer's desktop app only.** Chef never loads interface code from a remote server, and the phone app loads none.
