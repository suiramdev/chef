import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { RuleProposalCardView } from "../../../../src/renderer/widgets/chat-transcript/ui/RuleProposalCardView";

const meta = {
  title: "Chat transcript/Rule proposal",
  component: RuleProposalCardView,
  args: {
    rule: "Never edit generated files.",
    limit: 300,
    answerable: true,
    onSave: fn(),
    onRefuse: fn(),
  },
} satisfies Meta<typeof RuleProposalCardView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Proposed: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Save rule" }));
    await expect(args.onSave).toHaveBeenCalledWith("Never edit generated files.");
    await userEvent.click(canvas.getByRole("button", { name: "No thanks" }));
    await expect(args.onRefuse).toHaveBeenCalled();
  },
};

export const Editing: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    const field = canvas.getByRole("textbox", { name: "Rule" });

    await expect(field).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(canvas.getByRole("button", { name: "Edit" })).toHaveFocus();

    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await userEvent.clear(canvas.getByRole("textbox", { name: "Rule" }));
    await expect(canvas.getByRole("button", { name: "Save rule" })).toBeDisabled();
    await userEvent.type(canvas.getByRole("textbox", { name: "Rule" }), "Never edit dist.");
    await userEvent.click(canvas.getByRole("button", { name: "Save rule" }));
    await expect(args.onSave).toHaveBeenCalledWith("Never edit dist.");
  },
};

export const Saving: Story = {
  args: { answering: "save" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Edit" })).toBeDisabled();
  },
};

export const WithoutAdminAccess: Story = {
  args: { answerable: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Never edit generated files.")).toBeVisible();
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};
