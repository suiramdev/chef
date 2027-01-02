import { SidebarMenu, SidebarProvider } from "@chef/ui/components/sidebar";
import { IconProgress } from "@pixilui/icons/react/progress";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import { ProjectEntryView } from "../../src/renderer/app/ProjectEntryView";

const meta = {
  title: "App/Project entry",
  component: ProjectEntryView,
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
    projectId: "chef",
    name: "Chef",
    selectionKey: "project:chef",
    selected: false,
    missions: 1,
    icon: <IconProgress aria-hidden="true" />,
    open: true,
    children: <li className="px-2 text-caption">Fix the sidebar scroll</li>,
    onOpenChange: fn(),
    onNavigate: fn(),
    onHide: fn(),
  },
} satisfies Meta<typeof ProjectEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("Fix the sidebar scroll")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /^Chef/ }));
    await expect(args.onOpenChange).toHaveBeenCalledOnce();

    await userEvent.click(canvas.getByRole("button", { name: "More actions for Chef" }));
    await expect(await screen.findByRole("menuitem", { name: "Project settings" })).toHaveAttribute(
      "href",
      "/settings/projects/chef",
    );
  },
};

export const Hide: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Chef/ }));
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Chef" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Hide" }));
    await expect(args.onHide).toHaveBeenCalledOnce();

    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByRole("button", { name: /^Chef/ }),
    });

    await userEvent.click(await screen.findByRole("menuitem", { name: "Hide" }));
    await expect(args.onHide).toHaveBeenCalledTimes(2);
  },
};

export const Closed: Story = { args: { open: false } };

export const NoMissions: Story = { args: { missions: 0, children: null } };

export const MissionsHidden: Story = {
  args: { missions: 0, emptyLabel: "Agent missions are hidden", children: null },
};

export const NoProject: Story = {
  args: { projectId: null, name: "No project", selectionKey: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: /^More actions/ })).toBeNull();
  },
};

export const OnServer: Story = {
  args: { serverName: "Studio", selectionKey: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Chef on Studio" })).toBeVisible();
  },
};

export const Selected: Story = { args: { selected: true, open: false } };
