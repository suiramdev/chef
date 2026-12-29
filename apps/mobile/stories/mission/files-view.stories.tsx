import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  FolderEntryView,
  FolderStatusView,
  MissionFilesView,
  NoMissionFilesView,
} from "../../src/mission/files-view";
import { Chip } from "../../src/ui/controls";

const openFile = fn();
const retry = fn();

const meta = {
  title: "Mission/Files",
  component: MissionFilesView,
  args: {
    repository: "chef",
    onRefresh: fn(),
    children: (
      <>
        <FolderEntryView name="src" kind="folder" open depth={0} onPress={fn()}>
          <FolderEntryView name="pool.ts" kind="file" depth={1} onPress={openFile} />
        </FolderEntryView>
        <FolderEntryView name="tests" kind="folder" depth={0} onPress={fn()} />
        <FolderEntryView name="README.md" kind="file" depth={0} onPress={fn()} />
      </>
    ),
  },
} satisfies Meta<typeof MissionFilesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Tree: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("pool.ts"));
    await expect(openFile).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh files" }));
    await expect(args.onRefresh).toHaveBeenCalled();
  },
};

export const SeveralRepositories: Story = {
  args: {
    choices: (
      <>
        <Chip label="chef" active onPress={fn()} />
        <Chip label="chef-catalog" onPress={fn()} />
      </>
    ),
  },
};

export const FolderStates: Story = {
  args: {
    children: (
      <>
        <FolderEntryView name="src" kind="folder" open depth={0} onPress={fn()}>
          <FolderStatusView state="loading" depth={1} onRetry={fn()} />
        </FolderEntryView>
        <FolderEntryView name="empty" kind="folder" open depth={0} onPress={fn()}>
          <FolderStatusView state="empty" depth={1} onRetry={fn()} />
        </FolderEntryView>
        <FolderEntryView name="private" kind="folder" open depth={0} onPress={fn()}>
          <FolderStatusView
            state="failed"
            error="Chef can’t read this folder."
            depth={1}
            onRetry={retry}
          />
        </FolderEntryView>
      </>
    ),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const EmptyWorkspace: Story = {
  args: { children: <FolderStatusView state="empty-workspace" depth={0} onRetry={fn()} /> },
};

export const NoRepository: Story = { render: () => <NoMissionFilesView reason="no-repository" /> };

export const Locked: Story = { render: () => <NoMissionFilesView reason="locked" /> };
