import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { StartGuideView } from "../../../../src/renderer/pages/contributions/ui/StartGuideView";

const meta = {
  title: "Contributions/Start guide",
  component: StartGuideView,
  args: {
    open: true,
    modelPicker: <Button variant="ghost">Default model</Button>,
    starting: false,
    ready: true,
    onStart: fn(),
  },
} satisfies Meta<typeof StartGuideView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoGuide: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Write a guide" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
  },
};

export const NoModel: Story = {
  args: { ready: false, modelPicker: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Write a guide" })).toBeDisabled();
  },
};

export const WriteAgain: Story = {
  args: {
    again: true,
    error: "The guide didn’t start. GitHub took too long to answer.",
    onCancel: fn(),
  },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("alert")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const NoLongerOpen: Story = { args: { open: false, modelPicker: null } };
