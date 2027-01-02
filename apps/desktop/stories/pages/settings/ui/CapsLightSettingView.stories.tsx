import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { CapsLightSettingView } from "../../../../src/renderer/pages/settings/ui/CapsLightSettingView";
import { SettingsCard } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Caps Lock light",
  component: CapsLightSettingView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <SettingsCard>
          <Story />
        </SettingsCard>
      </div>
    ),
  ],
  args: { enabled: false, onEnabledChange: fn(), onTest: fn() },
} satisfies Meta<typeof CapsLightSettingView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Off: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Test the Caps Lock light" }));
    await expect(args.onTest).toHaveBeenCalledOnce();
    await expect(args.onEnabledChange).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("switch"));
    await expect(args.onEnabledChange).toHaveBeenCalled();
  },
};

export const On: Story = { args: { enabled: true } };
