import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  AddServerDialogView,
  ServerCheckForm,
  ServerLinkForm,
} from "../../../../src/renderer/pages/settings/ui/AddServerDialogView";
import { ServerSetup } from "../../../../src/renderer/pages/settings/ui/ServerSetup";

const typeCode = fn();
const openSetup = fn();
const back = fn();
const add = fn();

const meta = {
  title: "Settings/Add server",
  component: AddServerDialogView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    children: (
      <ServerLinkForm
        pairAgain={null}
        code=""
        address=""
        typed={false}
        confirmable={null}
        confirmed={false}
        pending={false}
        retrying={false}
        codeProblem={null}
        addressProblem={null}
        problem={null}
        onCodeChange={typeCode}
        onAddressChange={fn()}
        onConfirmedChange={fn()}
        onSetup={openSetup}
        onSubmit={fn()}
      />
    ),
  },
} satisfies Meta<typeof AddServerDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Link: Story = {
  play: async () => {
    const code = await screen.findByRole("textbox", { name: "Link or code" });

    await waitFor(() => expect(code).toHaveFocus());
    await userEvent.type(code, "K");
    await expect(typeCode).toHaveBeenCalledWith("K");
    await userEvent.click(screen.getByRole("button", { name: "Set up a new server" }));
    await expect(openSetup).toHaveBeenCalledOnce();
  },
};

export const CodeAndAddress: Story = {
  args: {
    children: (
      <ServerLinkForm
        pairAgain={null}
        code="K7PX-2MQ4"
        address="http://studio.netbird.cloud:8787"
        typed
        confirmable="studio.netbird.cloud"
        confirmed={false}
        pending={false}
        retrying
        codeProblem={null}
        addressProblem="Chef didn’t answer at this address."
        problem="Confirm that this is the server's NetBird address, or use https."
        onCodeChange={fn()}
        onAddressChange={fn()}
        onConfirmedChange={fn()}
        onSetup={fn()}
        onSubmit={fn()}
      />
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("textbox", { name: "Address" })).toBeInvalid();
    await expect(screen.getByRole("checkbox")).toHaveAccessibleDescription(/studio\.netbird/);
    await expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  },
};

export const PairAgain: Story = {
  args: {
    children: (
      <ServerLinkForm
        pairAgain="Studio"
        code="chef://pair?code=K7PX"
        address=""
        typed={false}
        confirmable={null}
        confirmed={false}
        pending
        retrying={false}
        codeProblem={null}
        addressProblem={null}
        problem={null}
        onCodeChange={fn()}
        onAddressChange={fn()}
        onConfirmedChange={fn()}
        onSetup={fn()}
        onSubmit={fn()}
      />
    ),
  },
};

export const CheckDetails: Story = {
  args: {
    children: (
      <ServerCheckForm
        known={false}
        knownName="Studio"
        machineName="studio"
        computer="studio, Linux"
        url="https://studio.tailnet.ts.net"
        connection="Encrypted with https"
        here="this Mac"
        access="Full access"
        name="studio"
        pending={false}
        problem={null}
        onNameChange={fn()}
        onBack={back}
        onSubmit={add}
      />
    ),
  },
  play: async () => {
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Add studio?" })).toBeVisible());
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await expect(add).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await expect(back).toHaveBeenCalledOnce();
  },
};

export const KnownServer: Story = {
  args: {
    children: (
      <ServerCheckForm
        known
        knownName="Studio"
        machineName="studio"
        computer="studio, Linux"
        url="http://100.64.0.4:8787"
        connection="Private network"
        here="this computer"
        access="View only"
        name="Studio"
        pending={false}
        problem="The code expired. Get a new link from the server."
        onNameChange={fn()}
        onBack={fn()}
        onSubmit={fn()}
      />
    ),
  },
};

export const Setup: Story = {
  args: { children: <ServerSetup onBack={fn()} onDone={fn()} /> },
};
