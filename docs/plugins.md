# Chef plug-ins

A Chef plug-in adds to Chef, or changes it: pages, tabs and buttons of its own, any component, button or function Chef's interface already has, and the daemon, the background process that runs missions. This page is for people who write one.

A plug-in that changes how agents work is a Pi extension instead: see [Pi extensions in Chef](extensions.md). One package can hold both, and the two can talk: see [Add a tool for agents](#add-a-tool-for-agents).

> The plug-in API is new. It is at version 0.1, and can change until 1.0. The SDK isn't on npm yet: [Get the command](#get-the-command) says where to find it. [#308](https://github.com/suiramdev/chef/issues/308) lists what comes next.

## Ask Chef to write one

Describe the change in a mission: "Ask me before the Archive button archives a mission." The agent uses Chef's **build-plugin** skill to find the button, write the plug-in, and check it against your version of Chef. It tells you which folder to add in **Marketplace › Plug-ins › Add plug-in**. Only you turn it on: see [What an agent can do](#what-an-agent-can-do).

## Get the command

`chef-plugin` creates, builds and checks plug-ins. It needs Node.js 22.15 or later. Until the SDK is on npm, it comes with the desktop app and the daemon, in their `plugin-sdk` folder. On macOS:

```sh
alias chef-plugin='node /Applications/Chef.app/Contents/Resources/plugin-sdk/bin/chef-plugin.js'
```

| Command                      | Effect                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `chef-plugin new <folder>`   | Creates a plug-in in TypeScript, with an interface part. `--part app --part daemon` adds both                    |
| `chef-plugin dev [folder]`   | Builds `src` again on each change                                                                                |
| `chef-plugin build [folder]` | Builds `src/app` and `src/daemon` into the files `package.json` names                                            |
| `chef-plugin check [folder]` | Names each override that doesn't work in a version of Chef, and fails if there is one. See [Check it](#check-it) |
| `chef-plugin find <words>`   | Finds [addresses](#find-the-address-of-a-part) in the interface and the daemon                                   |

`new` copies the SDK into the plug-in's `vendor` folder, so `npm install` finds it. The folder's name becomes the plug-in's `id`.

```sh
chef-plugin new my-plugin
cd my-plugin
npm install
npm run dev
```

Then open **Marketplace › Plug-ins › Add plug-in** and enter the folder's full path. From then on, Chef loads each build by itself, while the plug-in is on. If a build doesn't start, the previous one keeps running and Chef says why.

## What is in the folder

A plug-in is a folder with a `package.json` and one file per part. This one only changes the interface, so it leaves `daemon` out. You can also write it by hand, without the command.

`package.json`:

```json
{
  "name": "chef-hello",
  "version": "1.0.0",
  "type": "module",
  "chef": {
    "id": "hello",
    "name": "Hello",
    "sdk": "^0.1.2",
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
2. Change it. Chef looks at `package.json` and at the files it names, and loads the new version within a second or two. If it doesn't start, the previous one keeps running. **Refresh** on the Installed tab does the same.

To build with your own bundler instead of `chef-plugin`, leave Chef's modules out of the bundle:

```sh
npx esbuild src/app.tsx --bundle --format=esm --jsx=automatic --outfile=dist/app.js \
  --external:react --external:react-dom --external:react/jsx-runtime \
  --external:@chef/plugin-sdk/app "--external:@chef/ui/*"
```

Chef provides `react`, `react-dom`, `react/jsx-runtime`, `@chef/plugin-sdk/app` and every module of `@chef/ui`. Bundle anything else. The SDK has types for all of them: `import type { Mission, Snapshot } from "@chef/plugin-sdk/app"` gives Chef's own.

Analytics is a plug-in too, and uses nothing this page doesn't describe: see `packages/plugin-analytics`.

## Add pages, tabs and buttons

These calls stay the same within a major version of the SDK. Make them while the plug-in starts. Each `id` is lowercase letters, digits and `-`.

| Call                                                          | Effect                                                                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `chef.page({ id, title, icon, sidebar, component })`          | A page that opens as a tab, at `/plugins/<plug-in id>/<id>`. `sidebar: true` adds a link to it. `icon` is optional |
| `chef.missionTab({ id, title, component })`                   | A tab in the mission's sidebar, after Activity, Changes and Files. `component` gets the current `mission`          |
| `chef.button("composer", { id, label, icon, onPress })`       | A button in every message composer. `onPress` gets `{ draft, projectId, missionId, agentId }`                      |
| `chef.button("mission-header", { id, label, icon, onPress })` | A button at the top of a mission. `onPress` gets `{ mission }`                                                     |
| `chef.toolCard({ tool, component })`                          | Draws the calls to a tool in conversations. `component` gets `{ call, missionId }`                                 |

- A tool card shows under the agent's work in the conversation. See [Add a tool for agents](#add-a-tool-for-agents).
- `icon` is a component that gets a `className`. Put it on your `<svg>`, and draw with `currentColor`.
- `sidebar: "more"` puts the link under **More** instead, for a page people open less often.
- `address: "menu"` gives a page the short address `/menu`. If Chef or a plug-in higher in the order already has it, the page keeps its usual address, so read it from `chef.href` instead of writing it yourself.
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
| `chef.href(place)`      | The address of the same places, for a real link: `<a href={chef.href({ type: "new-mission" })}>`                                                            |

`chef.href`, and a page's `address` and `sidebar: "more"`, need version 0.1.2 of the SDK.

The snapshot and the commands are Chef's own protocol, in `packages/protocol`. They can change in any release.

## Style it

- `chef.styles(css)` applies only to the elements your plug-in creates, and to Chef's components it gives a `className`. A rule for `button` leaves Chef's buttons alone.
- `chef.globalStyles(css)` applies to all of Chef, for a theme. **Show what it changes** tells the user about it.
- Use Chef's theme variables, such as `var(--foreground)`, `var(--muted-foreground)` and `var(--border)`. They follow the light and dark themes, and `.dark` is on the page's root in the dark one.
- Chef's own class names, such as `ring` or `hidden`, also work on your elements. Don't reuse one for something else, or both apply. Only the ones Chef uses itself have styles, and that changes between releases, so write the styles you depend on.
- `chef.styles` renames your `@keyframes`, so use `animation` without `var()` in it. It refuses `@font-face`, `@property` and `@scope`, which can't be kept to one plug-in: put those in `chef.globalStyles`.
- To write the CSS in its own file, bundle it as text: `--loader:.css=text`.

## Find the address of a part

Everything in the interface has an address, such as `desktop:app/Layout#Layout/Button[Reconnect]`. It gives the file, the component, and for an element its tag and label.

`chef-plugin find reconnect` lists every address with that word, its fingerprint and its source file. To pick a part on the screen instead, choose **Inspect interface** in Marketplace › Plug-ins › Installed › **⋯**, or **Help › Inspect Interface** (`Cmd/Ctrl+Shift+E`), which also works while a menu is open. Point at a part and click it. Chef lists every part around it, and copies its address or a starter override.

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

A daemon address is the file under `apps/daemon/src`, then the function or the method: `daemon:threads/thread-manager#ThreadManager.start`. **Inspect interface** doesn't show them, but `chef-plugin find` does. **Show what it changes** says which ones exist in this version of Chef.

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

### Several servers

Chef can be connected to several servers, each with its own plug-ins. An interface part always runs on this computer, and talks to the daemon part on one server at a time:

| Call                   | Which server                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `chef.call`, `chef.on` | The server of the mission on screen. On any other page, this computer. Chef looks when you call, or an event comes        |
| `chef.server(id)`      | The server that owns a mission, a project or an agent, whatever is on screen. It has `call`, `on`, `idThere` and `idHere` |

- Use `chef.server(mission.id)` in a mission tab, and for anything that continues after an `await`: the user may have moved to another mission. With `chef.on`, events from other servers are skipped, not kept.
- `on` returns a function that stops listening, so you can return it from an effect.
- Chef never changes what you send or receive. On this computer, the id of another server's mission starts with that server's id, and the server doesn't know it by that name. Translate it with `server.idThere(mission.id)` before you send it, and with `server.idHere(id)` when you get one back.
- The daemon part on the server must have a compatible version: the same major version as here, or the same `0.x` version before 1.0. If it is missing, off or incompatible, `call` rejects with an error that says which server and why. Your mission tab gets a notice above it, for missions of that server only.
- Each server needs its own installation. When a connected server has a plug-in with an interface part that isn't here, Marketplace › Plug-ins › Installed offers to install it from npm, Git or https. Chef never takes interface code from a server, so a plug-in that a server has from a local folder isn't offered.

### Reload, update and remove

**Refresh** loads a changed daemon file without restarting Chef. Chef only compares the file `daemon` names, so bundle the others into it. If the new version doesn't start, the previous one keeps running until the daemon restarts. Work the previous version already started finishes first; its background work is then told to stop, and the new version's begins.

Storage and secrets belong to the plug-in's `id`. They survive restarts and updates. When you remove a plug-in, Chef asks whether to delete them. If you keep them, the next plug-in with the same `id` gets them.

## Add a tool for agents

A package can also hold a Pi extension, in the `pi` section of `package.json`. `@chef/plugin-sdk/pi` connects it to the daemon part:

```json
{
  "pi": { "extensions": ["./dist/pi.js"] },
  "chef": { "id": "pot", "sdk": "^0.1.2", "app": "dist/app.js", "daemon": "dist/daemon.js" }
}
```

```js
// dist/pi.js
import { connectToChef } from "@chef/plugin-sdk/pi";

export default function (pi) {
  const chef = connectToChef("pot");

  pi.registerTool({
    name: "stir_pot",
    label: "Stir the pot",
    description: "Stir the pot.",
    parameters: { type: "object", properties: { by: { type: "number" } }, required: ["by"] },
    async execute(_id, { by }) {
      const total = await chef.call("stir", by);

      return { content: [{ type: "text", text: `Stirred ${total} times` }], details: undefined };
    },
  });
}
```

- `connectToChef(id)` takes the `id` of the `chef` section. In TypeScript, `connectToChef<PotApi>("pot")` checks the calls. It can call every method, whatever its `access`. So the tool decides what agents may do with the plug-in, including in missions started from a paired device or by a member.
- When the method calls `chef.emit`, every open page that listens is updated.
- In Chef, the import works as it is, in JavaScript and TypeScript. For your extension to load in plain Pi too, bundle the helper into it, as you do for `dist/app.js` but without leaving it out. There, `chef.inChef` is `false` and a call fails with an explanation. Check `inChef` to leave a tool out instead.
- The Pi extension has its own switch in Marketplace › Plug-ins. If only the daemon part is off, a call fails with an error that tells the agent why, and to tell the user instead of trying again. If only the Pi extension is off, agents don't have the tool, and the rest works.

### Draw its calls

```js
// interface
chef.toolCard({
  tool: "stir_pot",
  component: ({ call, missionId }) => h("p", null, `Stir by ${call.input?.by}: ${call.status}`),
});
```

`call` has `id`, `tool`, `status` (`running`, `waiting` for an approval, `completed`, `failed` or `stopped`), `input` and `output`. `output` is the text the agent got, or `null` until there is one. Chef keeps 8,000 characters of each: beyond that, `output` is cut and `input` is `undefined`. `missionId` is `null` in a chat with an agent.

Chef still lists the call in the agent's work, above the card. If a card throws, only the card goes away. If two plug-ins draw the same tool, the first one in the order does.

A folder on this computer reloads by itself when one of these files changes, or its `package.json`.

## Check it

Named operations, pages, tabs and buttons stay the same within a major version of the SDK. Every other address can change in any release of Chef. Each release publishes the list of its override points, as `override-points.json`, and `chef-plugin check` compares a plug-in with it:

```sh
chef-plugin check                  # the Chef the command came with, or the latest release
chef-plugin check --chef 0.4.0     # one release
chef-plugin check --chef latest
```

It fails when an address doesn't exist, when its fingerprint changed, when several parts share an address without a fingerprint, when the plug-in imports a module Chef doesn't provide, and when it needs another version of the SDK.

It reads the built code, and doesn't run it. An address put together from pieces, such as `"desktop:" + name`, isn't checked: write each one as a single text. It doesn't tell whether the override still does the right thing, and it can't see a change inside a function whose arguments stayed the same.

## Updates

A package from npm or Git updates when the user accepts it. Before that, Chef downloads the new version without running any of its code or install scripts, and shows which parts it adds or removes, which addresses it starts or stops changing, and whether it works in this version of Chef.

A new version that adds an interface or a daemon part leaves that part off. The rest of the plug-in keeps working, and the Installed tab has a **Turn on new part** button. The same goes for a folder on this computer. A Pi extension that an update adds does load in new conversations.

## Publish it

1. Fill in `description`, `license` and `repository` in `package.json`, and raise `version`.
2. Run `chef-plugin check --chef latest`.
3. Run `npm publish`. It builds `dist` first. People install it with `npm:` and its name.

The Marketplace lists plug-ins from [chef-catalog](https://github.com/suiramdev/chef-catalog). Open a pull request there to propose yours.

## When several plug-ins change the same part

They apply in order, the first one outermost. If that one doesn't render `Original` or call `next`, the others have no effect there. A new plug-in goes last, so what already works stays.

The Installed tab says which plug-ins change the same part. To choose which goes first, open **⋯ › Change order…**. Pages, tabs and buttons follow the same order.

## Plug-ins that come with Chef

Analytics ships inside Chef, so it needs no install and no network, and it updates with Chef. The user can turn it off in Marketplace › Plug-ins › Installed, but can't remove it, and another plug-in can't take its `id`. Everything else on this page applies to it as well.

To add one, put it in `packages`, give it a `chef` section, and list it in `apps/daemon/tooling/build.mjs`, which builds it into the daemon. `tooling/check-imports.mjs` keeps it to what Chef gives every plug-in. Chef assumes these plug-ins start: they alone don't lead to safe mode.

## When something fails

- **A component that throws** is replaced by Chef's own. A page or tab that throws says so, and the rest of Chef keeps working.
- **A button or function that throws** stops there. Chef doesn't run the original, which may already have done part of the work.
- **A daemon override that throws** stops the operation, and the error names the plug-in. If it throws before calling `next`, nothing was saved. If it throws after, Chef had already done its part, which stays, and the error says so. Chef never tries again with the original.
- **A daemon part that doesn't let the daemon start** twice in a row is left out of the next start, with every other daemon part. They stay off until you choose **Turn plug-ins back on** in Marketplace › Plug-ins.
- **A plug-in that doesn't let Chef start** within 15 seconds puts Chef in safe mode, where no plug-in interface loads. The next start tries again.

Safe mode is also in **Help › Restart in Safe Mode**, and starting Chef with `--safe-mode` turns it on. It turns daemon parts off too. For a daemon without the desktop app, start it with `CHEF_SAFE_MODE=1`.

When a plug-in is off, its open pages say that they are gone and can be closed, and a mission that showed its tab goes back to Activity.

Turning on or off a plug-in that changes existing parts redraws the interface. Open tabs and unsent messages stay. Chef asks you to save open files first. A plug-in that only adds pages, tabs, buttons or styles comes and goes without a redraw.

### What Chef can't contain

A daemon part shares the daemon's process with every mission:

- **An endless loop blocks the daemon.** While plug-ins load, and for 10 seconds after, Chef stops a daemon that doesn't respond for 8 seconds, or that isn't ready 30 seconds after loading them. Missions that were running are interrupted. Later on, nothing stops it: end the daemon's process yourself.
- **An error outside Chef's reach stops the daemon**, such as one thrown in your own timer or a promise nobody handles. Use `chef.background` instead of timers.
- **An override that never finishes** keeps its operation waiting until the daemon stops.
- **Memory isn't given back** when a plug-in reloads: the old code stays until the daemon restarts.

### What an agent can do

An agent can write a plug-in. It has no tool to install one or turn it on, `chef-plugin` can't either, and the **build-plugin** skill tells it not to. That is a rule, not a lock: an agent that can run commands on your computer has your permissions, so it could reach Chef's local service or its files directly. Set approvals to **Ask** to see each command before it runs.

Turning on a plug-in from a folder also trusts what is written there later, by you or by an agent: Chef loads each new build. Turn it off, or install it from npm or Git, when that isn't what you want.

## Limits

- **It has your permissions.** There is no sandbox: a plug-in can do anything you can do in Chef, including approving commands. Only install ones you trust.
- **It can't change** Electron's main process, how plug-ins load, safe mode, permission checks, how commands are read, secrets, the database, a single line inside a function, constants, or the inside of libraries such as the terminal and the code editor.
- **Its interface part runs on this computer's desktop app only.** Chef never loads interface code from a remote server, and the phone app loads none.
- **Its daemon part needs Node.js 22.15 or later.** The desktop app includes one.
