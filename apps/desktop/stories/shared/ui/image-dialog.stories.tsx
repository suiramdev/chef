import { Button } from "@chef/ui/components/button";
import { Dialog, DialogTrigger } from "@chef/ui/components/dialog";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { ImageDialogContent } from "../../../src/renderer/shared/ui/image-dialog";

const picture = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect width="960" height="540" fill="#6366f1"/><circle cx="700" cy="160" r="70" fill="#fff"/><path d="M0 540 300 240l220 200 140-120 300 220z" fill="#1e1b4b"/></svg>',
)}`;

const meta = {
  title: "Shared/Image dialog",
  component: ImageDialogContent,
  args: { title: "dashboard-mockup.png", description: "248 KB", src: picture },
  render: (args) => (
    <Dialog defaultOpen>
      <DialogTrigger render={<Button variant="outline">View image</Button>} />
      <ImageDialogContent {...args} />
    </Dialog>
  ),
} satisfies Meta<typeof ImageDialogContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole("dialog", { name: "dashboard-mockup.png" });

    await expect(dialog).toHaveAccessibleDescription("248 KB");
    await waitFor(() =>
      expect(within(dialog).getByRole("img", { name: "dashboard-mockup.png" })).toBeVisible(),
    );

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};

export const Loading: Story = { args: { src: undefined } };
