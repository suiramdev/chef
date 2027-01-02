import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ProjectMenuView } from "../../../../src/renderer/pages/settings/ui/ProjectActionsView";
import {
  AddRepositoryButton,
  EditProjectButton,
  NewMissionLink,
  ProjectNotFound,
  ProjectSettingsView,
  RepositoryRow,
} from "../../../../src/renderer/pages/settings/ui/ProjectSettingsView";
import { RelocateRepositoryDialogView } from "../../../../src/renderer/pages/settings/ui/RelocateRepositoryDialogView";
import { WorktreeSetupSettingView } from "../../../../src/renderer/pages/settings/ui/WorktreeSetupSettingView";

const relocate = (
  <RelocateRepositoryDialogView name="chef" open={false} onOpenChange={fn()}>
    {null}
  </RelocateRepositoryDialogView>
);

const meta = {
  title: "Settings/Project settings",
  component: ProjectSettingsView,
  args: {
    name: "Chef",
    archived: false,
    summary: "2 repositories",
    icon: <IconKnowledge />,
    newMission: <NewMissionLink projectId="chef" />,
    editProject: <EditProjectButton />,
    addRepository: <AddRepositoryButton />,
    menu: (
      <ProjectMenuView
        name="Chef"
        archived={false}
        onRestore={fn()}
        onArchive={fn()}
        onDelete={fn()}
      />
    ),
    onRestore: fn(),
    worktrees: (
      <WorktreeSetupSettingView
        repositoryName="chef"
        files=".env"
        command="bun install"
        saving={false}
        error={undefined}
        onSave={fn()}
      />
    ),
    children: (
      <>
        <RepositoryRow
          icon={<IconKnowledge />}
          name="chef"
          path="/Users/sam/code/chef"
          remoteUrl="https://github.com/chef/chef.git"
          remote="GitHub · chef/chef"
        >
          {relocate}
        </RepositoryRow>
        <RepositoryRow
          icon={<IconKnowledge />}
          name="notes"
          path="/Users/sam/code/notes"
          remoteUrl={null}
          remote=""
        >
          {null}
        </RepositoryRow>
      </>
    ),
  },
} satisfies Meta<typeof ProjectSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoRepositories: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
    await expect(canvas.getByText("GitHub · chef/chef")).toBeVisible();
  },
};

export const NoRepositories: Story = {
  args: { summary: "No repositories", children: undefined },
};

export const Archived: Story = {
  args: { archived: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Restore" }));
    await expect(args.onRestore).toHaveBeenCalledOnce();
  },
};

export const NotFound: Story = { render: () => <ProjectNotFound /> };
