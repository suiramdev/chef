import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { PageConnectingView, PageUnavailableView } from "../../src/renderer/app/RemotePageView";

const meta = {
  title: "App/Remote page",
  component: PageUnavailableView,
  subcomponents: { PageConnectingView },
  args: { title: "Studio is offline", description: "Chef can't reach this server." },
} satisfies Meta<typeof PageUnavailableView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  args: { onRetry: fn() },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Off: Story = {
  args: {
    title: "Studio is off",
    description: "Turn the server on in Settings to open its Missions.",
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Try again" })).toBeNull();
  },
};

export const Connecting: Story = { render: () => <PageConnectingView server="Studio" /> };
