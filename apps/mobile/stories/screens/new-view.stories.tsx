import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  BranchRowView,
  NewMissionView,
  NoServerView,
  WorkspaceSheet,
} from "../../src/screens/new-view";
import { ComposerView } from "../../src/ui/composer-view";
import { ProjectIconView } from "../../src/ui/project-icon-view";
import { Txt } from "../../src/ui/text";

const pickBranch = fn();
const pickMode = fn();
const addServer = fn();

const meta = {
  title: "Screens/New mission",
  component: NewMissionView,
  args: {
    headline: "What’s cooking today",
    server: "Studio",
    connected: true,
    allowed: true,
    project: "Recipes",
    projectIcon: <ProjectIconView forge="github" />,
    mode: "worktree",
    onServer: fn(),
    onProject: fn(),
    onWorkspace: fn(),
    composer: (
      <ComposerView
        open
        tall
        editorHeight={120}
        written={false}
        model="Claude Opus 4.5 · Auto"
        canSend={false}
        sendLabel="Start mission"
        onAttach={fn()}
        onRephrase={fn()}
        onModel={fn()}
        onSend={fn()}
      >
        <Txt tone="mutedForeground" style={{ padding: 16 }}>
          What would you like to work on?
        </Txt>
      </ComposerView>
    ),
    branches: <BranchRowView title="From" branch="main" onPress={pickBranch} />,
  },
} satisfies Meta<typeof NewMissionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const InAWorktree: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Project/ }));
    await expect(args.onProject).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: /From/ }));
    await expect(pickBranch).toHaveBeenCalled();
  },
};

export const ExistingBranches: Story = {
  args: {
    mode: "branch",
    branches: [
      <BranchRowView
        key="recipes"
        title="recipes"
        branch="feature/scale-ingredients"
        onPress={fn()}
      />,
      <BranchRowView key="api" title="recipes-api" branch="Choose a branch" onPress={fn()} />,
    ],
  },
};

export const WithoutProject: Story = {
  args: {
    project: null,
    projectIcon: <ProjectIconView empty />,
    onServer: undefined,
    onWorkspace: undefined,
    branches: null,
  },
};

export const ServerOffline: Story = { args: { connected: false } };

export const ReadOnly: Story = { args: { allowed: false } };

export const NoServer: Story = {
  render: () => <NoServerView onAdd={addServer} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add a server" }));
    await expect(addServer).toHaveBeenCalled();
  },
};

export const ChoosingWorkspace: Story = {
  args: {
    sheets: <WorkspaceSheet open mode="worktree" onClose={fn()} onMode={pickMode} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: /Existing checkout/ }));
    await expect(pickMode).toHaveBeenCalledWith("checkout");
  },
};
