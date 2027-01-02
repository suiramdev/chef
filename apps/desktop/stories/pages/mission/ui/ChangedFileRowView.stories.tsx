import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  ChangedFileRowView,
  FileDiffErrorView,
  FileDiffLoadingView,
  FileDiffSectionView,
  NoFileDiffView,
} from "../../../../src/renderer/pages/mission/ui/ChangedFileRowView";
import { FileDiffViewer } from "../../../../src/renderer/pages/mission/ui/FileDiffViewer";

const meta = {
  title: "Mission/Changed file row",
  component: ChangedFileRowView,
  decorators: [
    (Story) => (
      <ul className="w-2xl divide-y rounded-control border">
        <Story />
      </ul>
    ),
  ],
  args: {
    path: "src/renderer/App.tsx",
    status: "modified",
    staged: false,
    additions: 12,
    deletions: 4,
    open: false,
    onOpenChange: fn(),
    onStage: fn(),
    onUnstage: fn(),
    onDiscard: fn(),
  },
} satisfies Meta<typeof ChangedFileRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Modified: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Stage src/renderer/App.tsx" }));
    await expect(args.onStage).toHaveBeenCalledOnce();
    await userEvent.click(
      canvas.getByRole("button", { name: "Discard changes to src/renderer/App.tsx" }),
    );

    await expect(args.onDiscard).toHaveBeenCalledOnce();
    await userEvent.click(
      canvas.getByRole("button", { name: "src/renderer/App.tsx — Working tree" }),
    );

    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Staged: Story = {
  args: { staged: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Unstage src/renderer/App.tsx" }));
    await expect(args.onUnstage).toHaveBeenCalledOnce();
  },
};

export const Added: Story = { args: { status: "added", deletions: 0 } };

export const Deleted: Story = { args: { status: "deleted", additions: 0 } };

export const Renamed: Story = { args: { status: "renamed", additions: 0, deletions: 0 } };

export const Copied: Story = { args: { status: "copied" } };

export const Untracked: Story = {
  args: { path: "notes.md", status: "untracked" },
  play: async ({ canvas }) => {
    await userEvent.hover(canvas.getByRole("button", { name: "Discard changes to notes.md" }));
    await expect(await screen.findByText("Delete notes.md")).toBeInTheDocument();
  },
};

export const Conflicted: Story = {
  args: { status: "conflicted" },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "Mark src/renderer/App.tsx as resolved" }),
    ).toBeInTheDocument();

    await expect(canvas.queryByRole("button", { name: /^Discard changes/ })).toBeNull();
  },
};

export const WithoutCounts: Story = {
  args: { path: "assets/icon.png", additions: undefined, deletions: undefined },
};

export const Busy: Story = { args: { busy: true, disabled: true } };

export const ReadOnly: Story = {
  args: { readOnly: true },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("button")).toHaveLength(1);
  },
};

export const OpenWithDiff: Story = {
  args: {
    open: true,
    children: (
      <FileDiffSectionView
        path="src/renderer/App.tsx"
        originalPath={null}
        staged={false}
        reading={false}
      >
        <FileDiffViewer
          path="src/renderer/App.tsx"
          originalPath={null}
          status="modified"
          original={'export const title = "Chef";\n'}
          modified={'export const title = "Chef desktop";\n'}
        />
      </FileDiffSectionView>
    ),
  },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByRole("region", { name: "File diff" })).toBeVisible());
  },
};

export const OpenAndReading: Story = {
  args: {
    open: true,
    children: (
      <FileDiffSectionView path="src/renderer/App.tsx" originalPath={null} staged={false} reading>
        <FileDiffLoadingView />
      </FileDiffSectionView>
    ),
  },
};

export const OpenWithError: Story = {
  args: {
    open: true,
    children: (
      <FileDiffSectionView
        path="src/renderer/App.tsx"
        originalPath={null}
        staged={false}
        reading={false}
      >
        <FileDiffErrorView message="Git couldn't read this file." />
      </FileDiffSectionView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "Git couldn't read this file.",
    );
  },
};

export const OpenBinary: Story = {
  args: {
    path: "assets/logo.png",
    status: "renamed",
    additions: undefined,
    deletions: undefined,
    staged: true,
    open: true,
    children: (
      <FileDiffSectionView
        path="assets/logo.png"
        originalPath="assets/icon.png"
        staged
        reading={false}
      >
        <NoFileDiffView reason="binary" />
      </FileDiffSectionView>
    ),
  },
};

export const OpenEmpty: Story = {
  args: {
    path: "notes.md",
    status: "untracked",
    additions: 0,
    deletions: 0,
    open: true,
    children: (
      <FileDiffSectionView path="notes.md" originalPath={null} staged={false} reading={false}>
        <NoFileDiffView reason="empty" />
      </FileDiffSectionView>
    ),
  },
};
