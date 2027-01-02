import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  FileErrorView,
  FileLoadingView,
  FileViewerView,
  NoPreviewView,
} from "../../../../src/renderer/pages/mission/ui/FileViewerView";

const onRetry = fn();
const onShowInFolder = fn();

const meta = {
  title: "Mission/File viewer",
  component: FileViewerView,
  decorators: [
    (Story) => (
      <div className="relative h-96 w-2xl border">
        <Story />
      </div>
    ),
  ],
  args: {
    path: "docs/guides/setup.md",
    size: 2048,
    loading: false,
    onClose: fn(),
    children: <p className="p-4 text-body">Install the tools, then start the daemon.</p>,
  },
} satisfies Meta<typeof FileViewerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("setup.md")).toBeVisible();
    await expect(canvas.getByText("docs/guides")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Close file" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const InRootFolder: Story = { args: { path: "README.md" } };

export const Loading: Story = {
  args: { size: undefined, loading: true, children: <FileLoadingView /> },
};

export const Failed: Story = {
  args: {
    size: undefined,
    children: <FileErrorView message="This file was deleted." onRetry={onRetry} />,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("This file was deleted.");
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(onRetry).toHaveBeenCalledOnce();
  },
};

export const NoPreview: Story = {
  args: {
    path: "build/app.zip",
    children: (
      <NoPreviewView
        title="No preview for this file"
        description="It holds binary or non-UTF-8 data. Open it with another app instead."
        showInFolder="Show in Finder"
        onShowInFolder={onShowInFolder}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show in Finder" }));
    await expect(onShowInFolder).toHaveBeenCalledOnce();
  },
};

export const NoPreviewOnServer: Story = {
  args: {
    path: "build/app.zip",
    children: (
      <NoPreviewView
        title="No preview for this file"
        description="It holds binary or non-UTF-8 data. Open it with another app instead."
        onShowInFolder={onShowInFolder}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("button")).toHaveLength(1);
  },
};
