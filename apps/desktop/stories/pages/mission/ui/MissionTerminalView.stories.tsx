import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";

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

const onAdd = fn();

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
        selected={false}
        onAdd={fn()}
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
        selected={false}
        onAdd={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Exited (exit code 1)");
  },
};

export const Selected: Story = {
  args: {
    waiting: false,
    children: (
      <TerminalScreenView
        sessionId="shell"
        executionId="first"
        restored
        status=""
        keyboardHintId="terminal-hint"
        selected
        onAdd={onAdd}
      />
    ),
  },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add to message" }));

    await expect(onAdd).toHaveBeenCalledOnce();

    const screen = canvasElement.querySelector('[data-slot="context-menu-trigger"]')!;

    await userEvent.pointer({ keys: "[MouseRight]", target: screen });
    await userEvent.click(
      await within(document.body).findByRole("menuitem", { name: "Add to message" }),
    );

    await expect(onAdd).toHaveBeenCalledTimes(2);
  },
};

export const SelectedInArchivedMission: Story = {
  args: {
    waiting: false,
    children: (
      <TerminalScreenView
        sessionId="shell"
        executionId="first"
        restored
        status=""
        keyboardHintId="terminal-hint"
        selected
        addUnavailable="This mission is archived. Unarchive it to write a message."
        onAdd={onAdd}
      />
    ),
  },
  play: async ({ canvas, canvasElement }) => {
    const add = canvas.getByRole("button", { name: "Add to message" });

    await expect(add).toBeDisabled();
    await expect(add).toHaveAccessibleDescription(
      "This mission is archived. Unarchive it to write a message.",
    );

    await expect(canvasElement).toHaveTextContent("Unarchive it to write a message.");
  },
};
