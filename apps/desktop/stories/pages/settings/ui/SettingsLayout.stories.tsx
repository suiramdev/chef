import { Button } from "@chef/ui/components/button";
import { IconBack } from "@pixilui/icons/react/back";
import { IconTheming } from "@pixilui/icons/react/theming";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  SettingsCard,
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsSection,
} from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Page layout",
  component: SettingsPage,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Appearance",
    description: "How Chef looks on this computer.",
    children: (
      <SettingsSection title="Theme" description="System follows your operating system setting.">
        <SettingsCard>
          <SettingsRow title="Color theme" description="Used in every window.">
            <SettingsRowChevron />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    ),
  },
} satisfies Meta<typeof SettingsPage>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Page: Story = {};

export const WithEverything: Story = {
  args: {
    back: (
      <Button variant="ghost" size="sm">
        <IconBack aria-hidden="true" />
        Projects
      </Button>
    ),
    eyebrow: "Preferences",
    icon: <IconTheming aria-hidden="true" className="size-8" />,
    actions: <Button size="sm">Restore defaults</Button>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Appearance" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Restore defaults" })).toBeVisible();
  },
};

export const SectionWithAction: Story = {
  args: {
    children: (
      <SettingsSection
        title="Repositories"
        description="Local checkouts in this project."
        action={<Button size="sm">Add repository</Button>}
      >
        <SettingsCard>
          <SettingsRow title="chef" description="~/Code/chef" />
        </SettingsCard>
      </SettingsSection>
    ),
  },
};
