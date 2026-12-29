import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { TextInputView } from "../../../../src/renderer/widgets/agent-form/ui/TextInputView";

const meta = {
  title: "Agents/Text field",
  component: TextInputView,
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
  args: {
    id: "agent-name",
    value: "",
    label: "Name",
    hint: "What you type after @ to address it.",
    maxLength: 40,
    placeholder: "For example, Dev",
    onValueChange: fn(),
    onBlur: fn(),
    onEnter: fn(),
  },
} satisfies Meta<typeof TextInputView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Name" });

    await expect(input).toHaveAccessibleDescription("What you type after @ to address it.");
    await userEvent.type(input, "D{Enter}");
    await expect(args.onValueChange).toHaveBeenCalledWith("D");
    await expect(args.onEnter).toHaveBeenCalledOnce();
  },
};

export const Invalid: Story = {
  args: { problem: "Give this agent a name." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(
      "Give this agent a name.",
    );
  },
};

export const Multiline: Story = {
  args: {
    label: "Description",
    hint: "Other agents read it to decide when to ask this one for help.",
    value: "Implements features and fixes bugs across the codebase.",
    multiline: { rows: 3 },
  },
};

export const HiddenLabel: Story = { args: { hiddenLabel: true, value: "Dev" } };

export const Disabled: Story = { args: { value: "Dev", disabled: true } };
