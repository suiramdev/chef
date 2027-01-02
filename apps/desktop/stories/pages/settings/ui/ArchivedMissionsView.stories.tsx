import { Button } from "@chef/ui/components/button";
import { ContextMenuItem, ContextMenuSeparator } from "@chef/ui/components/context-menu";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconMore } from "@pixilui/icons/react/more";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ArchivedMissionRowView,
  ArchivedMissionsView,
  ArchivedTime,
  SelectionBarView,
} from "../../../../src/renderer/pages/settings/ui/ArchivedMissionsView";
import {
  DeleteArchivedMissionsView,
  DeleteFormView,
} from "../../../../src/renderer/pages/settings/ui/DeleteArchivedMissionsView";
import { ArchivedMissionMenuItemsView } from "../../../../src/renderer/widgets/mission-actions/ui/ArchivedMissionMenuView";

const select = fn();
const restore = fn();
const restoreSelected = fn();
const clear = fn();

const restoreFromMenu = fn();

const menuItems = (
  <ArchivedMissionMenuItemsView
    restoreLabel="Restore"
    disabled={false}
    onRestore={restoreFromMenu}
    onDelete={fn()}
    Item={ContextMenuItem}
    Separator={ContextMenuSeparator}
  />
);

const meta = {
  title: "Settings/Archived missions",
  component: ArchivedMissionsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    selectionBar: (
      <SelectionBarView
        total={2}
        selected={0}
        pending={false}
        deleteAction={null}
        onSelectAll={fn()}
        onRestore={fn()}
        onClear={fn()}
      />
    ),
    children: (
      <>
        <ArchivedMissionRowView
          name="Fix the login redirect"
          projectName="Website"
          archived={<ArchivedTime date="2025-03-04T10:00:00.000Z" />}
          running={false}
          selected={false}
          disabled={false}
          restoring={false}
          selectable
          menuItems={menuItems}
          onSelectedChange={select}
          onRestore={restore}
          onDelete={fn()}
        />
        <ArchivedMissionRowView
          name="Migrate the build"
          projectName="Chef"
          archived={<ArchivedTime date="2025-02-11T16:30:00.000Z" />}
          running
          selected={false}
          disabled={false}
          restoring={false}
          selectable
          menuItems={menuItems}
          onSelectedChange={fn()}
          onRestore={fn()}
          onDelete={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof ArchivedMissionsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Missions: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("checkbox", { name: "Select Fix the login redirect" }));
    await expect(select).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Restore Fix the login redirect" }));
    await expect(restore).toHaveBeenCalledOnce();

    const remove = canvas.getByRole("button", { name: "Delete Migrate the build permanently" });

    await expect(remove).toBeDisabled();
    await expect(remove).toHaveAccessibleDescription(/Still running/);
  },
};

export const SomeSelected: Story = {
  args: {
    selectionBar: (
      <SelectionBarView
        total={2}
        selected={1}
        pending={false}
        deleteAction={
          <DeleteArchivedMissionsView open={false} pending={false} onOpenChange={fn()}>
            <DeleteFormView
              selected={1}
              count={1}
              running={0}
              worktrees={0}
              pending={false}
              error={undefined}
              onDelete={fn()}
            />
          </DeleteArchivedMissionsView>
        }
        onSelectAll={fn()}
        onRestore={restoreSelected}
        onClear={clear}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox", { name: "Select all" })).toBePartiallyChecked();
    await userEvent.click(canvas.getByRole("button", { name: "Restore" }));
    await expect(restoreSelected).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Clear" }));
    await expect(clear).toHaveBeenCalledOnce();
  },
};

export const Restoring: Story = {
  args: {
    children: (
      <ArchivedMissionRowView
        name="Fix the login redirect"
        projectName="Website"
        archived={<ArchivedTime date="2025-03-04T10:00:00.000Z" />}
        running={false}
        selected
        disabled
        restoring
        selectable={false}
        menuItems={menuItems}
        onSelectedChange={fn()}
        onRestore={fn()}
        onDelete={fn()}
      />
    ),
  },
};

export const RowMenu: Story = {
  play: async ({ canvas }) => {
    await userEvent.pointer({
      keys: "[MouseRight]",
      target: canvas.getByText("Fix the login redirect"),
    });

    await userEvent.click(await screen.findByRole("menuitem", { name: "Restore" }));
    await expect(restoreFromMenu).toHaveBeenCalledOnce();
  },
};

export const WithPlugins: Story = {
  args: {
    children: (
      <ArchivedMissionRowView
        name="Fix the login redirect"
        projectName="Website"
        archived={<ArchivedTime date="2025-03-04T10:00:00.000Z" />}
        running={false}
        selected={false}
        disabled={false}
        restoring={false}
        selectable
        badges={<span className="text-caption text-diff-added-foreground">Review: Approved</span>}
        moreActions={
          <WithTooltip label="More actions for Fix the login redirect">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="More actions for Fix the login redirect"
            >
              <IconMore aria-hidden="true" />
            </Button>
          </WithTooltip>
        }
        menuItems={menuItems}
        onSelectedChange={fn()}
        onRestore={fn()}
        onDelete={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Review: Approved")).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "More actions for Fix the login redirect" }),
    ).toBeVisible();
  },
};

export const Empty: Story = {
  args: { selectionBar: undefined, children: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No archived missions")).toBeVisible();
  },
};
