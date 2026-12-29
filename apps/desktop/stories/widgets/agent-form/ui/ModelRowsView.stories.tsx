import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { SettingsCard } from "../../../../src/renderer/shared/ui/settings-card";
import {
  EffortRowView,
  ModelRowView,
} from "../../../../src/renderer/widgets/agent-form/ui/ModelRowsView";

const meta = {
  title: "Agents/Model rows",
  component: EffortRowView,
  decorators: [
    (Story) => (
      <SettingsCard className="w-xl">
        <Story />
      </SettingsCard>
    ),
  ],
  args: {
    value: null,
    levels: ["low", "medium", "high"],
    defaultLabel: "Default",
    onValueChange: fn(),
  },
} satisfies Meta<typeof EffortRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Effort" }));
    await userEvent.click(await screen.findByRole("option", { name: "High" }));
    await expect(args.onValueChange).toHaveBeenCalledWith("high");
  },
};

export const NoLongerOffered: Story = {
  args: { value: "max", levels: ["low", "medium"], defaultLabel: "Model default" },
};

export const Disabled: Story = { args: { value: "low", disabled: true } };

export const Model: Story = {
  render: () => (
    <ModelRowView id="agent-model">
      <Button type="button" variant="outline" aria-labelledby="agent-model">
        Claude Opus
      </Button>
    </ModelRowView>
  ),
};
