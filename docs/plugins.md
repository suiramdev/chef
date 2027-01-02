# Chef plug-ins

A Chef plug-in adds to Chef, or changes it: pages, tabs and buttons of its own, any component, button or function Chef's interface already has, and the daemon, the background process that runs missions. It can also [give agents tools](#add-a-tool-for-agents) and skills. This page is for people who write one.

> The plug-in API is new. It is at version 0.1, and can change until 1.0. [#308](https://github.com/suiramdev/chef/issues/308) lists what comes next.

## Ask Chef to write one

Choose **Marketplace › Plug-ins › Create a plug-in**, and pick an idea or describe your own. Chef opens a new mission with the request written, and sends nothing until you do. You can also describe the change in any mission: "Ask me before the Stop button stops an agent." The agent uses Chef's **build-plugin** skill to find the button, write the plug-in, and check it against your version of Chef. It tells you which folder to add in **Marketplace › Plug-ins › Add plug-in**. Only you turn it on: see [What an agent can do](#what-an-agent-can-do).

## Get the command

`chef-plugin` creates, builds and checks plug-ins. It needs Node.js 22.15 or later, and comes with the SDK, [`@usechef/plugin-sdk`](https://www.npmjs.com/package/@usechef/plugin-sdk) on npm:

```sh
npx @usechef/plugin-sdk new my-plugin
cd my-plugin
npm install
npm run dev
```

The folder's name becomes the plug-in's `id`. Once the SDK is installed there, run the commands below with `npx`, such as `npx chef-plugin find reconnect`. Outside a plug-in's folder, use `npx @usechef/plugin-sdk` instead of `npx chef-plugin`: the package named `chef-plugin` on npm isn't the SDK.

| Command                      | Effect                                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `chef-plugin new <folder>`   | Creates a plug-in in TypeScript, with an interface part. `--part app --part daemon` adds both                    |
| `chef-plugin dev [folder]`   | Builds `src` again on each change                                                                                |
| `chef-plugin build [folder]` | Builds `src/app` and `src/daemon` into the files `package.json` names                                            |
| `chef-plugin check [folder]` | Names each override that doesn't work in a version of Chef, and fails if there is one. See [Check it](#check-it) |
| `chef-plugin find <words>`   | Finds [addresses](#find-the-address-of-a-part) in the interface and the daemon                                   |

Chef's `plugin-sdk` folder has the same command, for this version of Chef. Its `new` copies the SDK into the plug-in's `vendor` folder, so it needs nothing from npm.

Open **Marketplace › Plug-ins › Add plug-in** and enter the folder's full path. From then on, Chef loads each build by itself, while the plug-in is on. If a build doesn't start, the previous one keeps running and Chef says why.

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
    "sdk": "^0.1.7",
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
import { definePlugin } from "@usechef/plugin-sdk/app";
import { createElement as h } from "react";

export default definePlugin((chef) => {
  chef.page({
    id: "hello",
    title: "Hello",
    sidebar: true,
    component() {
      const missions = chef.useMissions();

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
  --external:@usechef/plugin-sdk/app "--external:@usechef/ui/*"
```

Chef provides `react`, `react-dom`, `react/jsx-runtime`, `@usechef/plugin-sdk/app` and every module of `@usechef/ui`. Bundle anything else. The SDK has types for all of them: `import type { Mission } from "@usechef/plugin-sdk/app"`.

Analytics is a plug-in too, and uses nothing this page doesn't describe: see `packages/plugin-analytics`.

## Start from an example

The `examples` folder next to `bin` has a short, working plug-in for each common job. A test types, checks and builds every one of them against each version of Chef.

| Example            | What it does                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `page.tsx`         | A page that shows missions in columns, and how each one ended                                |
| `mission-tab.tsx`  | A tab with the mission's branches                                                            |
| `button.tsx`       | Buttons in the message composer, at the top of a mission and in a message's menu             |
| `pins.tsx`         | Pinned missions: a menu item, a mark on the row, a sidebar section and settings              |
| `areas.tsx`        | A sidebar with only active missions, a line above the home page and a smaller mission header |
| `confirmation.tsx` | A question before **Stop agent** stops the agent                                             |
| `look.tsx`         | Warm colors in the light and dark themes                                                     |
| `mission-rule.ts`  | A rule in the daemon that refuses or changes missions before they start                      |
| `agent-tool`       | A tool and a skill for agents, saved data, and a page that shows it                          |

Copy a `.tsx` file to `src/app.tsx`, or a `.ts` file to `src/daemon.ts`. `agent-tool` is a whole plug-in: create one with both parts, then copy its files over and merge the two `package.json`.

## Add pages, tabs, buttons and sections

These calls stay the same within a major version of the SDK. Make them while the plug-in starts. Each `id` is lowercase letters, digits and `-`.

| Call                                                          | Effect                                                                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `chef.page({ id, title, icon, sidebar, component })`          | A page that opens as a tab, at `/plugins/<plug-in id>/<id>`. `sidebar: true` adds a link to it. `icon` is optional                          |
| `chef.missionTab({ id, title, component })`                   | A tab in the mission's sidebar, after Activity, Changes and Files. `component` gets the current [`mission`](#read-chefs-data-and-act-on-it) |
| `chef.button("composer", { id, label, icon, onPress })`       | A button in every message composer. `onPress` gets `{ draft, projectId, missionId, agentId }`                                               |
| `chef.button("mission-header", { id, label, icon, onPress })` | A button at the top of a mission. `onPress` gets `{ mission }`                                                                              |
| `chef.button("mission-menu", { id, label, icon, onPress })`   | An item in every menu of a mission. `onPress` gets `{ mission }`                                                                            |
| `chef.button("message-menu", { id, label, icon, onPress })`   | An item in the **⋯** menu of a message. `onPress` gets `{ message, missionId, agentId }`                                                    |
| `chef.section("sidebar", { id, title, component })`           | A section in the sidebar, between **Agents** and **Missions**. The user can close it                                                        |
| `chef.section("settings", { id, title, component })`          | A section on your plug-in's own page in **Settings**, which Chef adds with the first one                                                    |
| `chef.missionBadge({ id, title, useBadge })`                  | A small status on a mission's row and in its details. See [Show a status on missions](#show-a-status-on-missions)                           |
| `chef.toolCard({ tool, component })`                          | Draws the calls to a tool among the agent's thoughts in the desktop app. `component` gets `{ call, missionId }`                             |

- A tool card shows with the agent's thoughts: hover over the typing bubble, or open the sidebar's Activity tab. See [Add a tool for agents](#add-a-tool-for-agents).
- `icon` is a component that gets a `className`. Put it on your `<svg>`, and draw with `currentColor`.
- `sidebar: "more"` puts the link under **More** instead, for a page people open less often.
- `address: "menu"` gives a page the short address `/menu`. If Chef or a plug-in higher in the order already has it, the page keeps its usual address, so read it from `chef.href` instead of writing it yourself.
- A page's component gets `path`: what follows its address. `chef.open({ type: "page", id: "hello", path: "today" })` shows it with `path` set to `today`, in the same tab.
- `draft.text` is the message being written, and `draft.setText(text)` changes it. Mentions in the text you keep stay.
- `chef.AgentAvatar` draws an agent, from its `agentId`. With `null`, it draws nothing.
- A mission's menu is the same everywhere: its row in the sidebar, by right-click or **⋯**, its header, the Archived lists, and missions of connected servers. `mission.archived` says whether it is archived. Deleting stays last.
- `message` is `{ id, serverId, sentBy, text, sentAt }`. `sentBy` is `{ type: "user" }`, `{ type: "agent", agentId }` or `{ type: "chef" }`, and `agentId` is `null` in a mission with no agent. In a mission, `missionId` is set. In a chat with an agent, `agentId` is.
- `chef.open({ type: "plugin-settings" })` opens your page in Settings. The plug-in's **⋯** menu in the Marketplace links to it too.

### Show a status on missions

```jsx
chef.missionBadge({
  id: "review",
  title: "Review",
  useBadge(mission) {
    const reviews = useReviews();

    return reviews[mission.id] ? { label: "Approved", icon: CheckIcon, tone: "success" } : null;
  },
});
```

- `useBadge` is a hook: it can use other hooks, and the row changes when they do. Return `null` to show nothing.
- `tone` is `neutral`, `success`, `warning` or `danger`. Without it, it is `neutral`.
- The row has room for the icon only. Chef shows `title` and `label` when the pointer is on it, in the mission's details, and to screen readers: "Review: Approved".
- It runs for every row, so read what you need once and share it, as `pins.tsx` does. Don't send a request per mission.
- A conversation that names a mission shows no badge.

## Replace the sidebar, the home page or the mission header

`chef.area(place, { component })` draws your component instead. It stays the same within a major version of the SDK.

```jsx
chef.area("home", {
  component: ({ Original }) => (
    <>
      <Summary />
      <Original />
    </>
  ),
});
```

| Place              | What your component gets, next to `Original`                                                | What stays Chef's                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `"sidebar"`        | `collapsed`: whether only the narrow strip shows                                            | The logo, the button that hides the sidebar, and the sidebars of Marketplace and Settings |
| `"home"`           | `projectId`: the project the user chose, or `null`                                          | The tab around it                                                                         |
| `"mission-header"` | `mission`, `sidebarOpen` and `setSidebarOpen(open)`, for the mission's sidebar on the right | The conversation and the sidebar below it                                                 |

- **`Original` draws Chef's own version**, with its data and what other plug-ins add to it. It takes no props. Render it to add around it, show it only sometimes, or leave it out to replace it.
- **When several plug-ins replace the same area**, the first one in [the order](#when-several-plug-ins-change-the-same-part) is outermost, and its `Original` is the next one's version. If it leaves `Original` out, the others don't show.
- **If your component throws**, Chef shows what `Original` would, and the error is on your plug-in's row in the Marketplace.
- `"home"` is also where **New mission** leads. Without `Original`, give the user another way to start one, such as `chef.startMission`.
- Without `Original`, what plug-ins add there goes too: links, sections and badges in the sidebar, or buttons in the header.
- The sidebar and the home page are columns. Give what can grow `flex: 1`, `min-height: 0` and `overflow-y: auto`.
- For the keyboard and screen readers, put the sidebar's links in a `<nav>` with an `aria-label`, and the mission's name in an `<h1>`.

The user can always turn your plug-in off: **Help › Manage Plug-ins** opens the list, whatever the sidebar shows.

## Read Chef's data and act on it

These calls stay the same within a major version of the SDK. The hooks update the page when the data changes.

| Call                                                                 | Effect                                                                                                                            |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `chef.useMissions()`                                                 | A hook: the missions of this computer and every connected server, archived ones included                                          |
| `chef.useProjects()`, `chef.useAgents()`                             | Hooks: the same for projects and agents                                                                                           |
| `chef.useServers()`                                                  | A hook: this computer first, then the servers Chef knows, as `{ id, name, connected }`                                            |
| `chef.startMission({ prompt, projectId, agentId, serverId })`        | Starts a mission in its own worktree, and resolves with it. Only `prompt` is required                                             |
| `chef.sendMessage(missionId, text)`                                  | Sends a message to a mission, as the user                                                                                         |
| `chef.archiveMission(missionId)`, `chef.unarchiveMission(missionId)` | Archives a mission, or brings it back                                                                                             |
| `chef.open(place)`                                                   | Opens `{ type: "mission", missionId }`, `{ type: "new-mission" }`, `{ type: "page", id, path }`, or `{ type: "plugin-settings" }` |
| `chef.href(place)`                                                   | The address of the same places, for a real link: `<a href={chef.href({ type: "new-mission" })}>`                                  |

```jsx
function Waiting() {
  const missions = chef.useMissions().filter((mission) => mission.status === "waiting");

  return missions.map((mission) => (
    <button key={mission.id} onClick={() => chef.open({ type: "mission", missionId: mission.id })}>
      {mission.name}
    </button>
  ));
}
```

| Type      | Fields                                                                                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Mission` | `id`, `serverId`, `name`, `projectId`, `agentId`, `status`, `preparing`, `lastRun`, `unread`, `archived`, `lastActivityAt`, and `workspaces`, a list of `{ repositoryId, branch, path }` |
| `Project` | `id`, `serverId`, `name`, `archived`, and `repositories`, a list of `{ id, name, path }`                                                                                                 |
| `Agent`   | `id`, `serverId`, `name`, `title`, `description`, `archived`                                                                                                                             |

- `status` is `idle`, `working`, or `waiting` when the mission needs the user. `projectId` is `null` for a mission without a project, and `agentId` is `null` for a mission with no agent.
- `preparing` is `true` while Chef gets a run ready, before the agent starts: it creates the mission's worktree, for example. `status` is `working` then.
- `lastRun` is [how the last run ended](#how-the-last-run-ended).
- `serverId` says which server something is on. This computer's is `local`.
- An action goes to the server that has the mission, project or agent you name. `startMission` takes `serverId` for a mission with neither, and starts on this computer without it. A mission's project and agent must be on the same server.
- An action does what the user would do in Chef: the same settings, permissions and [named operations](#named-operations). It rejects with a message to show when Chef or a plug-in refuses.
- `path` is a folder on that server, not always on this computer.

### How the last run ended

A run is what an agent does with one message, until it stops. `mission.lastRun` is `{ result, endedAt }` for the last run that ended. `endedAt` is a date as text, like `lastActivityAt`.

| `result`      | The run                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `completed`   | Went to its end. It doesn't say that the work is right                                            |
| `failed`      | Stopped on an error, such as a worktree Chef couldn't create or a model provider that refused     |
| `stopped`     | Was stopped by someone, also by archiving the mission                                             |
| `interrupted` | Was cut short because Chef closed or crashed. After a crash, `endedAt` is when Chef started again |

- It is `null` when no run has ended yet, and `undefined` when the mission's server has an older Chef that doesn't say. `preparing` works with those servers too.
- While a new run is going, it keeps the result of the one before. Look at `status` first: a mission that failed and is being retried is `working`, with `lastRun.result` at `failed`.
- If a mission has several conversations, it is the run that ended last in any of them. The agents a run calls for help don't count.
- Archived missions keep it. After a rewind, it is the last run still in the conversation. A fork starts with the last run it copied.

```js
const failed = chef
  .useMissions()
  .filter(({ status, lastRun }) => status === "idle" && lastRun?.result === "failed");
```

`preparing` and `lastRun` work in the interface and in the daemon.

### Chef's own format

When these aren't enough, a plug-in can read and send what Chef itself does. It is Chef's internal protocol, in `packages/protocol`, and can change in any release.

| Call                    | Effect                                                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chef.useSnapshot()`    | A hook: the projects, missions, agents and activity Chef shows, kept up to date. In a mission, it is the data of that mission's server. `null` until loaded |
| `chef.useSnapshots()`   | A hook: the same for this computer and every connected server, as a list                                                                                    |
| `chef.request(command)` | Sends a command to the daemon and resolves with its reply. It rejects when the daemon refuses                                                               |

## Style it

- `chef.styles(css)` applies only to the elements your plug-in creates, and to Chef's components it gives a `className`. A rule for `button` leaves Chef's buttons alone.
- `chef.globalStyles(css)` applies to all of Chef, for a theme. **Show what it changes** tells the user about it.
- Use Chef's theme variables, such as `var(--foreground)`, `var(--muted-foreground)` and `var(--border)`. They follow the light and dark themes, and `.dark` is on the page's root in the dark one.
- Chef's own class names, such as `ring` or `hidden`, also work on your elements. Don't reuse one for something else, or both apply. Only the ones Chef uses itself have styles, and that changes between releases, so write the styles you depend on.
- `chef.styles` renames your `@keyframes`, so use `animation` without `var()` in it. It refuses `@font-face`, `@property` and `@scope`, which can't be kept to one plug-in: put those in `chef.globalStyles`.
- To write the CSS in its own file, bundle it as text: `--loader:.css=text`.

## Find the address of a part

Everything in the interface has an address, such as `desktop:app/LayoutView#LayoutView/Button[Reconnect]`. It gives the file, the component, and for an element its tag and label.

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

- Render `Original`, not the component imported from `@usechef/ui`, inside an override of that same component. Otherwise it draws itself forever.
- A hook, such as `useMissionMenu`, is a function: `chef.function` can change what it returns. An override of a hook may use hooks itself.
- `chef.press` acts on clicks. A menu that opens as soon as the pointer is down needs `chef.element`.
- The addresses, props and functions behind them are Chef's own code. They can change in any release.

## Change the daemon

The daemon part runs in Chef's daemon, so it applies to work started from the desktop, from [the phone](#on-the-phone) and by an agent. Add `"daemon": "dist/daemon.js"` to the `chef` section, and `"type": "module"` to `package.json` (or name the file `.mjs`).

```js
import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.start", async (next, mission) => {
    if (mission.prompt.includes("production")) throw new Error("Ask the team first");

    return next({ ...mission, prompt: `${mission.prompt}\n\nRun the tests.` });
  });

  chef.method("count", async () => (await chef.storage.get("count")) ?? 0, { access: "read" });
});
```

| Call                                                | Effect                                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `chef.operation(name, override)`                    | Wraps a [named operation](#named-operations). Its name, input and result stay the same within a major version                |
| `chef.function(address, override)`                  | Runs `override(next, ...args)` instead of a daemon function or a service's method                                            |
| `chef.method(name, run, { access })`                | A method your interface part can call                                                                                        |
| `chef.emit(name, data)`                             | Sends an event to your interface part                                                                                        |
| `chef.tool({ name, description, parameters, run })` | A tool for agents. See [Add a tool for agents](#add-a-tool-for-agents)                                                       |
| `chef.skills(folder)`                               | A folder of skills for agents. See [Bring a skill for agents](#bring-a-skill-for-agents)                                     |
| `chef.storage`                                      | `get`, `set`, `delete` and `keys`. Holds anything JSON can                                                                   |
| `chef.secrets`                                      | `get`, `set` and `delete`. Holds text, encrypted with the same key as Chef's own secrets                                     |
| `chef.background(run, { everyMs })`                 | Runs `run(signal)` once the plug-in has started, and again `everyMs` after each run if you set it. Stop when `signal` aborts |
| `chef.onDispose(callback)`, `chef.signal`           | Clean up when the plug-in is turned off or replaced                                                                          |

Call `operation`, `function`, `method`, `tool`, `skills` and `background` while the plug-in is being set up. Setup has 5 seconds: move slow work to `chef.background`.

### Read missions, projects and agents

`await chef.missions()`, `await chef.projects()` and `await chef.agents()` give the [same types](#read-chefs-data-and-act-on-it) as the interface's hooks, for this server only. There, `serverId` is always `local`. Call them each time you need them.

### Named operations

| Name                | Input                                                                                                                              | `next` gives              | You can't change                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------- |
| `mission.start`     | `prompt`, `projectId`, `agentAccountId`, `ownerBotId`, `model`, `effort`, `approvalMode`, `mode`, `context`, branches, `startedBy` | `{ id, projectId, name }` | `startedBy`                                     |
| `mission.archive`   | `missionId`                                                                                                                        | nothing                   |                                                 |
| `message.send`      | `text`, `to`, `sentBy`                                                                                                             | nothing                   | `to`, `sentBy`                                  |
| `changes.commit`    | `missionId`, `repositoryId`, `message`, `amend`, `push`                                                                            | `{ commit }`              | `missionId`, `repositoryId`                     |
| `pull-request.open` | `from`, `title`, `body`, and what the next list says                                                                               | `{ number, url }`         | `from`, and the mission or repository it is for |

```js
chef.operation("changes.commit", async (next, input) => {
  if (input.message.length < 10) throw new Error("Say what this commit changes");

  const { commit } = await next({ ...input, message: `feat: ${input.message}` });

  await announce(commit);
});
```

- **Change it:** pass a different input to `next`. Chef checks it like any other request. What you can't change stays as it was, without an error.
- **Refuse it:** throw an error before you call `next`. The person or the agent sees its message with your plug-in's name.
- **Follow it:** do your work after `await next(input)`. An error there is reported too, but what Chef did stays.

Call `next` once.

An override applies to the desktop, [a paired phone](#on-the-phone) and Chef's own tools for agents. It runs after Chef has checked that whoever asks may do it. What each name covers:

- `mission.start` covers new missions, also the ones agents start. Forking a mission isn't one. `startedBy` says whether a user, a mission or an agent's chat asked for it.
- `mission.archive` runs once per mission. Unarchiving isn't covered, and neither is archiving a project.
- `message.send` covers messages from the user and between agents, to a mission or to an agent's chat. `to` and `sentBy` say which. The first prompt of a mission belongs to `mission.start`. Answers to an agent's question, and what Chef itself tells an agent, aren't covered. Mentions in the text you keep stay.
- `changes.commit` covers the commits people make in a mission's **Changes** tab. With `push`, Chef pushes in the same step.
- `pull-request.open` covers pull requests and merge requests. From a mission, `from` is `"mission"` and the input has `missionId` and `repositoryId`. From **Contributions**, `from` is `"branch"` and it has `repository`, `base`, `head`, `draft`, `reviewers`, `assignees`, `labels` and `milestone`. `url` is `null` when the forge doesn't give it.

An agent that runs `git commit` or `gh pr create` in its terminal doesn't go through Chef, so no override hears of it. Use a Git hook or a rule on the forge for that.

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
import type { PluginApi } from "@usechef/plugin-sdk/daemon";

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

The daemon part can give agents tools. They work whichever coding CLI runs the agent:

```js
// daemon
chef.tool({
  name: "stir_pot",
  label: "Stir the pot",
  description: "Stir the pot.",
  parameters: { type: "object", properties: { by: { type: "number" } }, required: ["by"] },
  async run({ by }, { signal }) {
    const total = await pot.stir(Number(by), signal);

    chef.emit("stirred", total);

    return `Stirred ${total} times`;
  },
});
```

| Field         | Meaning                                                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `name`        | Lowercase letters, digits and `_`, starting with a letter, 64 characters at most. A plug-in can't have two with the same name |
| `label`       | A short title for people. Optional                                                                                            |
| `description` | What the tool does. Agents read it to decide when to call it                                                                  |
| `parameters`  | A JSON Schema of the input                                                                                                    |
| `run`         | Gets the input and `{ signal }`, and returns the answer. Stop when `signal` aborts                                            |

- The agent gets what `run` returns as text: a string as it is, anything else as JSON. If `run` throws, it gets the error's message.
- Calls follow the mission's approval mode: in **Ask** mode, Chef asks the user before it runs the tool. In the other modes the tool itself decides what agents may do with the plug-in, including in missions started from a paired device or by a member.
- Chef doesn't check the input against `parameters`, so check it yourself. In TypeScript, `chef.tool<Input>` gives it a type.
- `run` doesn't know which mission calls it. If that matters, ask for it in `parameters`, such as the folder the agent works in.
- When the tool calls `chef.emit`, every open page that listens is updated.
- If Chef has a tool with the same name, agents get Chef's. Choose a name of your own.
- Sub-agents don't have it.
- The tool comes and goes with the plug-in's switch, in new conversations.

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

### Bring a skill for agents

A tool's description says what it does. A skill says when to use it, and how your tools work together, so that agents other than the one that wrote the plug-in use it well. Put it in `skills/<name>/SKILL.md`, and announce the folder from the daemon part:

```js
chef.skills("../skills");
```

- Start `SKILL.md` with a `name` and a `description`. Agents see only these two until they read the file, so the description says when the skill applies.
- The path starts from the built daemon file, such as `dist/daemon.js`, not from `src`. It can also be a full path or a `file:` URL.
- If a skill with the same name is already there, that one is used. Choose a name of your own.
- The skill comes and goes with the plug-in's switch, in new conversations. It isn't on the Skills page or in the `/` menu, and an agent limited to chosen skills doesn't get it.
- To publish the plug-in, add `skills` to `files` in `package.json`.

## On the phone

The phone app runs no plug-in code. It sends commands to the servers it is paired with, and plug-ins run there:

| Part             | On the phone                                                                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Daemon part      | Works. Your overrides apply to what the phone asks for, and what you refuse shows your message with your plug-in's name                                      |
| Tools and skills | Work. Agents on the server have them. Each call is an ordinary step, such as "Used stir_pot", without your card. Opening the step shows its input and output |
| Interface part   | Doesn't show: no pages, mission tabs, buttons, menu items, sections, badges, tool cards, styles or changes to Chef's interface                               |

So that your plug-in is useful there too:

- **Return text that makes sense by itself** from a tool: "Stirred 3 times", not "Done" with the rest in the card. It is also what the agent reads.
- **Give a tool a clear name.** The phone shows its `name`, not its `label`.
- **Write errors that say what to do.** For something an override refuses, the message is all the person sees: "Ask the team before you change production", not "Not allowed".
- **Put a rule in the daemon part**, not in the interface part. A button you change with `chef.press` stops nobody on the phone.
- **Don't make a page the only way** to set up the daemon part or to see its result. Give agents a tool for it, for example.

A phone can turn a plug-in on or off if its access includes `admin`. With less, it can read the list but not change it. The change applies to the server at once, whichever device makes it, and the desktop app there follows: see [When something fails](#when-something-fails) for what it does with open files.

## Check it

Named operations, everything in [Add pages, tabs, buttons and sections](#add-pages-tabs-buttons-and-sections), the [areas you can replace](#replace-the-sidebar-the-home-page-or-the-mission-header), and the [data and actions](#read-chefs-data-and-act-on-it) stay the same within a major version of the SDK. Every other address can change in any release of Chef. Each release publishes the list of its override points, as `override-points.json`, and `chef-plugin check` compares a plug-in with it:

```sh
chef-plugin check                  # the Chef the command came with, or the latest release
chef-plugin check --chef 0.4.0     # one release
chef-plugin check --chef latest
```

It fails when an address doesn't exist, when its fingerprint changed, when several parts share an address without a fingerprint, when the plug-in imports a module Chef doesn't provide, and when it needs another version of the SDK.

It reads the built code, and doesn't run it. An address put together from pieces, such as `"desktop:" + name`, isn't checked: write each one as a single text. It doesn't tell whether the override still does the right thing, and it can't see a change inside a function whose arguments stayed the same.

## Updates

A package from npm or Git updates when the user accepts it. Before that, Chef downloads the new version without running any of its code or install scripts, and shows which parts it adds or removes, which addresses it starts or stops changing, and whether it works in this version of Chef.

A new version that adds an interface or a daemon part leaves that part off. The rest of the plug-in keeps working, and the Installed tab has a **Turn on new part** button. The same goes for a folder on this computer.

## Publish it

1. Fill in `description`, `license` and `repository` in `package.json`, and raise `version`.
2. Run `chef-plugin check --chef latest`.
3. Run `npm publish`. It builds `dist` first. People install it with `npm:` and its name, or with the link of its npmjs.com page.

The license is your choice, open source or not. Chef's own license doesn't apply to your plug-in, even with code from the SDK or its examples in it: see the [plug-in exception](../PLUGIN-EXCEPTION.md). Other code you copy from Chef stays under the AGPL.

To share it with Git instead, keep the plug-in at the root of the repository, run `chef-plugin build` and commit `dist` with the rest. Chef doesn't build what it installs, and refuses a plug-in whose built files are missing. `chef-plugin check` says when `dist` isn't built from your latest code.

The Marketplace lists plug-ins from [chef-catalog](https://github.com/suiramdev/chef-catalog). Open a pull request there to propose yours.

Its [`examples`](https://github.com/suiramdev/chef-catalog/tree/main/examples) folder has three whole plug-ins to try and to copy from: a mission board, house rules, and a decision log. The Marketplace tags such a plug-in **Example**.

## When several plug-ins change the same part

They apply in order, the first one outermost. If that one doesn't render `Original` or call `next`, the others have no effect there. A new plug-in goes last, so what already works stays.

The Installed tab says which plug-ins change the same part. To choose which goes first, open **⋯ › Change order…**. Pages, tabs, buttons, menu items, sections and badges follow the same order.

## Plug-ins that come with Chef

Analytics ships inside Chef, so it needs no install and no network, and it updates with Chef. The user can turn it off in Marketplace › Plug-ins › Installed, but can't remove it, and another plug-in can't take its `id`. Everything else on this page applies to it as well.

To add one, put it in `packages`, give it a `chef` section, and list it in `apps/daemon/tooling/build.mjs`, which builds it into the daemon. `tooling/check-imports.mjs` keeps it to what Chef gives every plug-in. Chef assumes these plug-ins start: they alone don't lead to safe mode.

## When something fails

- **A component that throws** is replaced by Chef's own, also one that replaces an area. A page, tab or section that throws says so, a badge that throws goes away, and the rest of Chef keeps working.
- **A button, menu item or function that throws** stops there. Chef doesn't run the original, which may already have done part of the work.
- **A daemon override that throws** stops the operation, and the error names the plug-in. If it throws before calling `next`, nothing was saved. If it throws after, Chef had already done its part, which stays, and the error says so. Chef never tries again with the original.
- **A daemon part that doesn't let the daemon start** twice in a row is left out of the next start, with every other daemon part. They stay off until you choose **Turn plug-ins back on** in Marketplace › Plug-ins.
- **A plug-in that doesn't let Chef start** within 15 seconds puts Chef in safe mode, where no plug-in interface loads. The next start tries again.

**Help › Manage Plug-ins** opens the list of plug-ins to turn one off, even when a plug-in hides the links to it. If that doesn't work either, use safe mode: **Help › Restart in Safe Mode**, or start Chef with `--safe-mode`. It turns daemon parts off too. For a daemon without the desktop app, start it with `CHEF_SAFE_MODE=1`.

When a plug-in is off, its open pages say that they are gone and can be closed, and a mission that showed its tab goes back to Activity.

Turning on or off a plug-in that changes existing parts redraws the interface. Open tabs and unsent messages stay. Chef asks you to save open files first, also when another device made the change. A plug-in that only adds pages, tabs, buttons, sections, badges or styles, or replaces areas, comes and goes without a redraw.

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
- **Its interface part runs on this computer's desktop app only.** Chef never loads interface code from a remote server, and the phone app loads none: see [On the phone](#on-the-phone).
- **Its daemon part needs Node.js 22.15 or later.** The desktop app includes one.
