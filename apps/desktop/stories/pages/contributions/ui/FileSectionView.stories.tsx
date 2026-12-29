import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { DiffView } from "../../../../src/renderer/pages/contributions/ui/DiffView";
import {
  FileLoadingView,
  FileSectionView,
  LargeFileView,
  UnchangedFileView,
} from "../../../../src/renderer/pages/contributions/ui/FileSectionView";
import { LinePicker } from "../../../../src/renderer/pages/contributions/ui/LinePicker";

const meta = {
  title: "Contributions/File section",
  component: FileSectionView,
  args: {
    id: "file-greet",
    path: "src/greet.ts",
    originalPath: null,
    additions: 1,
    deletions: 1,
    open: true,
    viewed: false,
    linePicker: (
      <LinePicker path="src/greet.ts" oldLines={[1, 2]} newLines={[1, 2]} onPick={fn()} />
    ),
    children: (
      <DiffView
        path="src/greet.ts"
        patch={'@@ -1,2 +1,2 @@\n-greet("Sam");\n+greet("Alex");\n done();\n'}
      />
    ),
    onOpenChange: fn(),
    onViewedChange: fn(),
  },
} satisfies Meta<typeof FileSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    const toggle = canvas.getByRole("button", { name: /^src\/greet\.ts/ });

    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(toggle);
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
    await userEvent.click(canvas.getByRole("checkbox", { name: "Viewed src/greet.ts" }));
    await expect(args.onViewedChange).toHaveBeenCalled();
  },
};

export const Viewed: Story = {
  args: { open: false, viewed: true },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Viewed src/greet.ts" })).toBeChecked();
    await userEvent.click(canvas.getByRole("button", { name: /^src\/greet\.ts/ }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(true);
  },
};

export const Renamed: Story = {
  args: {
    originalPath: "src/hello.ts",
    additions: 0,
    deletions: 0,
    linePicker: undefined,
    children: <UnchangedFileView renamed originalPath="src/hello.ts" />,
  },
};

export const NoContentChanges: Story = {
  args: {
    additions: 0,
    deletions: 0,
    linePicker: undefined,
    children: <UnchangedFileView renamed={false} originalPath={null} />,
  },
};

export const TooLarge: Story = {
  args: {
    path: "bun.lock",
    additions: 5210,
    deletions: 4873,
    linePicker: undefined,
    children: <LargeFileView url="https://github.com" forgeName="GitHub" />,
  },
};

export const Loading: Story = { args: { linePicker: undefined, children: <FileLoadingView /> } };
