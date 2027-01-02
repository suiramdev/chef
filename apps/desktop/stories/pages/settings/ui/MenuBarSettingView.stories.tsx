import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { MenuBarSettingView } from "../../../../src/renderer/pages/settings/ui/MenuBarSettingView";

const meta = {
  title: "Settings/Menu bar",
  component: MenuBarSettingView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: { shown: true, error: undefined, announcement: "", onShownChange: fn() },
} satisfies Meta<typeof MenuBarSettingView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Shown: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Show Chef in the menu bar" }));
    await expect(args.onShownChange).toHaveBeenCalledWith(false, expect.anything());
  },
};

export const Hidden: Story = { args: { shown: false } };

export const SaveFailed: Story = {
  args: { error: "The local service isn't responding" },
};
