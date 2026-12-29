import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import {
  ConnectorLogoView,
  MarketGroupView,
  MarketItemView,
  MarketStatusView,
  MarketView,
  OldCatalogView,
} from "../../../src/screens/marketplace/index-view";
import { AvatarView } from "../../../src/ui/avatar-view";
import { Chip } from "../../../src/ui/controls";
import { Icon } from "../../../src/ui/icon";

const open = fn();
const retry = fn();

const logo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='30' height='30'%3E%3Ccircle cx='15' cy='15' r='15' fill='teal'/%3E%3C/svg%3E";

const meta = {
  title: "Screens/Marketplace/List",
  component: MarketView,
  args: {
    section: "agents",
    query: "",
    onSection: fn(),
    onQuery: fn(),
    onAdd: fn(),
    filters: (
      <>
        <Chip label="Installed" count={1} onPress={fn()} />
        <Chip label="Code" onPress={fn()} />
      </>
    ),
    children: (
      <MarketGroupView title="Code">
        <MarketItemView
          media={<AvatarView avatar="fox" size={42} />}
          title="Bug Fixer"
          detail="Reproduces a bug, then fixes its cause."
          state="Added"
          tone="neutral"
          onOpen={open}
        />
        <MarketItemView
          media={<AvatarView avatar="chef" size={42} />}
          title="Reviewer"
          detail="Reads a change and says what to fix."
          onOpen={fn()}
        />
      </MarketGroupView>
    ),
  },
} satisfies Meta<typeof MarketView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Agents: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Bug Fixer/ }));
    await expect(open).toHaveBeenCalled();
    await userEvent.click(canvas.getByText("Plug-ins"));
    await expect(args.onSection).toHaveBeenCalledWith("plugins");
    await userEvent.type(canvas.getByPlaceholderText("Search agents"), "b");
    await expect(args.onQuery).toHaveBeenCalledWith("b");
    await userEvent.click(canvas.getByRole("button", { name: "Create an agent" }));
    await expect(args.onAdd).toHaveBeenCalled();
  },
};

export const Connectors: Story = {
  args: {
    section: "connectors",
    children: (
      <MarketGroupView title="">
        <MarketItemView
          media={<ConnectorLogoView source={logo} />}
          title="Linear"
          detail="Reads and updates issues."
          state="Update"
          tone="warn"
          onOpen={fn()}
        />
        <MarketItemView
          media={<Icon icon="tool" size={26} />}
          title="files"
          detail="Added by you"
          state="Failed"
          tone="bad"
          onOpen={fn()}
        />
      </MarketGroupView>
    ),
  },
};

export const OldCatalog: Story = {
  args: { notices: <OldCatalogView onRetry={retry} /> },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(retry).toHaveBeenCalled();
  },
};

export const NoMatch: Story = {
  args: { section: "plugins", query: "spreadsheet", empty: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No plug-ins match")).toBeVisible();
    await expect(canvas.queryByText("Bug Fixer")).toBeNull();
  },
};

export const ReadOnly: Story = { args: { onAdd: undefined } };

export const Loading: Story = { render: () => <MarketStatusView onRetry={fn()} /> };

export const Failed: Story = {
  render: () => <MarketStatusView error="Studio didn’t answer." onRetry={fn()} />,
};
