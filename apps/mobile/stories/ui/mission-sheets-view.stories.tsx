import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { AvatarView } from "../../src/ui/avatar-view";
import { Row } from "../../src/ui/list";
import {
  DeleteMissionsView,
  HandOffView,
  MissionMenuView,
  NoAgentMediaView,
  RenameMissionView,
} from "../../src/ui/mission-sheets-view";

const save = fn();
const remove = fn();

const meta = {
  title: "UI/Mission sheets",
  component: MissionMenuView,
  args: {
    open: true,
    title: "Fix the scaling test",
    single: true,
    canDelete: true,
    onClose: fn(),
    onRename: fn(),
    onToggleRead: fn(),
    onHandOff: fn(),
    onArchive: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof MissionMenuView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Menu: Story = {
  play: async ({ args, userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Rename" }));
    await expect(args.onRename).toHaveBeenCalled();
  },
};

export const UnreadMission: Story = {
  args: { unread: true, extra: <Row icon="terminal" title="Open terminal" onPress={fn()} /> },
};

export const SeveralMissions: Story = {
  args: { title: "3 missions", single: false, canDelete: false },
};

export const Rename: Story = {
  render: () => (
    <RenameMissionView
      open
      name="Fix the scaling test"
      onClose={fn()}
      onName={fn()}
      onSave={save}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(save).toHaveBeenCalled();
  },
};

export const RenameToNothing: Story = {
  render: () => <RenameMissionView open name="" onClose={fn()} onName={fn()} onSave={fn()} />,
};

export const HandOff: Story = {
  render: () => (
    <HandOffView open onClose={fn()}>
      <Row media={<NoAgentMediaView />} title="No agent" trail="check" onPress={fn()} />
      <Row
        media={<AvatarView avatar="fox" size={32} />}
        title="Bug Fixer"
        detail="Finds out why it breaks"
        onPress={fn()}
      />
    </HandOffView>
  ),
};

export const Delete: Story = {
  render: () => (
    <DeleteMissionsView
      open
      name="Fix the scaling test"
      worktrees={1}
      server="Studio"
      onClose={fn()}
      onDelete={remove}
      onArchive={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Delete permanently" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const DeleteSeveral: Story = {
  render: () => (
    <DeleteMissionsView
      open
      count={3}
      server="Studio"
      busy
      onClose={fn()}
      onDelete={fn()}
      onArchive={fn()}
    />
  ),
};
