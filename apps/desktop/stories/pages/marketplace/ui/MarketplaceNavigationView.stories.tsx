import { Sidebar, SidebarProvider } from "@chef/ui/components/sidebar";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconConnector } from "@pixilui/icons/react/connector";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Link } from "@tanstack/react-router";
import { expect, fn, userEvent } from "storybook/test";

import {
  ConnectorNavigationIcon,
  MarketplaceItemLink,
  MarketplaceItems,
  MarketplaceNavigationView,
  MarketplaceSectionLink,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceNavigationView";

const meta = {
  title: "Marketplace/Navigation",
  component: MarketplaceNavigationView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <SidebarProvider>
        <Sidebar collapsible="none">
          <Story />
        </Sidebar>
      </SidebarProvider>
    ),
  ],
  args: {
    onFollowLink: fn(),
    sections: (
      <>
        <MarketplaceSectionLink
          section="agents"
          label="Agents"
          icon={<IconAgent aria-hidden="true" />}
          active={false}
        />
        <MarketplaceSectionLink
          section="connectors"
          label="Connectors"
          icon={<IconConnector aria-hidden="true" />}
          active
        />
      </>
    ),
  },
} satisfies Meta<typeof MarketplaceNavigationView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sections: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("link", { name: "Connectors" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await userEvent.click(canvas.getByText("Browse"));
    await expect(args.onFollowLink).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("link", { name: "Exit Marketplace" }));
    await expect(args.onFollowLink).toHaveBeenCalledOnce();
  },
};

export const WithYourConnectors: Story = {
  args: {
    children: (
      <MarketplaceItems label="Your connectors">
        <MarketplaceItemLink
          label="Chef tools"
          media={<ConnectorNavigationIcon logo="/assets/chef.png" />}
          active
          update
          link={<Link to="/marketplace/connectors" />}
        />
        <MarketplaceItemLink
          label="github"
          media={<ConnectorNavigationIcon logo={undefined} />}
          active={false}
          update={false}
          link={<Link to="/marketplace/connectors" />}
        />
      </MarketplaceItems>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Your connectors" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: /Chef tools/ })).toHaveTextContent("Update");
  },
};
