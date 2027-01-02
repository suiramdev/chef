import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  MessageAttachmentItemView,
  MessageAttachmentsView,
  ResponseFileView,
  ResponseImageView,
  ResponsePlayerView,
  SentFileView,
  SentImageView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/MessageAttachmentsView";

const picture = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#ff8a00"/></svg>',
)}`;

const silence =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const meta = {
  title: "Chat transcript/Message attachments",
  component: MessageAttachmentsView,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    children: (
      <>
        <MessageAttachmentItemView>
          <SentImageView
            name="sidebar.svg"
            size="12 KB"
            src={picture}
            pending={false}
            inline={false}
            onError={fn()}
          />
        </MessageAttachmentItemView>
        <MessageAttachmentItemView>
          <SentFileView name="notes.md" size="2 KB" />
        </MessageAttachmentItemView>
      </>
    ),
  },
} satisfies Meta<typeof MessageAttachmentsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sent: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open image sidebar.svg" }));
    await waitFor(async () =>
      expect(await screen.findByRole("dialog", { name: "sidebar.svg" })).toBeVisible(),
    );
  },
};

export const LoadingImage: Story = {
  render: () => (
    <SentImageView name="sidebar.svg" size="12 KB" pending inline={false} onError={fn()} />
  ),
};

export const MissingImage: Story = {
  render: () => (
    <SentImageView name="sidebar.svg" size="12 KB" pending={false} inline={false} onError={fn()} />
  ),
};

export const InText: Story = {
  render: () => (
    <p className="text-body">
      Compare{" "}
      <SentImageView
        name="sidebar.svg"
        size="12 KB"
        src={picture}
        pending={false}
        inline
        onError={fn()}
      />{" "}
      with <SentFileView name="old-sidebar.svg" image />
    </p>
  ),
};

export const ResponseImage: Story = {
  render: () => (
    <ResponseImageView
      state="ready"
      label="The new sidebar"
      name="sidebar.svg"
      size="12 KB"
      src={picture}
      onError={fn()}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Open image The new sidebar" }));
    await expect(
      await screen.findByRole("dialog", { name: "The new sidebar" }),
    ).toHaveAccessibleDescription("sidebar.svg · 12 KB");
  },
};

export const LoadingResponseImage: Story = {
  render: () => (
    <ResponseImageView
      state="loading"
      label="The new sidebar"
      name="sidebar.svg"
      size="12 KB"
      onError={fn()}
    />
  ),
};

export const MissingResponseImage: Story = {
  render: () => (
    <ResponseImageView
      state="error"
      label="The new sidebar"
      name="sidebar.svg"
      size="12 KB"
      onError={fn()}
    />
  ),
};

export const Players: Story = {
  render: () => (
    <>
      <ResponsePlayerView kind="video" label="Screen recording" onError={fn()} />
      <ResponsePlayerView kind="audio" label="Voice note" url={silence} onError={fn()} />
    </>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Screen recording (loading)" })).toBeVisible();
    await expect(canvas.getByLabelText("Voice note")).toBeVisible();
  },
};

export const ResponseFiles: Story = {
  render: () => (
    <>
      <ResponseFileView name="report.pdf" size="1 MB" status="idle" onSave={fn()} />
      <ResponseFileView name="logs.zip" size="4 MB" status="loading" onSave={fn()} />
      <ResponseFileView name="trace.json" size="9 KB" status="error" onSave={fn()} />
    </>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save report.pdf" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Save logs.zip" })).toBeDisabled();
    await expect(canvas.getByText("Couldn't load, try again")).toBeVisible();
  },
};
