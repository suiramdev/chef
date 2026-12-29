import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { UsageMeter } from "../../../../src/renderer/pages/settings/ui/UsageMeter";

const meta = {
  title: "Settings/Usage meter",
  component: UsageMeter,
  args: { label: "5 hours", usedPercent: 32, resetsAt: null, now: 0 },
} satisfies Meta<typeof UsageMeter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Low: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("meter", { name: "5 hours quota" })).toHaveAttribute(
      "aria-valuetext",
      "32% used",
    );
  },
};

export const AlmostUsedUp: Story = { args: { label: "Week", usedPercent: 86 } };

export const UsedUp: Story = {
  args: { label: "Week", usedPercent: 140, resetsAt: 3_600_000 },
  play: async ({ canvas }) => {
    const meter = canvas.getByRole("meter", { name: "Week quota" });

    await expect(meter).toHaveAttribute("aria-valuenow", "100");
    await expect(meter).toHaveAttribute("title", expect.stringContaining("Resets"));
  },
};
