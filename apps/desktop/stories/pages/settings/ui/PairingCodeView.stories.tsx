import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { CopyLinkButton } from "../../../../src/renderer/pages/settings/ui/device-parts";
import { AccessSelect } from "../../../../src/renderer/pages/settings/ui/PairingAccess";
import { PairingCodeView } from "../../../../src/renderer/pages/settings/ui/PairingCodeView";

const meta = {
  title: "Settings/Pairing code",
  component: PairingCodeView,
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
    title: "Pair a device",
    changing: false,
    stage: "offer",
    requirement: "It must be on your Tailscale network.",
    failure: "",
    link: "chef://pair?code=ABCD-EFGH",
    shortCode: "ABCD-EFGH",
    address: "100.64.0.1:8787",
    minutes: 5,
    timeLeft: "4:32",
    access: <AccessSelect scopes={["read"]} here="this Mac" onChoose={fn()} onCustomize={fn()} />,
    accessLabel: "Read only",
    copyLink: <CopyLinkButton link="chef://pair?code=ABCD-EFGH" />,
    optionsOpen: false,
    onOptionsOpenChange: fn(),
    onNewCode: fn(),
  },
} satisfies Meta<typeof PairingCodeView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Waiting: Story = {
  play: async ({ args }) => {
    await waitFor(() => expect(screen.getByText("Waiting for your device")).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: /More options/ }));
    await expect(args.onOptionsOpenChange).toHaveBeenCalled();
  },
};

export const MoreOptions: Story = {
  args: { optionsOpen: true },
  play: async () => {
    await expect(await screen.findByTestId("pairing-code")).toHaveTextContent("ABCD-EFGH");
  },
};

export const Creating: Story = {
  args: { stage: "creating", link: null, copyLink: <CopyLinkButton link={null} /> },
};

export const Expired: Story = {
  args: { stage: "expired" },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "New code" }));
    await expect(args.onNewCode).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: { stage: "failed", link: null, failure: "The local service didn’t answer." },
};

export const ChangingAccess: Story = {
  args: { title: "Change access of Phone", changing: true, optionsOpen: true },
};
