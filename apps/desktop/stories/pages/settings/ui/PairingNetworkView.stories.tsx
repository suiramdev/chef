import { Dialog, DialogContent } from "@chef/ui/components/dialog";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  PairingNetworkOption,
  PairingNetworkView,
} from "../../../../src/renderer/pages/settings/ui/PairingNetworkView";

const meta = {
  title: "Settings/Pairing network",
  component: PairingNetworkView,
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
    here: "this Mac",
    detected: true,
    folded: true,
    option: "tailscale",
    chosenLabel: "Tailscale",
    chosenBadge: "Detected",
    chosenDescription: "Your devices on the same Tailscale network can connect.",
    publicUrl: "",
    portText: "8787",
    portProblem: null,
    publicUrlProblem: null,
    listenerProblem: null,
    pending: false,
    onOptionChange: fn(),
    onPublicUrlChange: fn(),
    onPortTextChange: fn(),
    onSubmit: fn(),
    children: (
      <>
        <PairingNetworkOption
          value="tailscale"
          label="Tailscale"
          description="Your devices on the same network can connect."
          badge="Detected"
          selectable
          chosen
        />
        <PairingNetworkOption
          value="netbird"
          label="NetBird"
          description="Start NetBird to use it."
          badge="Not running"
          selectable={false}
          chosen={false}
        />
        <PairingNetworkOption
          value="loopback"
          label="Your own https address"
          description="Use a proxy you run."
          badge={null}
          selectable
          chosen={false}
        />
      </>
    ),
  },
} satisfies Meta<typeof PairingNetworkView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Detected: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: /Network and port/ }));
    await userEvent.click(await screen.findByRole("radio", { name: /Your own https address/ }));
    await expect(args.onOptionChange).toHaveBeenCalledWith("loopback");
    await userEvent.click(screen.getByRole("button", { name: "Turn on and show code" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const NothingDetected: Story = {
  args: {
    detected: false,
    folded: false,
    option: "loopback",
    children: (
      <>
        <PairingNetworkOption
          value="tailscale"
          label="Tailscale"
          description="Start Tailscale to use it."
          badge="Not running"
          selectable={false}
          chosen={false}
        />
        <PairingNetworkOption
          value="loopback"
          label="Your own https address"
          description="Use a proxy you run."
          badge={null}
          selectable
          chosen
        />
      </>
    ),
  },
  play: async () => {
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: "Https address" })).toBeVisible(),
    );
  },
};

export const PortTaken: Story = {
  args: { portProblem: "Another app uses port 8787." },
  play: async () => {
    await waitFor(() => expect(screen.getByText("Another app uses port 8787.")).toBeVisible());
  },
};

export const TurningOn: Story = { args: { pending: true } };

export const Failed: Story = { args: { listenerProblem: "Chef couldn’t open the port." } };
