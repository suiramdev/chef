import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { MediaViewer } from "../../../../src/renderer/pages/mission/ui/MediaViewer";

const meta = {
  title: "Mission/Media viewer",
  component: MediaViewer,
  decorators: [
    (Story) => (
      <div className="flex h-80 w-2xl flex-col border">
        <Story />
      </div>
    ),
  ],
  args: {
    kind: "image",
    mediaType: "image/svg+xml",
    name: "square.svg",
    data: btoa(
      '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="teal"/></svg>',
    ),
    fallback: <p>No preview for this file</p>,
  },
} satisfies Meta<typeof MediaViewer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Image: Story = {
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("img", { name: "square.svg" })).toBeVisible();
    await expect(await canvas.findByText("160 × 90")).toBeVisible();
  },
};

export const Video: Story = {
  args: {
    kind: "video",
    mediaType: "video/webm",
    name: "demo.webm",
    data: "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIYEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggIC7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuMy4xMDBXQYxMYXZmNjIuMy4xMDBEiYhAWQAAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIf4ye02wgmC2cgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QF9eEA4JCwgaC6gVqagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYyLjMuMTAwc3PWY8CLY8WIf4ye02wgmC1nyKFFo4dFTkNPREVSRIeUTGF2YzYyLjExLjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjEwMDAwMDAwMAAfQ7Z12ueBAKPVgQAAgPAFAJ0BKqAAWgAARwiFhYiFhIgCAgJ1qgP4AgaaFqTnr0ZeI569GXiOevRl4jnr0ZeI569GXiOUAP77aJf/PTNeYP8nP/25H+3I/25H/7bCABxTu2uRu4+zgQC3iveBAfGCAaPwgQM=",
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByLabelText("demo.webm")).toBeVisible();
  },
};

export const Audio: Story = {
  args: {
    kind: "audio",
    mediaType: "audio/wav",
    name: "ready.wav",
    data: "UklGRkwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSgAAACAoICggKCAoICggKCAoICggKCAoICggKCAoICggKCAoICggKCAoICg",
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByLabelText("ready.wav")).toBeVisible();
  },
};

export const Damaged: Story = {
  args: { mediaType: "image/png", name: "photo.png", data: btoa("not a picture") },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("No preview for this file")).toBeVisible();
  },
};
