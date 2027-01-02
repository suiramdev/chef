import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, fn, screen, userEvent } from "storybook/test";

import {
  BulkConfirmationView,
  SelectionMenuItemsView,
  SidebarSelectionView,
} from "../../src/renderer/app/SidebarSelectionView";

const confirm = fn();
const mark = fn();

const meta = {
  title: "App/Sidebar selection",
  component: SidebarSelectionView,
  subcomponents: { BulkConfirmationView, SelectionMenuItemsView },
  args: {
    count: 2,
    confirming: false,
    children: <p className="text-body">Fix the sidebar scroll</p>,
    onClickCapture: fn(),
    onContextMenuCapture: fn(),
    onKeyDown: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof SidebarSelectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Selected: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("2 sidebar items selected");
    await userEvent.click(canvas.getByText("Fix the sidebar scroll"));
    await expect(args.onClickCapture).toHaveBeenCalledOnce();
  },
};

export const Archive: Story = {
  args: {
    confirming: true,
    confirmation: (
      <BulkConfirmationView
        action="archive"
        label="2 missions"
        description="Missions become read-only and move to Archived, at the bottom of the sidebar. Nothing is deleted."
        onConfirm={confirm}
      >
        <li className="truncate">Fix the sidebar scroll</li>
        <li className="truncate">Move billing to its own page</li>
      </BulkConfirmationView>
    ),
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Archive" }));
    await expect(confirm).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
  },
};

export const Delete: Story = {
  args: {
    confirming: true,
    confirmation: (
      <BulkConfirmationView
        action="delete"
        label="1 agent"
        description="Deletes 1 agent and your chats with them. Their replies stay in your missions. This can’t be undone."
        onConfirm={fn()}
      >
        <li className="truncate">Dev</li>
      </BulkConfirmationView>
    ),
  },
};

export const Menu: Story = {
  args: {
    count: 4,
    children: (
      <ContextMenu>
        <ContextMenuTrigger>Fix the sidebar scroll</ContextMenuTrigger>
        <ContextMenuContent>
          <SelectionMenuItemsView
            total={4}
            missions={2}
            archived={1}
            unread
            archiveLabel="2 missions"
            deleteLabel="4 items"
            separated
            onMark={mark}
            onUnarchive={fn()}
            onArchive={fn()}
            onDelete={fn()}
          />
        </ContextMenuContent>
      </ContextMenu>
    ),
  },
  play: async ({ canvas }) => {
    fireEvent.contextMenu(canvas.getByText("Fix the sidebar scroll"));

    await expect(
      await screen.findByRole("menuitem", { name: "Delete 4 items" }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("menuitem", { name: "Mark 2 missions as read" }));
    await expect(mark).toHaveBeenCalledOnce();
  },
};
