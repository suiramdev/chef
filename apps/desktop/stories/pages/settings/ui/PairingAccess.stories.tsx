import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  AccessSelect,
  CustomAccess,
} from "../../../../src/renderer/pages/settings/ui/PairingAccess";

const meta = {
  title: "Settings/Pairing access",
  component: AccessSelect,
  decorators: [
    (Story) => (
      <Dialog defaultOpen>
        <DialogContent className="sm:max-w-lg" showCloseButton={false}>
          <Story />
        </DialogContent>
      </Dialog>
    ),
  ],
  args: {
    scopes: ["read"],
    here: "this Mac",
    onChoose: fn(),
    onCustomize: fn(),
  },
} satisfies Meta<typeof AccessSelect>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Preset: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("combobox", { name: "This device can" }));
    await userEvent.click(await screen.findByRole("option", { name: /Custom…/ }));
    await expect(args.onCustomize).toHaveBeenCalledOnce();
  },
};

export const Custom: Story = {
  render: ({ here }) => <CustomAccess initial={["read"]} here={here} onBack={fn()} onUse={fn()} />,
  play: async () => {
    await waitFor(() => expect(screen.getByRole("group", { name: "Access" })).toBeVisible());
    await expect(screen.getByRole("button", { name: "Use this access" })).toBeEnabled();
  },
};
