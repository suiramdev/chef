import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { WriteBoxView } from "../../../../src/renderer/pages/contributions/ui/WriteBoxView";

const meta = {
  title: "Contributions/Write box",
  component: WriteBoxView,
  decorators: [
    (Story) => (
      <div className="w-xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    label: "Reply",
    placeholder: "Write a reply",
    body: "",
    sendLabel: "Reply",
    busyLabel: "Sending…",
    onBodyChange: fn(),
    onSend: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof WriteBoxView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { autoFocus: true },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Reply" })).toHaveFocus();
    await expect(canvas.getByRole("button", { name: "Reply" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const Written: Story = {
  args: { body: "Works well on a narrow window too.", autoFocus: true },
  play: async ({ args, canvas }) => {
    await userEvent.keyboard("{Escape}");
    await expect(args.onCancel).not.toHaveBeenCalled();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect(args.onSend).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Reply" }));
    await expect(args.onSend).toHaveBeenCalledTimes(2);
  },
};

export const Sending: Story = {
  args: { body: "Works well on a narrow window too.", busy: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Sending…" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: {
    body: "Works well on a narrow window too.",
    error: "Your reply wasn’t posted. GitHub took too long to answer.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeEnabled();
  },
};

export const WithoutCancel: Story = { args: { onCancel: undefined } };
