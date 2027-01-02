import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { BuiltinSkill } from "./builtin";

const sdk = fileURLToPath(new URL("../plugin-sdk", import.meta.url));

const command = `node ${JSON.stringify(`${sdk}/bin/chef-plugin.js`)}`;

const pathStart = process.platform === "win32" ? "its drive, such as `C:/`, never `/c/`" : "`/`";

const buildPlugin: BuiltinSkill = {
  name: "build-plugin",
  description:
    "Build or change a Chef plug-in: change any button, component or behavior of the Chef app itself, add a page, tab, button, menu item, sidebar section, mission status, settings or theme to it, replace its sidebar, home page or mission header, or change how its daemon starts missions. Use when the user asks to change, extend or restyle Chef, or to fix or publish a Chef plug-in. Not for the user's own projects.",
  content: `# Build a Chef plug-in

A plug-in changes Chef itself. It is a folder on this computer with an interface part, a daemon part, or both. The user turns it on, never you.

## Tools

This version of Chef comes with its plug-in SDK. Run its command with Node.js 22.15 or later:

\`\`\`sh
${command} --help
\`\`\`

Below, \`chef-plugin\` stands for \`${command}\`. It checks against this version of Chef.

The guide is ${JSON.stringify(`${sdk}/README.md`)}. It lists every call, how to style, and what fails how. Read the sections you need before you write code. Don't guess a call that isn't in it.

## 1. Agree on the change

Say in one sentence what will change and where. Ask only when two readings would give different plug-ins, or when the request doesn't say what to build.

## 2. Pick the example to start from

Each one is short, complete, and checked with this version of Chef. They are in ${JSON.stringify(`${sdk}/examples`)}. Read the closest one, and only that one:

| To                                             | Read                 | It uses                                      |
| ---------------------------------------------- | -------------------- | -------------------------------------------- |
| Add a page                                     | \`page.tsx\`         | \`chef.page\`, live data, links to missions  |
| Add a tab to missions                          | \`mission-tab.tsx\`  | \`chef.missionTab\`                          |
| Add a button to the composer or a mission, or an item to a message's menu | \`button.tsx\` | \`chef.button\` |
| Add to a mission's menu or row, to the sidebar, or a page in Settings | \`pins.tsx\` | \`chef.button\`, \`chef.missionBadge\`, \`chef.section\` |
| Replace the sidebar, the home page or the mission header, or add around them | \`areas.tsx\` | \`chef.area\`, \`Original\` |
| Ask before something Chef already does         | \`confirmation.tsx\` | \`chef.press\`, a dialog                     |
| Change how Chef looks                          | \`look.tsx\`         | \`chef.globalStyles\`, \`chef.element\`      |
| Refuse or change missions before they start    | \`mission-rule.ts\`  | \`chef.operation\` in the daemon part        |
| Save data, or give agents a tool and a skill   | \`agent-tool/\`      | All three parts, \`chef.storage\`, a tool card |

A \`.tsx\` file goes in \`src/app.tsx\`, a \`.ts\` file in \`src/daemon.ts\`. For \`agent-tool\`, create both parts, copy its \`src\` and \`skills\`, and take \`files\`, \`pi\` and \`devDependencies\` from its \`package.json\`, keeping the dependencies you have. Then rename everything to the user's words.

To read or act on missions, projects and agents, use \`chef.useMissions\`, \`chef.startMission\` and the other calls in "Read Chef's data and act on it". They stay the same within a major version. \`mission.status\` says what a mission does now, \`mission.preparing\` whether it is still being set up, and \`mission.lastRun\` how its last run ended: \`completed\`, \`failed\`, \`stopped\` or \`interrupted\`. \`lastRun\` keeps the old result while a new run is going, so check \`status\` first. \`chef.useSnapshot\` and \`chef.request\` don't: use them only for what those can't do. \`chef.operation\` also covers archiving a mission, sending a message, committing and opening a pull request: read "Named operations".

For anything else, prefer the smallest call: \`chef.press\` or \`chef.element\` for one button, link or field, then \`chef.component\` or \`chef.function\`. A rule everyone must follow goes in the daemon part, since the phone and agents don't press Chef's buttons.

## 3. Create the folder

Put it where the user wants it. Otherwise use \`~/chef-plugins/<id>\`. Never use Chef's data folder, nor this mission's own folder or worktree: they can be deleted. The folder's name becomes the plug-in's id: lowercase letters, digits and \`-\`.

\`\`\`sh
chef-plugin new <folder>                          # interface only
chef-plugin new <folder> --part daemon            # daemon only
chef-plugin new <folder> --part app --part daemon # both parts
cd <folder> && npm install
\`\`\`

To change an existing plug-in, work in its own folder and keep its \`id\`.

## 4. Find the address

Only for a part Chef already has:

\`\`\`sh
chef-plugin find reconnect
chef-plugin find daemon: thread-manager start
\`\`\`

Search for the words on the button, then for the file or component. Each result ends with a fingerprint, such as \`@1c9e4f\`, and gives the source file. Copy the whole address, fingerprint included, as one text in the code. Never invent one.

- An address with a \`/\` after the \`#\` is an element: use \`chef.press\` or \`chef.element\`. Any other is a function or a component.
- Read the source file before you override a function or a component, to know its arguments or props. It is in https://github.com/suiramdev/chef, at the tag of this version.
- When several results fit, or none does, ask the user to choose **Help › Inspect Interface** in Chef, click the part, and paste the address it copies.

## 5. Write it

- Edit \`src\`, not \`dist\`.
- Keep Chef's own behavior unless the user asked to replace it: render \`Original\`, call \`next\`.
- Use Chef's components from \`@usechef/ui\` and its theme variables, so it fits light and dark.
- Bundle everything else. Chef only provides React, \`@usechef/ui\` and the SDK.
- Clean up timers and listeners with \`chef.onDispose\`.
- Show what happens when there is no data yet, and when a call fails.

If it gives agents a tool, also give them a skill that says when to use it, as \`agent-tool\` does: \`skills/<name>/SKILL.md\`, announced by the Pi part with \`resources_discover\`. Other agents know the plug-in only through its tools and this skill. Read "Bring a skill for agents" in the guide.

## 6. Check it

\`\`\`sh
npx tsc
chef-plugin check <folder>
chef-plugin build <folder>
\`\`\`

\`check\` names each override that doesn't work and says why. Fix every one, and don't hand over a plug-in that doesn't pass.

## 7. Hand it over

Never turn a plug-in on, install one, or make Chef do it: not through its socket, its database, its data folder, a script or its window. A plug-in has all of the user's permissions, so the decision is theirs, even when they ask you to finish the job.

Tell the user:

- what it changes, and anything it can do that they may not expect, such as sending data elsewhere or starting work;
- to open **Marketplace › Plug-ins › Add plug-in** and enter the folder's full path, if it isn't there yet. Write the path on its own line, starting with ${pathStart}, without quotes or \`\\\` before spaces;
- what to try to see the change.

Once they turned it on, Chef loads each new build of that folder by itself, so say when you build. A part you add later stays off until they turn it on. A new tool or skill reaches agents in new conversations. If a build doesn't start, Chef keeps the last one and says why on the Installed tab: ask the user for the message.

## Publish

Only when the user asks. Read "Publish it" in the guide, prepare the package, and let the user run \`npm publish\`. To share it with Git instead, commit \`dist\` too: Chef doesn't build what it installs.
`,
};

export const pluginSkills: ReadonlyArray<BuiltinSkill> = existsSync(sdk) ? [buildPlugin] : [];
