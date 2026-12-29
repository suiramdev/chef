import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { FileDiffViewer } from "../../../../src/renderer/pages/mission/ui/FileDiffViewer";

const meta = {
  title: "Mission/File diff viewer",
  component: FileDiffViewer,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    path: "src/greeting.ts",
    originalPath: null,
    status: "modified",
    original: 'const name = "Chef";\nconsole.log(name);\n',
    modified: 'const name = "Chef";\nconsole.log(`Hello ${name}`);\n',
  },
} satisfies Meta<typeof FileDiffViewer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Split: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("region", { name: "Before and after changes to src/greeting.ts" }),
    ).toBeVisible();

    await expect(await canvas.findByText(/^Before on the left/)).toBeInTheDocument();
  },
};

export const Unified: Story = {
  render: (args) => (
    <div className="w-md">
      <FileDiffViewer {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Before and after in one column/)).toBeInTheDocument();
  },
};

export const Added: Story = { args: { status: "added", original: "" } };

export const Deleted: Story = { args: { status: "deleted", modified: "" } };

export const RenamedWithoutChanges: Story = {
  args: {
    status: "renamed",
    originalPath: "src/hello.ts",
    modified: 'const name = "Chef";\nconsole.log(name);\n',
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No content changes.")).toBeVisible();
  },
};
