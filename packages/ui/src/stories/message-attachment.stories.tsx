import { IconFileBend } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileBend";
import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1";
import { MessageAttachment } from "@chef/ui/components/message-attachment";
import { TooltipProvider } from "@chef/ui/components/tooltip";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const photo = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="#c7d2fe"/><circle cx="118" cy="28" r="12" fill="#fde68a"/><path d="M0 100 50 45l28 32 18-16 64 39z" fill="#6366f1"/></svg>',
)}`;

function Image({ onOpen }: { onOpen(): void }) {
  return (
    <MessageAttachment
      name="plating.png"
      meta="84 KB"
      media={<img src={photo} alt="" />}
      preview={<img src={photo} alt="" />}
      render={<button type="button" aria-label="Open image plating.png" onClick={onOpen} />}
    />
  );
}

function Tray() {
  const [opened, setOpened] = useState(0);

  return (
    <TooltipProvider>
      <div className="flex w-full max-w-md flex-col items-end gap-2">
        <ul aria-label="Attachments" className="flex max-w-full flex-wrap justify-end gap-1.5">
          <li className="flex max-w-full">
            <Image onOpen={() => setOpened((count) => count + 1)} />
          </li>
          <li className="flex max-w-full">
            <MessageAttachment name="notes.txt" meta="10 B" media={<IconFileBend />} />
          </li>
          <li className="flex max-w-full">
            <MessageAttachment name="shelf.png" meta="1.2 MB" pending media={<IconImages1 />} />
          </li>
        </ul>
        <p className="rounded-2xl bg-muted px-3.5 py-2 text-sm leading-6">
          Compare <Image onOpen={() => setOpened((count) => count + 1)} /> with{" "}
          <MessageAttachment name="notes.txt" media={<IconFileBend />} /> before plating.
        </p>
        <output className="text-xs text-muted-foreground">Opened {opened}</output>
      </div>
    </TooltipProvider>
  );
}

const meta = {
  title: "Primitives/Message Attachment",
  component: MessageAttachment,
  args: { name: "notes.txt" },
  render: () => <Tray />,
} satisfies Meta<typeof MessageAttachment>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TrayAndInline: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const [image] = canvas.getAllByRole("button", { name: "Open image plating.png" });
    const notes = canvas.getAllByText("notes.txt")[0]!.closest('[data-slot="message-attachment"]')!;
    const pending = canvas.getByText("shelf.png").closest('[data-slot="message-attachment"]')!;

    await expect(notes).not.toHaveAttribute("tabindex");
    await expect(pending).toHaveAttribute("aria-busy", "true");

    await userEvent.hover(notes);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect(page.queryByText("plating.png · 84 KB")).not.toBeInTheDocument();
    await userEvent.unhover(notes);

    await userEvent.tab();
    await expect(image).toHaveFocus();
    await waitFor(() => expect(page.getByText("· 84 KB")).toBeVisible());

    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByText("Opened 1")).toBeInTheDocument();

    await userEvent.tab();
    await expect(
      canvas.getAllByRole("button", { name: "Open image plating.png" })[1],
    ).toHaveFocus();
  },
};

export const LongName: Story = {
  render: () => (
    <div className="w-60">
      <MessageAttachment
        name="quarterly-kitchen-inventory-export-final-final-v3-reviewed.csv"
        meta="2.4 MB"
        media={<IconFileBend />}
      />
    </div>
  ),
};
