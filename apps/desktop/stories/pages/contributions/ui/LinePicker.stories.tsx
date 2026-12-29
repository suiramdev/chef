import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { LinePicker } from "../../../../src/renderer/pages/contributions/ui/LinePicker";

const meta = {
  title: "Contributions/Line picker",
  component: LinePicker,
  args: {
    path: "src/greet.ts",
    oldLines: [1, 2, 3],
    newLines: [1, 2, 3, 4],
    onPick: fn(),
  },
} satisfies Meta<typeof LinePicker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const PicksLine: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Comment on a line of src/greet.ts" }),
    );

    await userEvent.type(await screen.findByRole("textbox", { name: "Line" }), "3");
    await userEvent.click(screen.getByRole("radio", { name: "Before the change" }));
    await userEvent.click(screen.getByRole("button", { name: "Comment" }));
    await expect(args.onPick).toHaveBeenCalledWith(3, "old");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  },
};

export const LineOutsideChange: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Comment on a line of src/greet.ts" }),
    );

    await userEvent.type(await screen.findByRole("textbox", { name: "Line" }), "90{Enter}");
    await expect(await screen.findByRole("alert")).toHaveTextContent(
      "That line isn’t part of this change.",
    );

    await expect(args.onPick).not.toHaveBeenCalled();
  },
};

export const AddedFile: Story = {
  args: { oldLines: [] },
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Comment on a line of src/greet.ts" }),
    );

    await expect(await screen.findByRole("button", { name: "Comment" })).toBeDisabled();
    await expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
  },
};
