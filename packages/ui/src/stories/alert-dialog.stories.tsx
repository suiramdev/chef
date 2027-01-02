import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { IconDelete } from "@pixilui/icons/react/delete";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const initialItems = ["Draft notes.txt", "Old invoice.pdf", "Screenshot.png"];

function EmptyTrash({ size = "default" }: { size?: "default" | "sm" }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(initialItems);

  return (
    <div className="w-72 flex flex-col gap-4">
      <ul aria-label="Trash" className="flex flex-col gap-1 text-body">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p role="status" className="text-body text-muted-foreground">
        {items.length === 0 ? "Trash is empty" : `${items.length} items in trash`}
      </p>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger
          className="self-start"
          render={<Button variant="destructive" disabled={items.length === 0} />}
        >
          Empty trash
        </AlertDialogTrigger>
        <AlertDialogContent size={size}>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <IconDelete />
            </AlertDialogMedia>
            <AlertDialogTitle>Empty trash?</AlertDialogTitle>
            <AlertDialogDescription>
              All {items.length} items will be permanently deleted. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setItems([]);
                setOpen(false);
              }}
            >
              Delete permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const meta = {
  title: "Primitives/Alert Dialog",
  component: AlertDialogContent,
  args: { size: "default" },
  argTypes: { size: { control: "select", options: ["default", "sm"] } },
  render: ({ size }) => <EmptyTrash size={size} />,
} satisfies Meta<typeof AlertDialogContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const DestructiveConfirmation: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Empty trash" });
    const status = canvas.getByRole("status");

    await userEvent.click(trigger);
    const alert = await page.findByRole("alertdialog", { name: "Empty trash?" });
    await expect(alert).toHaveAccessibleDescription(
      "All 3 items will be permanently deleted. This cannot be undone.",
    );

    await userEvent.click(within(alert).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(page.queryByRole("alertdialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(status).toHaveTextContent("3 items in trash");
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);

    await userEvent.keyboard("{Enter}");
    const confirm = within(await page.findByRole("alertdialog", { name: "Empty trash?" }));
    await userEvent.click(confirm.getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(page.queryByRole("alertdialog")).not.toBeInTheDocument());
    await expect(status).toHaveTextContent("Trash is empty");
    await expect(canvas.queryAllByRole("listitem")).toHaveLength(0);
    await expect(trigger).toBeDisabled();
  },
};

export const Small: Story = { args: { size: "sm" } };
