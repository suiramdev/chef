import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { SettingsCard } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";
import { WallpaperSettingsView } from "../../../../src/renderer/pages/settings/ui/WallpaperSettingsView";

const meta = {
  title: "Settings/Wallpaper",
  component: WallpaperSettingsView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <SettingsCard>
          <Story />
        </SettingsCard>
      </div>
    ),
  ],
  args: {
    kind: "default",
    loading: false,
    onPick: fn(),
    onFile: fn(),
    onReset: fn(),
  },
} satisfies Meta<typeof WallpaperSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("button", { name: "Restore default" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Choose GIF…" }));
    await expect(args.onPick).toHaveBeenCalledWith("gif");
  },
};

export const Photo: Story = {
  args: { kind: "photo" },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Restore default" }));
    await expect(args.onReset).toHaveBeenCalledOnce();
  },
};

export const Gif: Story = { args: { kind: "gif" } };

export const Loading: Story = { args: { loading: true } };
