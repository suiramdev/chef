import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  TerminalRegionView,
  TerminalScreenView,
} from "../../../../src/renderer/pages/mission/ui/MissionTerminalView";

const meta = {
  title: "Mission/Terminal",
  component: TerminalRegionView,
  subcomponents: { TerminalScreenView },
  decorators: [
    (Story) => (
      <div className="flex h-64 w-lg">
        <Story />
      </div>
    ),
  ],
  args: { waiting: true, opening: false, onRetry: fn() },
} satisfies Meta<typeof TerminalRegionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Opening: Story = {
  args: { opening: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Opening terminal…");
  },
};

export const Failed: Story = {
  args: { error: "The shell couldn't start." },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("The shell couldn't start.");
    await userEvent.click(canvas.getByRole("button", { name: "Press Enter to try again" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Restoring: Story = {
  args: {
    waiting: false,
    children: (
      <TerminalScreenView
        sessionId="shell"
        executionId="first"
        restored={false}
        status=""
        keyboardHintId="terminal-hint"
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Restoring terminal history…");
  },
};

export const Exited: Story = {
  args: {
    waiting: false,
    children: (
      <TerminalScreenView
        sessionId="shell"
        executionId="first"
        restored
        status="Exited (exit code 1)"
        keyboardHintId="terminal-hint"
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Exited (exit code 1)");
  },
};
