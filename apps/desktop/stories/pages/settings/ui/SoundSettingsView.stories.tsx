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
    packs: ["silent", "felt", "retro"],
    packName: (pack) => (pack === "silent" ? "Silent" : pack === "felt" ? "Felt" : "Retro"),
    pack: "felt",
    silent: false,
    volume: 60,
    typing: false,
    typingDisabled: false,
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
    onTypingChange: fn(),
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
    await userEvent.click(canvas.getByRole("switch", { name: "Typing sounds" }));
    await expect(args.onTypingChange).toHaveBeenCalledWith(true, expect.anything());
    await expect(canvas.getByRole("button", { name: "Import…" })).toBeEnabled();
  },
};

export const Silent: Story = {
  args: {
    pack: "silent",
    silent: true,
    typingDisabled: true,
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

    await expect(canvas.getByRole("switch", { name: "Typing sounds" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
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
