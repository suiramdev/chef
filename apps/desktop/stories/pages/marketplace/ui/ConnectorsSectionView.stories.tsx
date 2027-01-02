import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  AddConnectorButton,
  AutomaticUpdatesView,
  ConnectorCategory,
  ConnectorMenuView,
  ConnectorRowView,
  ConnectorsOutOfDate,
  ConnectorStatusButton,
  ConnectorStatusView,
  NoConnectors,
  OpenSignInPage,
  RemoveConnectorDialogView,
} from "../../../../src/renderer/pages/marketplace/ui/ConnectorsSectionView";
import {
  ConnectorIcon,
  EntryRow,
  EntrySection,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";

const add = fn();

const signOut = fn();

const signIn = fn();

const cancel = fn();

const changeUpdates = fn();

const remove = fn();

const changeOpen = fn();

const menu = (
  <ConnectorMenuView
    name="Figma"
    offline={false}
    pending={false}
    busy={false}
    checkable
    canSignIn
    onEdit={fn()}
    onCheck={fn()}
    onSignIn={fn()}
    onSignOut={signOut}
    onRemove={fn()}
  />
);

const meta = {
  title: "Marketplace/Connectors",
  component: ConnectorRowView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  render: (args) => (
    <EntrySection title="Your connectors" layout="list">
      <ConnectorRowView {...args} />
    </EntrySection>
  ),
  args: {
    slug: "figma",
    logo: "/assets/chef.png",
    name: "Figma",
    transport: "http",
    review: false,
    description: "Read your designs and comments.",
    status: <ConnectorStatusView text="Connected · 3 tools" />,
    enabled: true,
    busy: false,
    onToggle: fn(),
    children: menu,
  },
} satisfies Meta<typeof ConnectorRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Enable Figma" }));
    await expect(args.onToggle).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Figma" }));
    await expect(
      await screen.findByRole("menuitem", { name: "Check connection" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await expect(signOut).toHaveBeenCalledOnce();
  },
};

export const UpdateToReview: Story = { args: { review: true } };

export const SignInNeeded: Story = {
  args: {
    status: (
      <ConnectorStatusView text="Sign-in needed">
        <ConnectorStatusButton disabled={false} onClick={signIn}>
          Sign in
        </ConnectorStatusButton>
      </ConnectorStatusView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(signIn).toHaveBeenCalledOnce();
  },
};

export const WaitingForSignIn: Story = {
  args: {
    status: (
      <ConnectorStatusView text="Waiting for sign-in">
        <OpenSignInPage url="https://example.com/sign-in" />
        <ConnectorStatusButton quiet disabled={false} onClick={cancel}>
          Cancel
        </ConnectorStatusButton>
      </ConnectorStatusView>
    ),
    children: (
      <ConnectorMenuView
        name="Figma"
        offline={false}
        pending={false}
        busy={false}
        checkable={false}
        canSignIn={false}
        onEdit={fn()}
        onCheck={fn()}
        onSignIn={fn()}
        onRemove={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await expect(cancel).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Figma" }));

    for (const name of ["Check connection", "Sign in"])
      await expect(await screen.findByRole("menuitem", { name })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
  },
};

export const Failed: Story = {
  args: {
    slug: undefined,
    logo: undefined,
    name: "github",
    transport: "stdio",
    description: "npx -y @modelcontextprotocol/server-github",
    status: (
      <ConnectorStatusView
        text="Couldn’t connect"
        failed
        detail="The command stopped before it answered."
      >
        <ConnectorStatusButton disabled={false} onClick={fn()}>
          Check again
        </ConnectorStatusButton>
      </ConnectorStatusView>
    ),
  },
};

export const Saving: Story = {
  args: {
    busy: true,
    children: (
      <ConnectorMenuView
        name="Figma"
        offline={false}
        pending
        busy
        checkable
        canSignIn
        onEdit={fn()}
        onCheck={fn()}
        onRemove={fn()}
      />
    ),
  },
};

export const Offline: Story = {
  args: {
    busy: true,
    children: (
      <ConnectorMenuView
        name="Figma"
        offline
        pending={false}
        busy
        checkable
        canSignIn
        onEdit={fn()}
        onCheck={fn()}
        onRemove={fn()}
      />
    ),
  },
  render: (args) => (
    <div className="flex flex-col gap-8">
      <ConnectorsOutOfDate />
      <EntrySection title="Your connectors" layout="list">
        <ConnectorRowView {...args} />
      </EntrySection>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "More actions for Figma" })).toBeDisabled();
  },
};

export const None: Story = { render: () => <NoConnectors /> };

export const Category: Story = {
  render: () => (
    <ConnectorCategory label="Design" count={1}>
      <EntryRow
        media={<ConnectorIcon logo="/assets/chef.png" />}
        name="Figma"
        description="Read your designs and comments."
      />
    </ConnectorCategory>
  ),
};

export const AddCustom: Story = {
  render: () => <AddConnectorButton disabled={false} onAdd={add} />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add custom" }));
    await expect(add).toHaveBeenCalledOnce();
  },
};

export const AutomaticUpdates: Story = {
  render: () => <AutomaticUpdatesView automatic disabled={false} onChange={changeUpdates} />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Update connectors automatically" }));
    await expect(changeUpdates).toHaveBeenCalledWith(false);
  },
};

export const Remove: Story = {
  render: () => (
    <RemoveConnectorDialogView
      name="github"
      pending={false}
      error={undefined}
      open
      onOpenChange={changeOpen}
      onRemove={remove}
    />
  ),
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await expect(remove).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(changeOpen).toHaveBeenCalledWith(false);
  },
};

export const RemoveFailed: Story = {
  render: () => (
    <RemoveConnectorDialogView
      name="github"
      pending={false}
      error="Chef couldn’t remove the connector. Try again."
      open
      onOpenChange={fn()}
      onRemove={fn()}
    />
  ),
};
