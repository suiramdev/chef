import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { SettingsCard } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";
import {
  SoundSettingsView,
  UpdateSoundRowView,
} from "../../../../src/renderer/pages/settings/ui/SoundSettingsView";

const meta = {
  title: "Settings/Sounds",
  component: SoundSettingsView,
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
    packs: ["silent", "soft", "retro"],
    packName: (pack) => (pack === "silent" ? "Silent" : pack === "soft" ? "Soft" : "Retro"),
    pack: "soft",
    silent: false,
    volume: 60,
    updateSound: (
      <UpdateSoundRowView
        accept="audio/*"
        loading={false}
        sounds={["off", "chime"]}
        soundName={(sound) => (sound === "off" ? "Off" : "Chime")}
        sound="chime"
        onImport={fn()}
        onSoundChange={fn()}
        onFile={fn()}
      />
    ),
    onPackChange: fn(),
    onVolumeChange: fn(),
    onVolumeCommitted: fn(),
  },
} satisfies Meta<typeof SoundSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Sound pack" }));
    await userEvent.click(await screen.findByRole("option", { name: "Retro" }));
    await expect(args.onPackChange).toHaveBeenCalledWith("retro");
    await expect(canvas.getByRole("button", { name: "Import…" })).toBeEnabled();
  },
};

export const Silent: Story = {
  args: {
    pack: "silent",
    silent: true,
    updateSound: (
      <UpdateSoundRowView
        accept="audio/*"
        loading={false}
        sounds={["off", "chime"]}
        soundName={(sound) => (sound === "off" ? "Off" : "Chime")}
        sound="off"
        onImport={fn()}
        onSoundChange={fn()}
        onFile={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByText("Choose a sound pack or an update sound to adjust the volume."),
    ).toBeVisible();
  },
};

export const LoadingYourSound: Story = {
  args: {
    updateSound: (
      <UpdateSoundRowView
        accept="audio/*"
        loading
        sounds={["off", "chime"]}
        soundName={(sound) => (sound === "off" ? "Off" : "Chime")}
        sound="chime"
        onImport={fn()}
        onSoundChange={fn()}
        onFile={fn()}
      />
    ),
  },
};
