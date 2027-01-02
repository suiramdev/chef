import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  MissionThreadView,
  RunningSubmitView,
  ThreadComposerView,
} from "../../../../src/renderer/pages/mission/ui/MissionThreadView";
import { PromptSubmitView } from "../../../../src/renderer/shared/ui/prompt-composer-view";

const stop = fn();

const meta = {
  title: "Mission/Thread",
  component: MissionThreadView,
  subcomponents: { RunningSubmitView, ThreadComposerView },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="flex h-96">
        <Story />
      </div>
    ),
  ],
  args: {
    transcript: <p className="py-4 text-body">The sidebar keeps its place now.</p>,
    following: true,
    children: (
      <ThreadComposerView>
        <PromptSubmitView label="Send message" busy={false} disabled={false} />
      </ThreadComposerView>
    ),
    onJump: fn(),
  },
} satisfies Meta<typeof MissionThreadView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Jump to latest" })).toBeNull();
  },
};

export const ScrolledUp: Story = {
  args: { following: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Jump to latest" }));
    await expect(args.onJump).toHaveBeenCalledOnce();
  },
};

export const Working: Story = {
  args: {
    children: (
      <ThreadComposerView>
        <RunningSubmitView
          send={<PromptSubmitView label="Send message" busy={false} disabled={false} />}
          stop={<PromptSubmitView mode="stop" label="Stop agent" busy={false} onStop={stop} />}
          stopReasonId="stop-reason"
        />
      </ThreadComposerView>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Stop agent" }));
    await expect(stop).toHaveBeenCalledOnce();
  },
};

export const Stopping: Story = {
  args: {
    children: (
      <ThreadComposerView>
        <RunningSubmitView
          stop={
            <PromptSubmitView
              mode="stop"
              label="Stop agent"
              busy
              disabled
              aria-describedby="stop-reason"
              onStop={fn()}
            />
          }
          stopReason="Waiting for the agent to stop."
          stopReasonId="stop-reason"
        />
      </ThreadComposerView>
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Stop agent" })).toHaveAccessibleDescription(
      "Waiting for the agent to stop.",
    );
  },
};

export const StopFailed: Story = {
  args: { stopError: "The local service didn't answer." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Unable to stop the agent");
  },
};
