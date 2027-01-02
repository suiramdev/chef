import { SidebarProvider } from "@chef/ui/components/sidebar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  MissionSectionEntryView,
  MissionsSectionView,
  ProjectVisibilityItemView,
  StartedMissionsView,
} from "../../src/renderer/app/MissionsSectionView";
import { RepositoryIconView } from "../../src/renderer/entities/repository";

const toggle = fn();

const showChef = fn();

const showWebsite = fn();

const meta = {
  title: "App/Missions section",
  component: MissionsSectionView,
  subcomponents: { MissionSectionEntryView, ProjectVisibilityItemView, StartedMissionsView },
  decorators: [
    (Story) => (
      <SidebarProvider className="min-h-0 w-64">
        <div className="w-full bg-sidebar text-sidebar-foreground">
          <Story />
        </div>
      </SidebarProvider>
    ),
  ],
  args: {
    sort: "mission-status",
    disabled: false,
    showAgentMissions: true,
    projectItems: (
      <>
        <ProjectVisibilityItemView
          name="Chef"
          icon={<RepositoryIconView provider="github" />}
          shown
          onShownChange={showChef}
        />
        <ProjectVisibilityItemView
          name="Website"
          serverName="Studio"
          icon={<RepositoryIconView />}
          shown={false}
          onShownChange={showWebsite}
        />
      </>
    ),
    children: (
      <>
        <MissionSectionEntryView label="In progress" missions={4} open onOpenChange={toggle}>
          <li className="px-2 text-caption">Fix the sidebar scroll</li>
          <StartedMissionsView name="Fix the sidebar scroll" open>
            <li className="px-2 text-caption">Check the scroll on Windows</li>
          </StartedMissionsView>
          <li className="px-2 text-caption">Split the settings page</li>
          <StartedMissionsView name="Split the settings page" open={false}>
            <li className="px-2 text-caption">Move the theme picker</li>
          </StartedMissionsView>
        </MissionSectionEntryView>
        <MissionSectionEntryView label="Completed" missions={4} open={false} onOpenChange={fn()}>
          <li className="px-2 text-caption">Move billing to its own page</li>
        </MissionSectionEntryView>
      </>
    ),
    onSortChange: fn(),
    onShowAgentMissionsChange: fn(),
    onNavigate: fn(),
    onAddProject: fn(),
    renderProjectDrawer: (trigger) => trigger,
  },
} satisfies Meta<typeof MissionsSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sections: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("list", { name: "Missions by mission status" })).toBeVisible();
    await expect(
      canvas.getByRole("list", { name: "Missions started by Fix the sidebar scroll" }),
    ).toBeVisible();

    await expect(canvas.queryByText("Move the theme picker")).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "In progress" }));
    await expect(toggle).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "More actions for Missions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Add a project" }));
    await expect(args.onAddProject).toHaveBeenCalledOnce();
  },
};

export const Visibility: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Missions" }));
    const agentMissions = await screen.findByRole("menuitemcheckbox", { name: "Agent missions" });

    await expect(agentMissions).toBeChecked();

    await userEvent.click(agentMissions);
    await expect(args.onShowAgentMissionsChange).toHaveBeenCalledWith(false, expect.anything());

    await userEvent.click(screen.getByRole("menuitem", { name: "Projects" }));
    const chef = await screen.findByRole("menuitemcheckbox", { name: "Chef" });
    const website = screen.getByRole("menuitemcheckbox", { name: "Website on Studio" });

    await expect(chef).toBeChecked();
    await expect(website).not.toBeChecked();

    await userEvent.click(chef);
    await expect(showChef).toHaveBeenCalledWith(false);

    await userEvent.click(website);
    await expect(showWebsite).toHaveBeenCalledWith(true);
  },
};

export const Empty: Story = {
  args: {
    sort: "project",
    projectItems: undefined,
    emptyLabel: "No missions yet",
    children: null,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Missions" }));
    await expect(await screen.findByRole("menuitem", { name: "Projects" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  },
};

export const EverythingHidden: Story = {
  args: {
    sort: "project",
    showAgentMissions: false,
    emptyLabel: "Everything is hidden",
    children: null,
  },
};

export const Connecting: Story = {
  args: { sort: "project", disabled: true, children: null },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Add project" })).toBeDisabled();
  },
};
