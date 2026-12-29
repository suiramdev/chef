import type { Meta, StoryObj } from "@storybook/react-vite";

import { Downloads, PlatformNote } from "../src/components/Downloads";

const meta = {
  title: "Downloads",
  component: Downloads,
  args: { tone: "ink" },
} satisfies Meta<typeof Downloads>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ink: Story = {};

export const Cotton: Story = { args: { tone: "cotton" } };

export const Note: Story = {
  render: () => (
    <PlatformNote
      notes={{
        macos: "Needs Apple silicon.",
        windows: "Needs Windows 10 or later on x86-64.",
        linux: "Needs x86-64.",
      }}
    />
  ),
};
