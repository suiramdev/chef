import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@chef/ui/components/sheet";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function Editor({
  instant = false,
  closeLabel = "Close",
  side = "right",
}: {
  instant?: boolean;
  closeLabel?: string;
  side?: "top" | "right" | "bottom" | "left";
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Workshop");
  const [draft, setDraft] = useState(name);

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <p role="status">Saved name: {name}</p>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          setOpen(next);

          if (next) setDraft(name);
        }}
      >
        <SheetTrigger render={<Button variant="outline" />}>Rename</SheetTrigger>
        <SheetContent side={side} instant={instant} closeLabel={closeLabel}>
          <SheetHeader>
            <SheetTitle>Rename</SheetTitle>
            <SheetDescription>Give your workspace a name.</SheetDescription>
          </SheetHeader>
          <form
            className="flex flex-1 flex-col"
            onSubmit={(event) => {
              event.preventDefault();
              setName(draft);
              setOpen(false);
            }}
          >
            <div className="flex flex-col gap-2 px-4">
              <label htmlFor="sheet-name">Name</label>
              <Input
                id="sheet-name"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
            </div>
            <SheetFooter>
              <Button type="submit">Save</Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
    </div>
  );
}

const meta = {
  title: "Primitives/Sheet",
  component: SheetContent,
  args: { instant: false, closeLabel: "Close", side: "right" },
  argTypes: { side: { control: "select", options: ["top", "right", "bottom", "left"] } },
  render: ({ instant, closeLabel, side }) => (
    <Editor instant={instant} closeLabel={closeLabel} side={side} />
  ),
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof SheetContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editing: Story = {
  args: { instant: true },
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Rename" });
    await userEvent.click(trigger);
    const dialog = await page.findByRole("dialog", { name: "Rename" });
    const drawer = within(dialog);
    const input = drawer.getByLabelText("Name");
    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, "Draft");
    drawer.getByRole("button", { name: "Close" }).focus();
    await userEvent.tab();
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("status")).toHaveTextContent("Saved name: Workshop");
    await userEvent.keyboard("{Enter}");
    const reopened = within(await page.findByRole("dialog", { name: "Rename" }));
    await expect(reopened.getByLabelText("Name")).toHaveValue("Workshop");
    await userEvent.clear(reopened.getByLabelText("Name"));
    await userEvent.type(reopened.getByLabelText("Name"), "Lab");
    await userEvent.click(reopened.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("status")).toHaveTextContent("Saved name: Lab");
  },
};

export const Animated: Story = {
  args: { side: "left", closeLabel: "Close panel" },
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Rename" });
    await userEvent.click(trigger);
    const dialog = within(await page.findByRole("dialog", { name: "Rename" }));
    await userEvent.click(dialog.getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("status")).toHaveTextContent("Saved name: Workshop");
  },
};
