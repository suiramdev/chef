import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import { IconCopyCheck } from "@pixilui/icons/react/copy-check";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function FileCard(args: ComponentProps<typeof ContextMenu>) {
  const [lastAction, setLastAction] = useState("None");
  const [pinned, setPinned] = useState(false);
  const [color, setColor] = useState("none");

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <ContextMenu {...args}>
        <ContextMenuTrigger className="flex h-36 w-72">
          <div className="flex size-full flex-col items-center justify-center gap-1 rounded-container border border-dashed text-body">
            <span className="weight-semibold">Quarterly report</span>
            <span className="text-muted-foreground">Right-click this card</span>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <ContextMenuGroup>
            <ContextMenuLabel>File</ContextMenuLabel>
            <ContextMenuItem onClick={() => setLastAction("Renamed the file")}>
              <IconEdit />
              Rename
              <ContextMenuShortcut>F2</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onClick={() => setLastAction("Duplicated the file")}>
              <IconCopyCheck />
              Duplicate
              <ContextMenuShortcut>⌘D</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSub>
              <ContextMenuSubTrigger>Move to</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuItem onClick={() => setLastAction("Moved to Drafts")}>
                  Drafts
                </ContextMenuItem>
                <ContextMenuItem onClick={() => setLastAction("Moved to Shared")}>
                  Shared
                </ContextMenuItem>
              </ContextMenuSubContent>
            </ContextMenuSub>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuCheckboxItem checked={pinned} onCheckedChange={setPinned}>
            Pinned
          </ContextMenuCheckboxItem>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuLabel>Color label</ContextMenuLabel>
            <ContextMenuRadioGroup value={color} onValueChange={setColor}>
              <ContextMenuRadioItem value="none">None</ContextMenuRadioItem>
              <ContextMenuRadioItem value="blue">Blue</ContextMenuRadioItem>
              <ContextMenuRadioItem value="green">Green</ContextMenuRadioItem>
            </ContextMenuRadioGroup>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={() => setLastAction("Deleted the file")}>
            <IconDelete />
            Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <ul aria-label="File details" className="flex flex-col gap-1 text-body text-muted-foreground">
        <li>Pinned: {pinned ? "Yes" : "No"}</li>
        <li>Color label: {color}</li>
      </ul>
      <p role="status" className="text-body">
        Last action: {lastAction}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Context Menu",
  component: ContextMenu,
  render: (args) => <FileCard {...args} />,
  args: { disabled: false, loopFocus: true },
  argTypes: {
    disabled: { control: "boolean" },
    loopFocus: { control: "boolean" },
    open: { control: false },
    defaultOpen: { control: false },
    onOpenChange: { control: false },
  },
} satisfies Meta<typeof ContextMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RightClick: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const target = canvas.getByText("Right-click this card");
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: None");

    await userEvent.pointer({ keys: "[MouseRight]", target });
    const menu = within(await page.findByRole("menu"));
    await userEvent.click(menu.getByRole("menuitem", { name: /Duplicate/ }));
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: Duplicated the file");

    await userEvent.pointer({ keys: "[MouseRight]", target });
    const reopened = within(await page.findByRole("menu"));
    const pinned = reopened.getByRole("menuitemcheckbox", { name: "Pinned" });
    await userEvent.click(pinned);
    await expect(pinned).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByText("Pinned: Yes")).toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: Duplicated the file");
  },
};

export const KeyboardNavigation: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const target = canvas.getByText("Right-click this card");

    await userEvent.pointer({ keys: "[MouseRight]", target });
    const popup = await page.findByRole("menu");
    const menu = within(popup);

    await waitFor(() =>
      expect(popup.contains(canvasElement.ownerDocument.activeElement)).toBe(true),
    );

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(menu.getByRole("menuitem", { name: /Rename/ })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(menu.getByRole("menuitem", { name: /Duplicate/ })).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    const moveTo = menu.getByRole("menuitem", { name: "Move to" });
    await waitFor(() => expect(moveTo).toHaveFocus());
    await userEvent.keyboard("{ArrowRight}");
    const shared = await page.findByRole("menuitem", { name: "Shared" });
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(shared).toHaveFocus());
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: Moved to Shared");
  },
};
