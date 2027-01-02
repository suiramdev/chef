import { SidebarProvider } from "@chef/ui/components/sidebar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  PluginSectionFailedView,
  PluginSectionView,
} from "../../src/renderer/app/PluginSectionsView";

const meta = {
  title: "App/Plug-in sections",
  component: PluginSectionView,
  subcomponents: { PluginSectionFailedView },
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
    title: "Pinned",
    open: true,
    onOpenChange: fn(),
    children: <p className="px-2 py-1 text-body">Fix the sidebar scroll</p>,
  },
} satisfies Meta<typeof PluginSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("group", { name: "Pinned" })).toBeVisible();
    await expect(canvas.getByText("Fix the sidebar scroll")).toBeVisible();
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await expect(canvas.queryByText("Fix the sidebar scroll")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Pinned" }));
    await expect(args.onOpenChange).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: { children: <PluginSectionFailedView title="Pinned" pluginName="Pins" /> },
};
