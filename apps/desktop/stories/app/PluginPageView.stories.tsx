import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { PluginPageNoticeView } from "../../src/renderer/app/PluginPageView";

const meta = {
  title: "App/Plug-in page notice",
  component: PluginPageNoticeView,
  args: {
    title: "This plug-in is off",
    description:
      "This page comes from the plug-in “time-tracker”. Turn it on to open the page again.",
    onClose: fn(),
  },
} satisfies Meta<typeof PluginPageNoticeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Off: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("region", { name: "This plug-in is off" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Close tab" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const StoppedWorking: Story = {
  args: {
    title: "Time tracker stopped working",
    description:
      "The rest of Chef still works. The error is on Time tracker’s row in Marketplace › Plug-ins.",
    children: <Button type="button">Try again</Button>,
  },
};
