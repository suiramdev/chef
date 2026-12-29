import { Button } from "@chef/ui/components/button";
import { Switch } from "@chef/ui/components/switch";
import { IconAttach } from "@pixilui/icons/react/attach";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { SettingsCard, SettingsRow } from "../../../src/renderer/shared/ui/settings-card";

const meta = {
  title: "Shared/Settings card",
  component: SettingsCard,
  decorators: [
    (Story) => (
      <div className="w-lg">
        <Story />
      </div>
    ),
  ],
  args: {
    children: (
      <>
        <SettingsRow title="Notifications" description="When an agent needs you.">
          <Switch aria-label="Notifications" />
        </SettingsRow>
        <SettingsRow
          icon={<IconAttach />}
          title="Attachments"
          description="Files you attach to a message."
        >
          <Button type="button" variant="outline" size="sm">
            Clear
          </Button>
        </SettingsRow>
      </>
    ),
  },
} satisfies Meta<typeof SettingsCard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Rows: Story = {};

export const OneRow: Story = {
  args: { children: <SettingsRow title="Chef is up to date" /> },
};
