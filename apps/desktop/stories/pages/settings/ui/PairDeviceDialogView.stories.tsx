import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { PairDeviceDialogView } from "../../../../src/renderer/pages/settings/ui/PairDeviceDialogView";
import { PairedDevice } from "../../../../src/renderer/pages/settings/ui/PairedDevice";

const meta = {
  title: "Settings/Pair a device dialog",
  component: PairDeviceDialogView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    children: (
      <PairedDevice
        name="Phone"
        access="Full access"
        here="this Mac"
        rename={async () => {}}
        onDone={fn()}
        onPairAnother={fn()}
      />
    ),
  },
} satisfies Meta<typeof PairDeviceDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args }) => {
    await waitFor(() =>
      expect(screen.getByRole("dialog", { name: "Phone is paired" })).toBeVisible(),
    );

    await userEvent.keyboard("{Escape}");
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async () => {
    await expect(screen.queryByRole("dialog")).toBeNull();
  },
};
