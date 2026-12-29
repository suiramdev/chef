import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { AppearanceSettingsView } from "../../../../src/renderer/pages/settings/ui/AppearanceSettingsView";
import { WallpaperSettingsView } from "../../../../src/renderer/pages/settings/ui/WallpaperSettingsView";

const meta = {
  title: "Settings/Appearance",
  component: AppearanceSettingsView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    theme: "system",
    onThemeChange: fn(),
    wallpaper: (
      <WallpaperSettingsView
        kind="default"
        loading={false}
        onPick={fn()}
        onFile={fn()}
        onReset={fn()}
      />
    ),
  },
} satisfies Meta<typeof AppearanceSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Page: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Dark" }));
    await expect(args.onThemeChange).toHaveBeenCalledWith("dark");
  },
};

export const ThemeNotLoaded: Story = { args: { theme: undefined } };
