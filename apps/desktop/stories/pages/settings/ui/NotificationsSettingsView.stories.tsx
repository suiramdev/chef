import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { NotificationsSettingsView } from "../../../../src/renderer/pages/settings/ui/NotificationsSettingsView";
import { SettingsRow } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Notifications",
  component: NotificationsSettingsView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    enabled: true,
    onEnabledChange: fn(),
    sounds: (
      <SettingsRow title="Sound pack" description="Plays a short sound when you use buttons." />
    ),
  },
} satisfies Meta<typeof NotificationsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("switch"));
    await expect(args.onEnabledChange).toHaveBeenCalled();
  },
};

export const Off: Story = { args: { enabled: false } };
