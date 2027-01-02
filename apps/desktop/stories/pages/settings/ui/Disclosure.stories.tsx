import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { Disclosure } from "../../../../src/renderer/pages/settings/ui/Disclosure";
import { SettingsCard } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Disclosure",
  component: Disclosure,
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
    label: "Connection settings",
    value: "Tailscale, port 8787",
    open: false,
    onOpenChange: fn(),
    children: <p className="p-4 text-body">Change it if another app uses this port.</p>,
  },
} satisfies Meta<typeof Disclosure>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Connection settings/ }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Open: Story = {
  args: { open: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Change it if another app uses this port.")).toBeVisible();
  },
};

export const WithoutValue: Story = { args: { value: undefined } };
