import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AgentChatView,
  AgentIntroView,
  ChatUnavailable,
  EarlierMessagesView,
  StopFailed,
} from "../../../../src/renderer/pages/agent/ui/AgentChatView";

const load = fn();
const retry = fn();

const meta = {
  title: "Agent/Chat",
  component: AgentChatView,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="flex h-120 flex-col">
        <Story />
      </div>
    ),
  ],
  args: {
    name: "Reviewer",
    status: "",
    scrolledUp: false,
    onJump: fn(),
    transcript: (
      <AgentIntroView
        name="Reviewer"
        title="Code reviewer"
        description="Reviews every change before it merges."
      />
    ),
    children: null,
  },
} satisfies Meta<typeof AgentChatView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NewChat: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Chat with Reviewer" })).toBeInTheDocument();

    await expect(
      canvas.getByRole("heading", { name: "Start a chat with Reviewer" }),
    ).toBeInTheDocument();
  },
};

export const WithoutDescription: Story = {
  args: {
    transcript: <AgentIntroView name="Reviewer" title="Code reviewer" description="" />,
  },
};

export const ScrolledUp: Story = {
  args: {
    status: "Response complete",
    scrolledUp: true,
    transcript: <EarlierMessagesView loading={false} onLoad={load} />,
  },
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Load earlier messages" }));
    await expect(load).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Jump to latest" }));
    await expect(args.onJump).toHaveBeenCalledOnce();
  },
};

export const LoadingEarlier: Story = {
  args: { scrolledUp: true, transcript: <EarlierMessagesView loading onLoad={load} /> },
  play: async ({ canvas }) => {
    const load = canvas.getByRole("button", { name: "Load earlier messages" });

    await expect(load).toBeDisabled();
    await expect(load).toHaveAttribute("aria-busy", "true");
  },
};

export const Unavailable: Story = {
  args: {
    transcript: (
      <ChatUnavailable message="Chef couldn’t read this chat. Try again." onRetry={retry} />
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const CouldNotStop: Story = {
  args: {
    status: "Agent responding…",
    children: <StopFailed name="Reviewer" message="Chef lost its connection." />,
  },
};
