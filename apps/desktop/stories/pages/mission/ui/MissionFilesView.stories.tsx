import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  FilesErrorView,
  FilesLoadingView,
  FileTreeRowView,
  FileTreeView,
  MissionFilesView,
  NoFilesView,
  NoWorkspaceFilesView,
  WorkspaceNameView,
  WorkspaceOptionView,
  WorkspacePickerView,
} from "../../../../src/renderer/pages/mission/ui/MissionFilesView";

const onActivate = fn();
const onFocus = fn();
const onKeyDown = fn();
const onRetry = fn();
const onWorkspace = fn();

const meta = {
  title: "Mission/Files",
  component: MissionFilesView,
  decorators: [
    (Story) => (
      <div className="flex h-96 w-sm flex-col border">
        <Story />
      </div>
    ),
  ],
  args: {
    workspace: <WorkspaceNameView name="app" />,
    onRefresh: fn(),
    children: <NoFilesView />,
  },
} satisfies Meta<typeof MissionFilesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Tree: Story = {
  args: {
    children: (
      <FileTreeView label="app files" onKeyDown={onKeyDown}>
        <FileTreeRowView
          path="src"
          name="src"
          kind="folder"
          level={1}
          position={1}
          siblings={2}
          expanded
          tabStop
          onActivate={onActivate}
          onFocus={onFocus}
        />
        <FileTreeRowView
          path="src/App.tsx"
          name="App.tsx"
          kind="file"
          level={2}
          position={1}
          siblings={2}
          selected
          onActivate={onActivate}
          onFocus={onFocus}
        />
        <FileTreeRowView
          path="src/theme.ts"
          name="theme.ts"
          kind="file"
          level={2}
          position={2}
          siblings={2}
          unsaved
          onActivate={onActivate}
          onFocus={onFocus}
        />
        <FileTreeRowView
          path="README.md"
          name="README.md"
          kind="file"
          level={1}
          position={2}
          siblings={2}
          onActivate={onActivate}
          onFocus={onFocus}
        />
      </FileTreeView>
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("tree", { name: "app files" })).toBeVisible();
    await expect(canvas.getByRole("treeitem", { name: "src" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await expect(canvas.getByRole("treeitem", { name: "App.tsx" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await userEvent.click(canvas.getByRole("treeitem", { name: "theme.ts, unsaved changes" }));
    await expect(onActivate).toHaveBeenCalledOnce();
    await expect(onFocus).toHaveBeenCalled();
    await userEvent.keyboard("{ArrowDown}");
    await expect(onKeyDown).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh files" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
  },
};

export const FolderStates: Story = {
  args: {
    children: (
      <FileTreeView label="app files" onKeyDown={onKeyDown}>
        <FileTreeRowView
          path="assets"
          name="assets"
          kind="folder"
          level={1}
          position={1}
          siblings={3}
          expanded
          note="Empty folder"
          tabStop
          onActivate={onActivate}
          onFocus={onFocus}
        />
        <FileTreeRowView
          path="docs"
          name="docs"
          kind="folder"
          level={1}
          position={2}
          siblings={3}
          expanded
          loading
          onActivate={onActivate}
          onFocus={onFocus}
        />
        <FileTreeRowView
          path="src"
          name="src"
          kind="folder"
          level={1}
          position={3}
          siblings={3}
          onActivate={onActivate}
          onFocus={onFocus}
        />
      </FileTreeView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Empty folder")).toBeVisible();
    await expect(canvas.getByRole("treeitem", { name: "docs" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
  },
};

export const SeveralWorkspaces: Story = {
  args: {
    workspace: (
      <WorkspacePickerView value="app" name="app" onValueChange={onWorkspace}>
        <WorkspaceOptionView value="app" name="app" />
        <WorkspaceOptionView value="docs" name="docs" />
      </WorkspacePickerView>
    ),
  },
  play: async ({ canvas }) => {
    const picker = canvas.getByRole("combobox", { name: "Workspace for Files" });

    await expect(picker).toHaveTextContent("app");
    await userEvent.click(picker);
    await userEvent.click(await screen.findByRole("option", { name: "docs" }));
    await expect(onWorkspace).toHaveBeenCalledWith("docs");
  },
};

export const Loading: Story = { args: { children: <FilesLoadingView /> } };

export const Failed: Story = {
  args: { children: <FilesErrorView message="This folder was moved." onRetry={onRetry} /> },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(onRetry).toHaveBeenCalledOnce();
  },
};

export const Empty: Story = {};

export const NoWorkspace: Story = {
  render: () => <NoWorkspaceFilesView />,
};
