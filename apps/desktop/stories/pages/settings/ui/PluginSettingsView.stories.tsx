import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  NoPluginSettingsView,
  PluginSettingsView,
  StoppedPluginSection,
} from "../../../../src/renderer/pages/settings/ui/PluginSettingsView";
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
} from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Plug-in settings",
  component: PluginSettingsView,
  parameters: { layout: "fullscreen" },
  args: {
    name: "Focus timer",
    children: (
      <SettingsSection title="Sessions">
        <SettingsCard>
          <SettingsRow title="Length" description="How long a focus session lasts.">
            25 minutes
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    ),
  },
} satisfies Meta<typeof PluginSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Settings: Story = {};

export const StoppedSection: Story = {
  args: {
    children: (
      <SettingsSection title="Sessions">
        <StoppedPluginSection title="Sessions" pluginName="Focus timer" />
      </SettingsSection>
    ),
  },
};

export const NoSettings: Story = {
  render: () => <NoPluginSettingsView pluginId="focus-timer" safeMode={false} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/is off, or it has no settings/)).toBeVisible();
    await expect(canvas.getByText("Open plug-ins").closest("a")).toHaveAttribute(
      "href",
      expect.stringContaining("/marketplace/plugins"),
    );
  },
};

export const SafeMode: Story = {
  render: () => <NoPluginSettingsView pluginId="focus-timer" safeMode />,
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Chef is in safe mode/)).toBeVisible();
  },
};
