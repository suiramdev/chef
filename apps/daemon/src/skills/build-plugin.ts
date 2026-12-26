import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { BuiltinSkill } from "./builtin";

const sdk = fileURLToPath(new URL("../plugin-sdk", import.meta.url));

const command = `node ${JSON.stringify(`${sdk}/bin/chef-plugin.js`)}`;

const buildPlugin: BuiltinSkill = {
  name: "build-plugin",
  description:
    "Build or change a Chef plug-in: change any button, component or behavior of the Chef app itself, add a page, tab, button or theme to it, or change how its daemon starts missions. Use when the user asks to change, extend or restyle Chef, or to fix or publish a Chef plug-in. Not for the user's own projects.",
  content: `# Build a Chef plug-in

A plug-in changes Chef itself. It is a folder on this computer with an interface part, a daemon part, or both. The user turns it on, never you.

## Tools

This version of Chef comes with its plug-in SDK. Run its command with Node.js 22.15 or later:

\`\`\`sh
${command} --help
\`\`\`

Below, \`chef-plugin\` stands for \`${command}\`. It checks against this version of Chef.

Read the guide before you write code: ${JSON.stringify(`${sdk}/README.md`)}. It lists every call, how to style, and what fails how. Don't guess a call that isn't in it.

## 1. Agree on the change

Say in one sentence what will change and where. Ask only when two readings would give different plug-ins. Prefer the smallest tool that does it:

1. \`chef.page\`, \`chef.missionTab\`, \`chef.button\` and \`chef.operation\` for something new. They stay the same within a major version.
2. \`chef.press\` or \`chef.element\` for one button, link or field.
3. \`chef.component\` or \`chef.function\` for the rest.

An agent's tools and prompts belong in a Pi extension. The same package can hold one: read "Add a tool for agents" in the guide.

## 2. Create the folder

Put it where the user wants it. Otherwise use a new folder next to their projects, never inside Chef's data folder. Its name becomes the plug-in's id.

\`\`\`sh
chef-plugin new <folder>                          # interface only
chef-plugin new <folder> --part app --part daemon # both parts
cd <folder> && npm install
\`\`\`

To change an existing plug-in, work in its own folder and keep its \`id\`.

## 3. Find the address

\`\`\`sh
chef-plugin find reconnect
chef-plugin find daemon: thread-manager start
\`\`\`

Search for the words on the button, then for the file or component. Each result ends with a fingerprint, such as \`@1c9e4f\`, and gives the source file. Copy the whole address, fingerprint included, as one text in the code. Never invent one.

- An address with a \`/\` after the \`#\` is an element: use \`chef.press\` or \`chef.element\`. Any other is a function or a component.
- Read the source file before you override a function or a component, to know its arguments or props. It is in https://github.com/suiramdev/chef, at the tag of this version.
- When several results fit, or none does, ask the user to choose **Help › Inspect Interface** in Chef, click the part, and paste the address it copies.

## 4. Write it

- Edit \`src/app.tsx\` and \`src/daemon.ts\`, not \`dist\`.
- Keep Chef's own behavior unless the user asked to replace it: render \`Original\`, call \`next\`.
- Use Chef's components from \`@chef/ui\` and its theme variables, so it fits light and dark.
- Bundle everything else. Chef only provides React, \`@chef/ui\` and the SDK.
- Clean up timers and listeners with \`chef.onDispose\`.

## 5. Check it

\`\`\`sh
npx tsc
chef-plugin check <folder>
chef-plugin build <folder>
\`\`\`

\`check\` names each override that doesn't work and says why. Fix every one, and don't hand over a plug-in that doesn't pass.

## 6. Hand it over

Never turn a plug-in on, install one, or make Chef do it: not through its socket, its database, its data folder, a script or its window. A plug-in has all of the user's permissions, so the decision is theirs, even when they ask you to finish the job.

Tell the user:

- what it changes, and anything it can do that they may not expect, such as sending data elsewhere or starting work;
- to open **Marketplace › Plug-ins › Add plug-in** and enter the folder's full path, if it isn't there yet;
- what to try to see the change.

Once they turned it on, Chef loads each new build of that folder by itself, so say when you build. A part you add later stays off until they turn it on. If a build doesn't start, Chef keeps the last one and says why on the Installed tab: ask the user for the message.

## Publish

Only when the user asks. Read "Publish it" in the guide, prepare the package, and let the user run \`npm publish\`.
`,
};

export const pluginSkills: ReadonlyArray<BuiltinSkill> = existsSync(sdk) ? [buildPlugin] : [];
