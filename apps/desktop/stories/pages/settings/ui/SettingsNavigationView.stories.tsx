import { Sidebar, SidebarProvider } from "@chef/ui/components/sidebar";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconContrast } from "@pixilui/icons/react/contrast";
import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import { IconSettings } from "@pixilui/icons/react/settings";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Link } from "@tanstack/react-router";
import { expect, fn, userEvent } from "storybook/test";

import {
  SettingsNavigationGroup,
  SettingsNavigationLink,
  SettingsNavigationPluginLink,
  SettingsNavigationView,
  SettingsSubmenuPage,
  SettingsSubmenuView,
} from "../../../../src/renderer/pages/settings/ui/SettingsNavigationView";

const meta = {
  title: "Settings/Navigation",
  component: SettingsNavigationView,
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
    onExit: fn(),
    children: (
      <>
        <SettingsNavigationGroup label="Preferences">
          <SettingsNavigationLink
            label="General"
            icon={<IconSettings aria-hidden="true" />}
            active
            link={<Link to="/settings/general" />}
          />
          <SettingsNavigationLink
            label="Appearance"
            icon={<IconContrast aria-hidden="true" />}
            active={false}
            link={<Link to="/settings/appearance" />}
          />
        </SettingsNavigationGroup>
        <SettingsNavigationGroup label="Agents">
          <SettingsSubmenuView
            label="Agents"
            icon={<IconAgent aria-hidden="true" />}
            active={false}
            open={false}
            onOpenChange={fn()}
            link={<Link to="/settings/agents" />}
          >
            <SettingsSubmenuPage
              label="All agents"
              active={false}
              link={<Link to="/settings/agents" />}
            />
          </SettingsSubmenuView>
        </SettingsNavigationGroup>
      </>
    ),
  },
} satisfies Meta<typeof SettingsNavigationView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Pages: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("link", { name: "General" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await expect(canvas.getByRole("link", { name: "Appearance" })).not.toHaveAttribute(
      "aria-current",
    );

    await userEvent.click(canvas.getByRole("link", { name: "Exit settings" }));
    await expect(args.onExit).toHaveBeenCalledOnce();
  },
};

export const PluginPages: Story = {
  args: {
    children: (
      <SettingsNavigationGroup label="Plug-ins">
        <SettingsNavigationPluginLink
          name="Focus timer"
          icon={<IconPuzzle aria-hidden="true" />}
          active
          link={<Link to="/settings/general" aria-current="page" />}
        />
        <SettingsNavigationPluginLink
          name="Release calendar for the whole design team"
          icon={<IconPuzzle aria-hidden="true" />}
          active={false}
          link={<Link to="/settings/appearance" />}
        />
      </SettingsNavigationGroup>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Focus timer" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
};

export const OpenSubmenu: Story = {
  args: {
    children: (
      <SettingsNavigationGroup label="Agents">
        <SettingsSubmenuView
          label="Agents"
          icon={<IconAgent aria-hidden="true" />}
          active
          open
          onOpenChange={fn()}
          link={<Link to="/settings/agents" />}
        >
          <SettingsSubmenuPage
            label="All agents"
            active={false}
            link={<Link to="/settings/agents" />}
          />
          <SettingsSubmenuPage label="Dev" active link={<Link to="/settings/agents" />} />
        </SettingsSubmenuView>
      </SettingsNavigationGroup>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Hide Agents pages" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await expect(canvas.getByRole("link", { name: "Dev" })).toHaveAttribute("aria-current", "page");
  },
};

export const ClosedActiveSubmenu: Story = {
  args: {
    children: (
      <SettingsNavigationGroup label="Agents">
        <SettingsSubmenuView
          label="Agents"
          icon={<IconAgent aria-hidden="true" />}
          active
          open={false}
          onOpenChange={fn()}
          link={<Link to="/settings/agents" />}
        >
          <SettingsSubmenuPage label="Dev" active link={<Link to="/settings/agents" />} />
        </SettingsSubmenuView>
      </SettingsNavigationGroup>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Agents" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  },
};
