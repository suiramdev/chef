import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  KeybindGroup,
  KeybindRow,
  KeybindsSettingsView,
} from "../../../../src/renderer/pages/settings/ui/KeybindsSettingsView";
import { ShortcutRecorder } from "../../../../src/renderer/pages/settings/ui/ShortcutRecorder";

const meta = {
  title: "Settings/Keyboard shortcuts",
  component: KeybindsSettingsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    customized: false,
    onResetAll: fn(),
    children: (
      <KeybindGroup title="Missions">
        <KeybindRow
          label="Open in a new tab"
          description="Click a mission in the sidebar."
          recorder={
            <ShortcutRecorder label="Open in a new tab" shortcut={["meta"]} onRecord={fn()} />
          }
        />
      </KeybindGroup>
    ),
  },
} satisfies Meta<typeof KeybindsSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Defaults: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Restore defaults" })).toBeDisabled();
  },
};

export const Customized: Story = {
  args: {
    customized: true,
    children: (
      <KeybindGroup title="Missions">
        <KeybindRow
          label="Open in a new tab"
          description="Click a mission in the sidebar."
          recorder={
            <ShortcutRecorder
              label="Open in a new tab"
              shortcut={["alt", "shift"]}
              onRecord={fn()}
            />
          }
          onReset={fn()}
        />
      </KeybindGroup>
    ),
  },
  play: async ({ args, canvas }) => {
    await expect(
      canvas.getByRole("button", { name: "Reset Open in a new tab shortcut" }),
    ).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "Restore defaults" }));
    await expect(args.onResetAll).toHaveBeenCalledOnce();
  },
};
