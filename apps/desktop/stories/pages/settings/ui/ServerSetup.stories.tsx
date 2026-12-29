import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { ServerSetup } from "../../../../src/renderer/pages/settings/ui/ServerSetup";

const meta = {
  title: "Settings/Server setup",
  component: ServerSetup,
  decorators: [
    (Story) => (
      <Dialog open>
        <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={false}>
          <Story />
        </DialogContent>
      </Dialog>
    ),
  ],
  args: { onBack: fn(), onDone: fn() },
} satisfies Meta<typeof ServerSetup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Tailscale: Story = {
  play: async ({ args }) => {
    await waitFor(() => expect(screen.getByText(/tailscale serve --bg 7420/)).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: "I have the link" }));
    await expect(args.onDone).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await expect(args.onBack).toHaveBeenCalledOnce();
  },
};

export const YourOwnDomain: Story = {
  play: async () => {
    await userEvent.click(await screen.findByRole("tab", { name: "Your own domain" }));
    await waitFor(() => expect(screen.getByText(/reverse_proxy 127\.0\.0\.1:7420/)).toBeVisible());
  },
};
