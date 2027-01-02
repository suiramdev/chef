import { ContextMenuItem } from "@chef/ui/components/context-menu";
import { DropdownMenuItem } from "@chef/ui/components/dropdown-menu";
import { SidebarMenu, SidebarProvider } from "@chef/ui/components/sidebar";
import { IconCheck } from "@pixilui/icons/react/check";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { MissionHoverCardView } from "../../src/renderer/app/MissionHoverCardView";
import {
  MissionNavigationItemView,
  PullRequestIconView,
} from "../../src/renderer/app/MissionNavigationItemView";
import {
  MissionBadgesView,
  MissionBadgeView,
} from "../../src/renderer/shared/plugins/MissionBadgesView";

const meta = {
  title: "App/Mission navigation item",
  component: MissionNavigationItemView,
  subcomponents: { PullRequestIconView },
  decorators: [
    (Story) => (
      <SidebarProvider className="min-h-0 w-64">
        <div className="w-full bg-sidebar p-2 text-sidebar-foreground">
          <SidebarMenu>
            <Story />
          </SidebarMenu>
        </div>
      </SidebarProvider>
    ),
  ],
  args: {
    missionId: "sidebar-scroll",
    name: "Fix the sidebar scroll",
    state: "idle",
    current: false,
    selected: false,
    attention: false,
    offline: false,
    description: "Fix the sidebar scroll · Completed · No pull request",
    quickArchiveLabel: "⌥ click",
    hoverCard: <MissionHoverCardView name="Fix the sidebar scroll" state="idle" elapsed="3h" />,
    contextMenu: <ContextMenuItem>Rename</ContextMenuItem>,
    dropdownMenu: <DropdownMenuItem>Rename</DropdownMenuItem>,
    onOpen: fn(),
    onArchive: fn(),
    onArchiveContextMenu: fn(),
  },
} satisfies Meta<typeof MissionNavigationItemView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  play: async ({ args, canvas }) => {
    const link = canvas.getByRole("link", { name: "Fix the sidebar scroll" });

    await expect(link).toHaveAttribute("href", "/missions/sidebar-scroll");

    await userEvent.tab();
    await userEvent.click(canvas.getByRole("button", { name: "Archive Fix the sidebar scroll" }));
    await expect(args.onArchive).toHaveBeenCalledOnce();

    await userEvent.click(
      canvas.getByRole("button", { name: "More actions for Fix the sidebar scroll" }),
    );

    await waitFor(() => expect(screen.getByRole("menuitem", { name: "Rename" })).toBeVisible());
  },
};

export const Current: Story = {
  args: {
    current: true,
    state: "busy",
    ownerName: "Dev",
    pullRequestIcon: <PullRequestIconView state="open" mergeable="mergeable" />,
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Fix the sidebar scroll, owned by Dev" }),
    ).toHaveAttribute("aria-current", "page");
  },
};

export const NeedsApproval: Story = { args: { state: "attention", attention: true } };

export const Unread: Story = {
  args: {
    state: "unread",
    attention: true,
    pullRequestIcon: <PullRequestIconView state="open" mergeable="conflicting" />,
  },
};

export const Selected: Story = { args: { selected: true } };

export const OnServer: Story = { args: { serverName: "Studio" } };

export const ServerOffline: Story = { args: { serverName: "Studio", offline: true } };

export const SubMissionsShown: Story = {
  args: {
    startedOpen: true,
    onStartedOpenChange: fn(),
    pullRequestIcon: <PullRequestIconView state="open" mergeable="mergeable" />,
  },
  play: async ({ args, canvas }) => {
    const toggle = canvas.getByRole("button", { name: "Sub-missions of Fix the sidebar scroll" });

    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await userEvent.click(toggle);
    await expect(args.onStartedOpenChange).toHaveBeenCalledWith(false);
    await expect(args.onOpen).not.toHaveBeenCalled();
  },
};

export const SubMissionsHidden: Story = {
  args: { startedOpen: false, onStartedOpenChange: fn() },
  play: async ({ args, canvas }) => {
    const toggle = canvas.getByRole("button", { name: "Sub-missions of Fix the sidebar scroll" });

    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(toggle);
    await expect(args.onStartedOpenChange).toHaveBeenCalledWith(true);
  },
};

export const PluginBadge: Story = {
  args: {
    badges: (
      <MissionBadgesView id="badges" icons>
        <MissionBadgeView
          title="Checks"
          label="Passed"
          icon={<IconCheck aria-hidden="true" className="size-3.5 shrink-0" />}
          tone="success"
          icons
        />
      </MissionBadgesView>
    ),
    badgesId: "badges",
    pullRequestIcon: <PullRequestIconView state="open" mergeable="mergeable" />,
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Fix the sidebar scroll" }),
    ).toHaveAccessibleDescription(/No pull request Checks: Passed$/);
  },
};
