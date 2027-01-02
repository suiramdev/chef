import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  FileSectionView,
  UnchangedFileView,
} from "../../../../src/renderer/pages/contributions/ui/FileSectionView";
import {
  AllFilesView,
  ChangedFileView,
  FilesModeView,
  FilesTabView,
  FindingLinkView,
} from "../../../../src/renderer/pages/contributions/ui/FilesTabView";

const showFile = fn();
const showFinding = fn();
const changeMode = fn();

const meta = {
  title: "Contributions/Files tab",
  component: AllFilesView,
  render: (args) => (
    <FilesTabView
      busy={args.busy}
      mode={<FilesModeView mode="all" onModeChange={changeMode} />}
      listLabel="Changed files"
      caption="1 of 2 viewed"
      list={
        args.listed && (
          <>
            <ChangedFileView path="src/greet.ts" additions={12} deletions={3} current onShow={fn()}>
              <FindingLinkView
                severity="major"
                title="The greeting is empty without a name"
                onShow={showFinding}
              />
            </ChangedFileView>
            <ChangedFileView
              path="docs/hello.md"
              additions={0}
              deletions={0}
              viewed
              onShow={showFile}
            />
          </>
        )
      }
    >
      <AllFilesView {...args} />
    </FilesTabView>
  ),
  args: {
    busy: false,
    listed: true,
    seen: 1,
    total: 2,
    url: "https://github.com",
    forgeName: "GitHub",
    onRetry: fn(),
    children: (
      <>
        <FileSectionView
          id="file-greet"
          path="src/greet.ts"
          originalPath={null}
          additions={12}
          deletions={3}
          open={false}
          viewed={false}
          onOpenChange={fn()}
          onViewedChange={fn()}
        >
          {null}
        </FileSectionView>
        <FileSectionView
          id="file-hello"
          path="docs/hello.md"
          originalPath="docs/greeting.md"
          additions={0}
          deletions={0}
          open
          viewed
          onOpenChange={fn()}
          onViewedChange={fn()}
        >
          <UnchangedFileView renamed originalPath="docs/greeting.md" />
        </FileSectionView>
      </>
    ),
  },
} satisfies Meta<typeof AllFilesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Wide: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("1 of 2 viewed");
    await userEvent.click(canvas.getByRole("button", { name: /^hello\.md/ }));
    await expect(showFile).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: /The greeting is empty/ }));
    await expect(showFinding).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Guide" }));
    await expect(changeMode).toHaveBeenCalledWith("guide");
  },
};

export const Narrow: Story = {
  args: { listed: false },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("navigation")).not.toBeInTheDocument();
    await expect(canvas.getByRole("status")).toHaveTextContent("1 of 2 viewed");
  },
};

export const Truncated: Story = { args: { truncated: true } };

export const Loading: Story = {
  args: { busy: true, seen: 0, total: undefined, children: undefined },
};

export const NoFiles: Story = {
  args: { seen: 0, total: 0, listed: false, children: undefined },
};

export const NotLoaded: Story = {
  args: {
    seen: 0,
    total: undefined,
    children: undefined,
    error: "GitHub took too long to answer.",
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Couldn’t load the files.");
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const NotRefreshed: Story = { args: { error: "GitHub took too long to answer." } };
