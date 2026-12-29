import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AttachmentChipsView,
  EmbeddedFileView,
  FileChipView,
  ImageChipView,
  ImageViewer,
  PictureView,
  PlayerView,
  RecordingChipView,
  ResponseEmbedsView,
} from "../../src/ui/attachments-view";

const picture =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 8 8%22%3E%3Crect width=%228%22 height=%228%22 fill=%22teal%22/%3E%3C/svg%3E";

const silence =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const play = fn();

const meta = {
  title: "UI/Attachments",
  component: AttachmentChipsView,
  args: {
    children: (
      <>
        <ImageChipView name="screenshot.png" meta="120 KB" uri={picture} />
        <FileChipView name="notes.md" meta="2 KB" />
      </>
    ),
  },
} satisfies Meta<typeof AttachmentChipsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Sent: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByLabelText("Open image screenshot.png"));
    await expect(await screen.findByRole("button", { name: "Close" })).toBeInTheDocument();
  },
};

export const LoadingImage: Story = {
  args: { children: <ImageChipView name="screenshot.png" uri={null} /> },
};

export const MissingImage: Story = {
  args: { children: <ImageChipView name="screenshot.png" uri={null} failed /> },
};

export const InResponse: Story = {
  render: () => (
    <ResponseEmbedsView>
      <PictureView name="result.png" uri={picture} />
      <PictureView name="loading.png" uri={null} />
      <PictureView name="missing.png" uri={null} failed />
      <EmbeddedFileView>
        <FileChipView name="report.pdf" meta="80 KB" />
      </EmbeddedFileView>
    </ResponseEmbedsView>
  ),
};

export const Recording: Story = {
  render: () => (
    <ResponseEmbedsView>
      <RecordingChipView name="demo.mp4" meta="4 MB" onPlay={play} />
      <RecordingChipView name="walkthrough.mp4" meta="9 MB" loading onPlay={fn()} />
    </ResponseEmbedsView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Play demo.mp4" }));
    await expect(play).toHaveBeenCalled();
  },
};

export const Playing: Story = { render: () => <PlayerView uri={silence} title="demo.wav" /> };

export const Viewer: Story = {
  render: () => <ImageViewer uri={picture} title="screenshot.png" onClose={fn()} />,
};
