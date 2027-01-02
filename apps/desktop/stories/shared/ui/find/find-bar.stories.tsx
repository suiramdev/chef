import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { FindBar } from "../../../../src/renderer/shared/ui/find/find-bar";

const meta = {
  title: "Shared/Find bar",
  component: FindBar,
  decorators: [
    (Story) => (
      <div className="w-96 flex flex-col gap-3 text-body">
        <Story />
        <p id="message">The sidebar loses its place. Keep the sidebar where it was.</p>
      </div>
    ),
  ],
  args: {
    label: "Find in message",
    request: 1,
    getTarget: () => document.getElementById("message"),
    onClose: fn(),
  },
} satisfies Meta<typeof FindBar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Find: Story = {
  play: async ({ args, canvas }) => {
    const input = canvas.getByRole("textbox", { name: "Find in message" });

    await expect(input).toHaveFocus();
    await userEvent.type(input, "sidebar");
    await expect(canvas.getByRole("status")).toHaveTextContent("1 of 2");
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("status")).toHaveTextContent("2 of 2");
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const NoResults: Story = {
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Find in message" }), "terminal");
    await expect(canvas.getByRole("status")).toHaveTextContent("No results");
    await expect(canvas.getByRole("button", { name: "Next match" })).toBeDisabled();
  },
};
