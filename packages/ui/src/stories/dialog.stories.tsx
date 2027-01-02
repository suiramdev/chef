import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

type Profile = { name: string; email: string };

function ProfileEditor({
  showCloseButton = true,
  size = "sm",
}: {
  showCloseButton?: boolean;
  size?: "sm" | "lg" | "xl";
}) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile>({
    name: "Alex Martin",
    email: "alex@example.com",
  });

  const [draft, setDraft] = useState(profile);

  return (
    <div className="flex flex-col items-start gap-4">
      <p role="status" className="text-body text-muted-foreground">
        Profile: {profile.name} ({profile.email})
      </p>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);

          if (next) setDraft(profile);
        }}
      >
        <DialogTrigger render={<Button variant="outline" />}>Edit profile</DialogTrigger>
        <DialogContent showCloseButton={showCloseButton} size={size}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              setProfile(draft);
              setOpen(false);
            }}
          >
            <DialogHeader>
              <DialogTitle>Edit profile</DialogTitle>
              <DialogDescription>Changes apply once you save them.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              <div className="grid gap-2">
                <Label htmlFor="dialog-name">Name</Label>
                <Input
                  id="dialog-name"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="dialog-email">Email</Label>
                <Input
                  id="dialog-email"
                  type="email"
                  value={draft.email}
                  onChange={(event) => setDraft({ ...draft, email: event.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const meta = {
  title: "Primitives/Dialog",
  component: DialogContent,
  args: { showCloseButton: true, size: "sm" },
  argTypes: {
    showCloseButton: { control: "boolean" },
    size: { control: "select", options: ["sm", "lg", "xl"] },
  },
  render: ({ showCloseButton, size }) => (
    <ProfileEditor showCloseButton={showCloseButton} size={size} />
  ),
} satisfies Meta<typeof DialogContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const EditProfile: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Edit profile" });
    const status = canvas.getByRole("status");

    await userEvent.click(trigger);
    const dialog = await page.findByRole("dialog", { name: "Edit profile" });
    await expect(dialog).toHaveAccessibleDescription("Changes apply once you save them.");
    await waitFor(() => expect(dialog.contains(dialog.ownerDocument.activeElement)).toBe(true));

    const content = within(dialog);
    const name = content.getByLabelText("Name");
    const close = content.getByRole("button", { name: "Close" });
    close.focus();
    await userEvent.tab();
    await waitFor(() => expect(name).toHaveFocus());
    await userEvent.tab({ shift: true });
    await waitFor(() => expect(close).toHaveFocus());

    await userEvent.clear(name);
    await userEvent.type(name, "Sam Lee");
    await userEvent.click(content.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(status).toHaveTextContent("Profile: Sam Lee (alex@example.com)");

    await userEvent.keyboard("{Enter}");
    const reopened = within(await page.findByRole("dialog", { name: "Edit profile" }));
    await expect(reopened.getByLabelText("Name")).toHaveValue("Sam Lee");
    await userEvent.clear(reopened.getByLabelText("Email"));
    await userEvent.type(reopened.getByLabelText("Email"), "discarded@example.com");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(status).toHaveTextContent("Profile: Sam Lee (alex@example.com)");
  },
};

export const WithoutCloseButton: Story = {
  args: { showCloseButton: false },
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Edit profile" });

    await userEvent.click(trigger);
    const dialog = within(await page.findByRole("dialog", { name: "Edit profile" }));
    await expect(dialog.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
