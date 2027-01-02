import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@chef/ui/components/attachment";
import { Speck } from "@chef/ui/components/speck";
import { IconAttach } from "@pixilui/icons/react/attach";
import { IconClose } from "@pixilui/icons/react/close";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFileZip } from "@pixilui/icons/react/file-zip";
import { IconPdf } from "@pixilui/icons/react/pdf";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps, type ReactNode } from "react";
import { expect, userEvent, within } from "storybook/test";

const photo = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#c7d2fe"/><circle cx="28" cy="12" r="5" fill="#fde68a"/><path d="M0 40 14 20l10 12 6-6 10 14z" fill="#6366f1"/></svg>',
)}`;

type LayoutProps = Pick<ComponentProps<typeof Attachment>, "size" | "orientation">;

function AttachedFile({
  name,
  description,
  image = false,
  onOpen,
  onRemove,
  children,
  ...layout
}: LayoutProps & {
  name: string;
  description: string;
  image?: boolean;
  onOpen: () => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <Attachment role="listitem" aria-label={name} {...layout}>
      <AttachmentMedia variant={image ? "image" : "icon"}>{children}</AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{name}</AttachmentTitle>
        <AttachmentDescription>{description}</AttachmentDescription>
      </AttachmentContent>
      <AttachmentTrigger aria-label={`Open ${name}`} onClick={onOpen} />
      <AttachmentActions>
        <AttachmentAction aria-label={`Remove ${name}`} onClick={onRemove}>
          <IconClose />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  );
}

function Composer({ size, orientation }: LayoutProps) {
  const [report, setReport] = useState(true);
  const [picture, setPicture] = useState(true);
  const [archive, setArchive] = useState(true);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const count = [report, picture, archive].filter(Boolean).length;

  function closePreview(name: string) {
    setPreviewing((current) => (current === name ? null : current));
  }

  return (
    <div className="flex w-md flex-col gap-3">
      <AttachmentGroup role="list" aria-label="Attached files">
        {report ? (
          <AttachedFile
            size={size}
            orientation={orientation}
            name="quarterly-report.pdf"
            description="PDF · 2.4 MB"
            onOpen={() => setPreviewing("quarterly-report.pdf")}
            onRemove={() => {
              setReport(false);
              closePreview("quarterly-report.pdf");
            }}
          >
            <IconPdf />
          </AttachedFile>
        ) : null}
        {picture ? (
          <AttachedFile
            size={size}
            orientation={orientation}
            name="team-photo.png"
            description="PNG · 840 KB"
            image
            onOpen={() => setPreviewing("team-photo.png")}
            onRemove={() => {
              setPicture(false);
              closePreview("team-photo.png");
            }}
          >
            <img src={photo} alt="" className="size-full object-cover" />
          </AttachedFile>
        ) : null}
        {archive ? (
          <AttachedFile
            size={size}
            orientation={orientation}
            name="assets.zip"
            description="ZIP · 12.1 MB"
            onOpen={() => setPreviewing("assets.zip")}
            onRemove={() => {
              setArchive(false);
              closePreview("assets.zip");
            }}
          >
            <IconFileZip />
          </AttachedFile>
        ) : null}
      </AttachmentGroup>
      <p role="status" className="text-body text-muted-foreground">
        {count === 0 ? "No files attached" : `${count} ${count === 1 ? "file" : "files"} attached`}
      </p>
      <p className="text-body">{previewing ? `Previewing ${previewing}` : "Nothing open"}</p>
    </div>
  );
}

const meta = {
  title: "Primitives/Attachment",
  component: Attachment,
  args: { size: "default", orientation: "horizontal" },
  argTypes: {
    size: { control: "select", options: ["default", "sm", "xs"] },
    orientation: { control: "select", options: ["horizontal", "vertical"] },
    state: { control: false },
  },
  render: ({ size, orientation }) => <Composer size={size} orientation={orientation} />,
} satisfies Meta<typeof Attachment>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Composing: Story = {
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Attached files" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    await expect(canvas.getByRole("status")).toHaveTextContent("3 files attached");

    await userEvent.click(canvas.getByRole("button", { name: "Open quarterly-report.pdf" }));
    await expect(canvas.getByText("Previewing quarterly-report.pdf")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "Remove quarterly-report.pdf" }));
    await expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    await expect(within(list).queryByRole("listitem", { name: "quarterly-report.pdf" })).toBeNull();
    await expect(canvas.getByRole("status")).toHaveTextContent("2 files attached");
    await expect(canvas.getByText("Nothing open")).toBeVisible();

    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "Open team-photo.png" })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "Remove team-photo.png" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    await expect(within(list).getByRole("listitem", { name: "assets.zip" })).toBeVisible();
    await expect(canvas.getByRole("status")).toHaveTextContent("1 file attached");

    await userEvent.click(canvas.getByRole("button", { name: "Remove assets.zip" }));
    await expect(within(list).queryAllByRole("listitem")).toHaveLength(0);
    await expect(canvas.getByRole("status")).toHaveTextContent("No files attached");
  },
};

export const Vertical: Story = { args: { orientation: "vertical" } };

export const Small: Story = { args: { size: "sm" } };

export const States: Story = {
  render: ({ size, orientation }) => (
    <div className="flex w-80 flex-col gap-3">
      <Attachment state="idle" size={size} orientation={orientation}>
        <AttachmentMedia>
          <IconAttach />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>Add a file</AttachmentTitle>
          <AttachmentDescription>PDF, PNG or ZIP up to 20 MB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment state="uploading" size={size} orientation={orientation}>
        <AttachmentMedia>
          <Speck state="busy" label="Uploading" />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>meeting-notes.txt</AttachmentTitle>
          <AttachmentDescription>Uploading · 45%</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment state="processing" size={size} orientation={orientation}>
        <AttachmentMedia variant="image">
          <img src={photo} alt="" className="size-full object-cover" />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>team-photo.png</AttachmentTitle>
          <AttachmentDescription>Processing</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
      <Attachment state="error" size={size} orientation={orientation}>
        <AttachmentMedia>
          <IconWarning />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>archive.zip</AttachmentTitle>
          <AttachmentDescription>Upload failed. File is too large.</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label="Retry archive.zip">
            <IconRegenerate />
          </AttachmentAction>
        </AttachmentActions>
      </Attachment>
      <Attachment state="done" size={size} orientation={orientation}>
        <AttachmentMedia>
          <IconFile />
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>meeting-notes.txt</AttachmentTitle>
          <AttachmentDescription>TXT · 4 KB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
    </div>
  ),
};
