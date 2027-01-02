import { Button } from "@chef/ui/components/button";
import { ContextMenuItem } from "@chef/ui/components/context-menu";
import { SidebarProvider } from "@chef/ui/components/sidebar";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconMore } from "@pixilui/icons/react/more";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  ArchivedMissionItemView,
  ArchivedMissionsView,
} from "../../src/renderer/app/ArchivedMissionsView";
import { PruneAllArchivedView } from "../../src/renderer/app/PruneAllArchivedView";
import {
  MissionBadgesView,
  MissionBadgeView,
} from "../../src/renderer/shared/plugins/MissionBadgesView";

const meta = {
  title: "App/Archived missions",
  component: ArchivedMissionsView,
  subcomponents: { ArchivedMissionItemView },
  decorators: [
    (Story) => (
      <SidebarProvider className="min-h-0 w-64">
        <div className="flex h-96 w-full flex-col bg-sidebar text-sidebar-foreground">
          <Story />
        </div>
      </SidebarProvider>
    ),
  ],
  args: {
    open: true,
    onOpenChange: fn(),
    count: 2,
    prune: (
      <PruneAllArchivedView available open={false} onOpen={fn()} onOpenChange={fn()}>
        {null}
      </PruneAllArchivedView>
    ),
    children: (
      <>
        <ArchivedMissionItemView
          missionId="sidebar-scroll"
          name="Fix the sidebar scroll"
          title="Fix the sidebar scroll · Chef"
          current={false}
          selected={false}
          pending={false}
          contextMenu={<ContextMenuItem>Delete permanently</ContextMenuItem>}
          onOpen={fn()}
          onUnarchive={fn()}
          onDelete={fn()}
        />
        <ArchivedMissionItemView
          missionId="billing-page"
          name="Move billing to its own page"
          title="Move billing to its own page · Website"
          current
          selected={false}
          pending={false}
          contextMenu={<ContextMenuItem>Delete permanently</ContextMenuItem>}
          onOpen={fn()}
          onUnarchive={fn()}
          onDelete={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof ArchivedMissionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Move billing to its own page" }),
    ).toHaveAttribute("aria-current", "page");

    fireEvent.contextMenu(canvas.getByRole("link", { name: "Fix the sidebar scroll" }));

    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "Delete permanently" })).toBeVisible(),
    );
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Archived" }));
    await expect(args.onOpenChange).toHaveBeenCalledOnce();
  },
};

export const Empty: Story = { args: { count: 0, prune: null, children: null } };

export const Selected: Story = {
  args: {
    count: 1,
    children: (
      <ArchivedMissionItemView
        missionId="sidebar-scroll"
        name="Fix the sidebar scroll"
        title="Fix the sidebar scroll · Chef"
        current={false}
        selected
        pending
        contextMenu={<ContextMenuItem>Delete permanently</ContextMenuItem>}
        onOpen={fn()}
        onUnarchive={fn()}
        onDelete={fn()}
      />
    ),
  },
};

export const PluginParts: Story = {
  args: {
    count: 1,
    children: (
      <ArchivedMissionItemView
        missionId="sidebar-scroll"
        name="Fix the sidebar scroll"
        title="Fix the sidebar scroll · Chef"
        current={false}
        selected
        pending={false}
        badges={
          <MissionBadgesView id="badges" icons>
            <MissionBadgeView
              title="Checks"
              label="Passed"
              icon={<IconCheck aria-hidden="true" className="size-3.5 shrink-0" />}
              tone="success"
              icons
            />
          </MissionBadgesView>
        }
        badgesId="badges"
        contextMenu={<ContextMenuItem>Delete permanently</ContextMenuItem>}
        renderMoreActions={(onOpenChange) => (
          <WithTooltip label="More actions">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="More actions for Fix the sidebar scroll"
              onClick={() => onOpenChange(true)}
            >
              <IconMore aria-hidden="true" />
            </Button>
          </WithTooltip>
        )}
        onOpen={fn()}
        onUnarchive={fn()}
        onDelete={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole("link", { name: "Fix the sidebar scroll" }),
    ).toHaveAccessibleDescription("Selected Checks: Passed");

    await userEvent.click(
      canvas.getByRole("button", { name: "More actions for Fix the sidebar scroll" }),
    );

    await expect(canvas.getByRole("listitem")).toHaveAttribute("data-menu-open");
  },
};
