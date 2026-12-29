import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { PairedDevice } from "../../../../src/renderer/pages/settings/ui/PairedDevice";

const meta = {
  title: "Settings/Paired device",
  component: PairedDevice,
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
    name: "Phone",
    access: "Full access",
    here: "this Mac",
    rename: async () => {},
    onDone: fn(),
    onPairAnother: fn(),
  },
} satisfies Meta<typeof PairedDevice>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Paired: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Done" }));
    await expect(args.onDone).toHaveBeenCalledOnce();
  },
};

export const EmptyName: Story = {
  play: async ({ args }) => {
    await userEvent.clear(await screen.findByRole("textbox", { name: "Name" }));
    await userEvent.click(screen.getByRole("button", { name: "Pair another" }));
    await waitFor(() =>
      expect(screen.getByText("Enter a name between 1 and 64 characters.")).toBeVisible(),
    );

    await expect(args.onPairAnother).not.toHaveBeenCalled();
  },
};
