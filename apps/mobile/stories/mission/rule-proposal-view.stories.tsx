import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { RuleProposalView } from "../../src/mission/rule-proposal-view";

const meta = {
  title: "Mission/Rule proposal",
  component: RuleProposalView,
  args: {
    rule: "Never edit generated files.",
    limit: 300,
    answerable: true,
    onSave: fn(),
    onRefuse: fn(),
  },
} satisfies Meta<typeof RuleProposalView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Proposed: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Save rule" }));
    await expect(args.onSave).toHaveBeenCalledWith("Never edit generated files.");
    await userEvent.click(canvas.getByRole("button", { name: "No thanks" }));
    await expect(args.onRefuse).toHaveBeenCalled();
  },
};

export const Editing: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    const field = canvas.getByLabelText("Rule");

    await userEvent.clear(field);
    await userEvent.type(field, "Never edit dist.");
    await userEvent.click(canvas.getByRole("button", { name: "Save rule" }));
    await expect(args.onSave).toHaveBeenCalledWith("Never edit dist.");
  },
};

export const Saving: Story = { args: { answering: "save" } };

export const WithoutAdminAccess: Story = {
  args: { answerable: false },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};
