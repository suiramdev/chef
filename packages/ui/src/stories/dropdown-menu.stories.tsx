import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconCopyCheck } from "@pixilui/icons/react/copy-check";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

type ContentProps = Pick<ComponentProps<typeof DropdownMenuContent>, "side" | "align">;

function DocumentMenu({ side, align }: ContentProps) {
  const [lastAction, setLastAction] = useState("None");
  const [showRuler, setShowRuler] = useState(true);
  const [showComments, setShowComments] = useState(false);
  const [layout, setLayout] = useState("print");
  const [settled, setSettled] = useState("Closed");

  return (
    <div className="flex min-w-72 flex-col items-start gap-4 p-8">
      <DropdownMenu onOpenChangeComplete={(open) => setSettled(open ? "Open" : "Closed")}>
        <DropdownMenuTrigger render={<Button variant="outline" />}>Document</DropdownMenuTrigger>
        <DropdownMenuContent side={side} align={align} className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Document</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => setLastAction("Created a document")}>
              <IconAdd />
              New
              <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setLastAction("Duplicated the document")}>
              <IconCopyCheck />
              Duplicate
              <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setLastAction("Renamed the document")}>
              <IconEdit />
              Rename
              <DropdownMenuShortcut>F2</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled onClick={() => setLastAction("Archived the document")}>
              <IconArchive />
              Archive
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Show</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={showRuler} onCheckedChange={setShowRuler}>
              Ruler
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={showComments} onCheckedChange={setShowComments}>
              Comments
            </DropdownMenuCheckboxItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Layout</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={layout} onValueChange={setLayout}>
              <DropdownMenuRadioItem value="print">Print</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="web">Web</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="outline">Outline</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Export as</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => setLastAction("Exported as PDF")}>
                PDF
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLastAction("Exported as Markdown")}>
                Markdown
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setLastAction("Deleted the document")}
          >
            <IconDelete />
            Delete
            <DropdownMenuShortcut>⌘⌫</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ul
        aria-label="Document settings"
        className="flex flex-col gap-1 text-body text-muted-foreground"
      >
        <li>Ruler: {showRuler ? "Visible" : "Hidden"}</li>
        <li>Comments: {showComments ? "Visible" : "Hidden"}</li>
        <li>Layout: {layout}</li>
        <li>Menu: {settled}</li>
      </ul>
      <p role="status" className="text-body">
        Last action: {lastAction}
      </p>
    </div>
  );
}

function ControlledMenu() {
  const [open, setOpen] = useState(false);
  const [closes, setCloses] = useState(0);

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={(next) => {
          if (!next) setCloses((count) => count + 1);
        }}
      >
        <DropdownMenuTrigger render={<Button variant="outline" />}>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem closeOnClick={false} onClick={() => setOpen(false)}>
            Close from outside
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <p role="status" className="text-body">
        Closes: {closes}
      </p>
    </div>
  );
}

const meta = {
  title: "Primitives/Dropdown Menu",
  component: DropdownMenuContent,
  render: ({ side, align }) => <DocumentMenu side={side} align={align} />,
  args: { side: "bottom", align: "start" },
  argTypes: {
    side: { control: "select", options: ["top", "right", "bottom", "left"] },
    align: { control: "select", options: ["start", "center", "end"] },
  },
} satisfies Meta<typeof DropdownMenuContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const KeyboardActions: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Document" });
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: None");

    trigger.focus();
    await userEvent.keyboard("{Enter}");
    const menu = within(await page.findByRole("menu"));
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(menu.getByRole("menuitem", { name: /New/ })).toHaveFocus());

    await waitFor(() => expect(canvas.getByText("Menu: Open")).toBeInTheDocument());

    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(menu.getByRole("menuitem", { name: /Duplicate/ })).toHaveFocus());
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await waitFor(() => expect(canvas.getByText("Menu: Closed")).toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Last action: Duplicated the document",
    );
  },
};

export const DisabledItem: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Document" }));
    const menu = within(await page.findByRole("menu"));
    const archive = menu.getByRole("menuitem", { name: "Archive" });
    await expect(archive).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(archive, { pointerEventsCheck: 0 });
    await expect(page.getByRole("menu")).toBeInTheDocument();
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: None");
  },
};

export const ControlledClose: Story = {
  render: () => <ControlledMenu />,
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Actions" }));
    const menu = within(await page.findByRole("menu"));
    await userEvent.click(menu.getByRole("menuitem", { name: "Close from outside" }));
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent("Closes: 1");
  },
};

export const PreferencesAndSubmenu: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Document" });
    await userEvent.click(trigger);
    const menu = within(await page.findByRole("menu"));

    const comments = menu.getByRole("menuitemcheckbox", { name: "Comments" });
    await expect(comments).toHaveAttribute("aria-checked", "false");
    await userEvent.click(comments);
    await expect(comments).toHaveAttribute("aria-checked", "true");
    await expect(canvas.getByText("Comments: Visible")).toBeInTheDocument();

    const web = menu.getByRole("menuitemradio", { name: "Web" });
    await userEvent.click(web);
    await expect(web).toHaveAttribute("aria-checked", "true");
    await expect(menu.getByRole("menuitemradio", { name: "Print" })).toHaveAttribute(
      "aria-checked",
      "false",
    );

    await expect(canvas.getByText("Layout: web")).toBeInTheDocument();

    const exportAs = menu.getByRole("menuitem", { name: "Export as" });
    exportAs.focus();
    await userEvent.keyboard("{ArrowRight}");
    const markdown = await page.findByRole("menuitem", { name: "Markdown" });
    await userEvent.click(markdown);

    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(canvas.getByRole("status")).toHaveTextContent("Last action: Exported as Markdown");
  },
};
