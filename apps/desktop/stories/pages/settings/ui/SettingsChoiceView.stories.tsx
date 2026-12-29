import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconMoon } from "@pixilui/icons/react/moon";
import { IconSun } from "@pixilui/icons/react/sun";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  SettingsChoiceOption,
  SettingsChoiceView,
} from "../../../../src/renderer/pages/settings/ui/SettingsChoiceView";

const meta = {
  title: "Settings/Choice",
  component: SettingsChoiceView,
  args: {
    label: "Color theme",
    value: "light",
    onChoose: fn(),
    children: (
      <>
        <SettingsChoiceOption value="light" icon={<IconSun aria-hidden="true" />}>
          Light
        </SettingsChoiceOption>
        <SettingsChoiceOption value="dark" icon={<IconMoon aria-hidden="true" />}>
          Dark
        </SettingsChoiceOption>
        <SettingsChoiceOption value="system" icon={<IconMonitor aria-hidden="true" />}>
          System
        </SettingsChoiceOption>
      </>
    ),
  },
} satisfies Meta<typeof SettingsChoiceView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Chosen: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("button", { name: "Light" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Dark" }));
    await expect(args.onChoose).toHaveBeenCalledWith("dark");
  },
};

export const NothingChosen: Story = { args: { value: undefined } };

export const TextOnly: Story = {
  args: {
    label: "Permissions",
    value: "ask",
    children: (
      <>
        <SettingsChoiceOption value="ask">Ask</SettingsChoiceOption>
        <SettingsChoiceOption value="auto">Auto</SettingsChoiceOption>
      </>
    ),
  },
};
