import { DropdownMenuItem } from "@chef/ui/components/dropdown-menu";
import { IconElapsed } from "@pixilui/icons/react/elapsed";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  CostRowView,
  CreatedRowView,
  HeaderButtonView,
  MissionDetailsView,
  MissionHeaderView,
  MissionPanelView,
  ModelRowView,
  OwnerRowView,
  ParentRowView,
  TokensRowView,
} from "../../../../src/renderer/pages/mission/ui/MissionHeaderView";
import { MissionCostButtonView } from "../../../../src/renderer/pages/mission/ui/MissionUsageView";
import { AgentAvatarBadge } from "../../../../src/renderer/shared/ui/agent-avatar";
import { DetailRow } from "../../../../src/renderer/shared/ui/detail-row";

const meta = {
  title: "Mission/Header",
  component: MissionHeaderView,
  subcomponents: {
    HeaderButtonView,
    MissionPanelView,
    MissionDetailsView,
    OwnerRowView,
    ModelRowView,
    ParentRowView,
    CreatedRowView,
    CostRowView,
    TokensRowView,
  },
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    name: "Fix the sidebar scroll",
    number: 42,
    open: false,
    sidebarId: "mission-sidebar",
    sidebarOpen: false,
    onOpenChange: fn(),
    onSidebarOpenChange: fn(),
    details: (
      <MissionPanelView label="Mission details">
        <MissionDetailsView
          name="Fix the sidebar scroll"
          menu={<DropdownMenuItem>Rename</DropdownMenuItem>}
          workspaces={<p className="text-sm">chef</p>}
        >
          <OwnerRowView
            agentId="dev"
            name="Dev"
            icon={<AgentAvatarBadge avatar="triangle-ff8a00-round" className="size-4" />}
          />
          <ModelRowView name="Opus" effort="High" />
          <ParentRowView missionId="sidebar" name="Polish the sidebar" />
          <CreatedRowView createdAt="2026-03-02T09:30:00.000Z" elapsed="3h" />
          <CostRowView>
            <MissionCostButtonView cost={1.2345} state={null} onClick={fn()} />
          </CostRowView>
          <TokensRowView tokens="103.5K" />
        </MissionDetailsView>
      </MissionPanelView>
    ),
  },
} satisfies Meta<typeof MissionHeaderView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Mission sidebar" }));
    await expect(args.onSidebarOpenChange).toHaveBeenCalledWith(true);
  },
};

export const Details: Story = {
  render: function Details(args) {
    const [open, setOpen] = useState(false);

    return <MissionHeaderView {...args} open={open} onOpenChange={setOpen} />;
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix the sidebar scroll" }));

    await expect(
      await screen.findByRole("region", { name: "Mission details" }),
    ).toBeInTheDocument();

    await expect(screen.getByRole("link", { name: "Polish the sidebar" })).toHaveAttribute(
      "href",
      "/missions/sidebar",
    );

    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Rename" })).toBeVisible());
  },
};

export const DetailsWithBadge: Story = {
  args: {
    open: true,
    details: (
      <MissionPanelView label="Mission details">
        <MissionDetailsView name="Fix the sidebar scroll">
          <CreatedRowView createdAt="2026-03-02T09:30:00.000Z" elapsed="3h" />
          <DetailRow Icon={IconElapsed} label="Time spent">
            2 h 10 min
          </DetailRow>
        </MissionDetailsView>
      </MissionPanelView>
    ),
  },
  play: async () => {
    await expect(await screen.findByText("Time spent")).toBeInTheDocument();
    await expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
  },
};

export const SidebarOpen: Story = {
  args: { sidebarOpen: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Mission sidebar" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  },
};

export const OnServerWithPluginButton: Story = {
  args: {
    serverName: "Studio",
    buttons: (
      <HeaderButtonView label="Track time">
        <IconElapsed aria-hidden="true" />
      </HeaderButtonView>
    ),
  },
};

export const LongName: Story = {
  args: { name: "Move the billing settings to their own page and keep every old link working" },
};
