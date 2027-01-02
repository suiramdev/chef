import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { LayoutView } from "../../src/renderer/app/LayoutView";

const meta = {
  title: "App/Layout",
  component: LayoutView,
  parameters: { layout: "fullscreen" },
  args: {
    status: "ready",
    connectionLost: false,
    navigation: (
      <nav aria-label="Main" className="hidden w-64 bg-sidebar p-4 text-body md:block">
        New mission
      </nav>
    ),
    tabs: <span className="text-caption weight-semibold">Fix the sidebar scroll</span>,
    children: <p className="p-4 text-body">The sidebar keeps its place now.</p>,
    onReconnect: fn(),
  },
} satisfies Meta<typeof LayoutView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Skip to content" }));
    await expect(canvasElement.querySelector("#main-content")).toHaveFocus();
  },
};

export const Connecting: Story = {
  args: { status: "loading" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Connecting to your local workspace…",
    );
  },
};

export const ConnectionLost: Story = {
  args: { connectionLost: true },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Reconnect" }));
    await expect(args.onReconnect).toHaveBeenCalledOnce();
    await expect(canvas.getByText("The sidebar keeps its place now.")).toBeVisible();
  },
};

export const Unavailable: Story = {
  args: { status: "error", connectionLost: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Connection lost" })).toBeVisible();
  },
};
