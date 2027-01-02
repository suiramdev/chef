import { Button } from "@chef/ui/components/button";
import { Toaster, createToastManager, useToastManager } from "@chef/ui/components/toast";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function SaveActions() {
  const toastManager = useToastManager();

  return (
    <div className="flex gap-3">
      <Button
        type="button"
        onClick={() =>
          toastManager.add({
            title: "Changes saved",
            description: "Your document is up to date.",
            type: "success",
          })
        }
      >
        Save
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          toastManager.add({
            title: "Upload failed",
            description: "The file is larger than 10 MB.",
            type: "error",
          })
        }
      >
        Upload
      </Button>
    </div>
  );
}

function ArchiveActions() {
  const toastManager = useToastManager();
  const [archived, setArchived] = useState(0);

  return (
    <div className="flex flex-col items-start gap-3">
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          setArchived((count) => count + 1);
          const id = toastManager.add({
            title: "Message archived",
            actionProps: {
              children: "Undo",
              onClick: () => {
                setArchived((count) => count - 1);
                toastManager.close(id);
              },
            },
          });
        }}
      >
        Archive message
      </Button>
      <p role="status" className="text-body text-muted-foreground">
        Archived messages: {archived}
      </p>
    </div>
  );
}

type ToasterProps = ComponentProps<typeof Toaster>;

function Notifications({ children, ...args }: ToasterProps) {
  const [toastManager] = useState(createToastManager);

  return (
    <Toaster {...args} toastManager={toastManager}>
      {children}
    </Toaster>
  );
}

const meta = {
  title: "Primitives/Toast",
  component: Toaster,
  args: { timeout: 5000, limit: 3 },
  argTypes: {
    timeout: { control: { type: "number", min: 0, step: 1000 } },
    limit: { control: { type: "number", min: 1, max: 5 } },
    toastManager: { control: false },
  },
  render: (args) => (
    <Notifications {...args}>
      <SaveActions />
    </Notifications>
  ),
} satisfies Meta<typeof Toaster>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Feedback: Story = {
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    const toast = await body.findByRole("dialog", { name: "Changes saved" });
    await expect(toast).toHaveAccessibleDescription("Your document is up to date.");

    await userEvent.hover(toast);
    await userEvent.click(await within(toast).findByRole("button", { name: "Close toast" }));
    await waitFor(
      () => expect(body.queryByRole("dialog", { name: "Changes saved" })).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
  },
};

export const UndoAction: Story = {
  render: (args) => (
    <Notifications {...args}>
      <ArchiveActions />
    </Notifications>
  ),
  play: async ({ canvas, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: "Archive message" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Archived messages: 1");

    const toast = await body.findByRole("dialog", { name: "Message archived" });
    await userEvent.click(within(toast).getByRole("button", { name: "Undo" }));
    await expect(canvas.getByRole("status")).toHaveTextContent("Archived messages: 0");
    await waitFor(
      () =>
        expect(body.queryByRole("dialog", { name: "Message archived" })).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
  },
};
