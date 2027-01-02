import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { CustomAgentDialogView } from "../../../../src/renderer/pages/settings/ui/CustomAgentDialogView";

const save = fn();

const meta = {
  title: "Settings/Custom agent dialog",
  component: CustomAgentDialogView,
  args: {
    editing: false,
    initialName: "",
    initialCommand: "",
    initialArgs: "",
    pending: false,
    problem: null,
    onSave: save,
    onClose: fn(),
  },
} satisfies Meta<typeof CustomAgentDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Add: Story = {
  play: async () => {
    const name = await screen.findByLabelText("Name");
    const command = screen.getByLabelText("Command");

    await userEvent.type(name, "Sous-chef");
    await userEvent.type(command, "sous-chef acp");
    await userEvent.click(screen.getByRole("button", { name: "Add agent" }));
    await expect(save).not.toHaveBeenCalled();
    await expect(command).toHaveFocus();
    await userEvent.clear(command);
    await userEvent.type(command, "sous-chef");
    await userEvent.type(screen.getByLabelText("Arguments"), "acp{Enter}--quiet");
    await userEvent.click(screen.getByRole("button", { name: "Add agent" }));
    await expect(save).toHaveBeenCalledWith({
      name: "Sous-chef",
      command: "sous-chef",
      args: ["acp", "--quiet"],
    });
  },
};

export const Edit: Story = {
  args: {
    editing: true,
    initialName: "Sous-chef",
    initialCommand: "/opt/kitchen/sous-chef",
    initialArgs: "acp",
    problem: "This agent was removed. Add it again.",
  },
};
