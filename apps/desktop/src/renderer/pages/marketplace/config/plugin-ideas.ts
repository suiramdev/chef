import { IconAskFirst } from "@pixilui/icons/react/ask-first";
import { IconBook } from "@pixilui/icons/react/book";
import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconKanban } from "@pixilui/icons/react/kanban";
import { IconNote } from "@pixilui/icons/react/note";
import { IconPolicy } from "@pixilui/icons/react/policy";
import { IconTheming } from "@pixilui/icons/react/theming";

export type PluginIdea = {
  readonly icon: typeof IconEdit;
  readonly title: string;
  readonly summary: string;
  readonly request: string;
};

export const pluginIdeas: ReadonlyArray<PluginIdea> = [
  {
    icon: IconKanban,
    title: "Mission board",
    summary: "A page with your missions in columns.",
    request:
      "adds a page with a board of my missions, in columns for the ones that need me, the ones at work and the ones that are done. Each card opens its mission.",
  },
  {
    icon: IconNote,
    title: "Mission notes",
    summary: "A tab in each mission for your own notes.",
    request:
      "adds a Notes tab to each mission, where I write my own notes. Keep them when Chef restarts.",
  },
  {
    icon: IconChecklist,
    title: "Checklist button",
    summary: "Add your usual instructions to a message in one click.",
    request:
      "adds a button to the composer that puts my checklist at the end of the message: run the tests, update the docs, and list what was left out.",
  },
  {
    icon: IconAskFirst,
    title: "Ask before stopping",
    summary: "A question before you stop an agent.",
    request: "asks me to confirm before the Stop agent button stops the agent in a mission.",
  },
  {
    icon: IconTheming,
    title: "Your own colors",
    summary: "A new look for the light and dark themes.",
    request:
      "gives Chef warm paper colors in the light theme and warm dark colors in the dark theme. Keep all text easy to read.",
  },
  {
    icon: IconPolicy,
    title: "Mission rules",
    summary: "Rules every new mission has to follow.",
    request:
      "applies my rules to each mission before it starts: refuse the ones that mention production, and ask the agent to run the tests before it finishes.",
  },
  {
    icon: IconBook,
    title: "Decision log",
    summary: "Agents record what you decide, and look it up later.",
    request:
      "gives agents a tool to record the decisions I make and to look up earlier ones, with a skill that says when to use it, and a page that lists them.",
  },
  {
    icon: IconEdit,
    title: "Something else",
    summary: "Describe the change you want in your own words.",
    request: "",
  },
];
