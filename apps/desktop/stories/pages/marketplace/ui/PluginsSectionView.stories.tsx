import type { Meta, StoryObj } from "@storybook/react-vite";
import { Link } from "@tanstack/react-router";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  EntrySection,
  EntrySwitch,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import {
  AddPluginButtons,
  FoldersMenuView,
  InstalledPluginView,
  NewPartsButtonView,
  NoPluginsAdded,
  OtherPluginsHint,
  PinnedBadgeView,
  PluginListActions,
  PluginMenuView,
  PluginUpdatesNotice,
} from "../../../../src/renderer/pages/marketplace/ui/PluginsSectionView";

const act = fn();
const remove = fn();
const reorder = fn();

const foldersMenu = (
  <FoldersMenuView
    onInspect={act}
    onReorder={reorder}
    onShowExtensions={act}
    onShowSettings={act}
  />
);

const meta = {
  title: "Marketplace/Plug-ins section",
  component: InstalledPluginView,
  parameters: { layout: "padded" },
  args: {
    slug: "pi-web-access",
    name: "Web access",
    example: false,
    local: false,
    outdated: false,
    description: "npm · 1.4.0",
    children: <EntrySwitch name="Web access" enabled busy={false} onToggle={act} />,
  },
  render: (args) => (
    <EntrySection title="From the Marketplace" layout="list">
      <InstalledPluginView {...args} />
    </EntrySection>
  ),
} satisfies Meta<typeof InstalledPluginView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Installed: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Web access" })).toHaveAttribute(
      "href",
      "/marketplace/plugins/pi-web-access",
    );
  },
};

export const EveryBadge: Story = {
  args: { example: true, local: true, outdated: true, pinned: <PinnedBadgeView version="1.4.0" /> },
};

export const AddedByYou: Story = {
  args: { slug: undefined, name: "Compact header", local: true, description: "Local folder" },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link")).toBeNull();
  },
};

export const NewPart: Story = {
  args: {
    description: "New and off: its part in Chef’s local service",
    children: <NewPartsButtonView name="Web access" busy={false} onTurnOn={act} />,
  },
};

export const WithMenu: Story = {
  args: {
    outdated: true,
    children: (
      <PluginMenuView
        name="Web access"
        packageName="pi-web-access"
        folderLabel="Show in Finder"
        busy={false}
        onUpdate={act}
        onShowChanges={act}
        onShowFolder={act}
        onCopySource={act}
        onRemove={remove}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Web access" }));
    await expect(
      await screen.findByRole("menuitem", { name: "Update pi-web-access" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("menuitem", { name: "Remove…" }));
    await expect(remove).toHaveBeenCalledOnce();
  },
};

export const FolderMenuOnly: Story = {
  args: {
    slug: undefined,
    name: "notes",
    description: "Extensions folder",
    children: (
      <PluginMenuView
        name="notes"
        packageName={undefined}
        folderLabel="Show in Finder"
        busy={false}
        onShowFolder={act}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for notes" }));
    await screen.findByRole("menuitem", { name: "Show in Finder" });
    await expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  },
};

export const PluginWithSettings: Story = {
  args: {
    slug: undefined,
    name: "Focus timer",
    description: "Interface · Local folder · 1.2.0",
    children: (
      <PluginMenuView
        name="Focus timer"
        packageName={undefined}
        folderLabel="Show in Finder"
        busy={false}
        settingsLink={<Link to="/settings/general" />}
        onShowChanges={act}
      />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Focus timer" }));
    await expect(await screen.findByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      expect.stringContaining("/settings/general"),
    );
  },
};

export const ListActions: Story = {
  render: () => (
    <PluginListActions checkable checking={false} checked="5 min ago" onCheck={act} onRefresh={act}>
      {foldersMenu}
    </PluginListActions>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Checked 5 min ago · Check now" }));
    await expect(act).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More plug-in actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Change order…" }));
    await expect(reorder).toHaveBeenCalledOnce();
  },
};

export const CheckingForUpdates: Story = {
  render: () => (
    <PluginListActions checkable checking checked={undefined} onCheck={act} onRefresh={act}>
      {foldersMenu}
    </PluginListActions>
  ),
};

export const NoneAdded: Story = {
  render: () => (
    <NoPluginsAdded
      actions={
        <PluginListActions
          checkable={false}
          checking={false}
          checked={undefined}
          onCheck={act}
          onRefresh={act}
        >
          {foldersMenu}
        </PluginListActions>
      }
    />
  ),
};

export const OneUpdate: Story = {
  render: () => (
    <PluginUpdatesNotice names="Web access" several={false} updating={false} onUpdate={act} />
  ),
};

export const SeveralUpdates: Story = {
  render: () => (
    <PluginUpdatesNotice
      names="Web access and Focus timer"
      several
      updating={false}
      onUpdate={act}
    />
  ),
};

export const Updating: Story = {
  render: () => (
    <PluginUpdatesNotice names="Web access and Focus timer" several updating onUpdate={act} />
  ),
};

export const AddButtons: Story = {
  render: () => <AddPluginButtons onAdd={act} onCreate={act} />,
};

export const Hint: Story = { render: () => <OtherPluginsHint /> };
