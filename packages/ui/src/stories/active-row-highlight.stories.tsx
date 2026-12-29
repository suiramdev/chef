import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

import { useShape } from "../components/fluid/lib/shape-context";
import { ActiveRowHighlight } from "../components/ui/active-row-highlight";

const commands = ["Open file", "Go to line", "Run tests"];

const highlight = (element: HTMLElement) =>
  element.querySelector<HTMLElement>("[data-slot=fluid-hover-highlight]")!;

function CommandList({
  followPointer,
}: Pick<ComponentProps<typeof ActiveRowHighlight>, "followPointer">) {
  const shape = useShape();
  const listRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState("Open file");

  return (
    <div ref={listRef} className="relative flex w-56 flex-col">
      <ActiveRowHighlight
        containerRef={listRef}
        rowSelector="button"
        activeSelector="button[data-active]"
        followPointer={followPointer}
        className={shape.bg}
      />
      {commands.map((command) => (
        <button
          key={command}
          type="button"
          data-active={command === active || undefined}
          onFocus={() => setActive(command)}
          className="relative h-9 px-3 text-left text-body"
        >
          {command}
        </button>
      ))}
    </div>
  );
}

const meta = {
  title: "Fluid/Active Row Highlight",
  component: CommandList,
  args: { followPointer: true },
} satisfies Meta<typeof CommandList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FollowsActiveRow: Story = {
  play: async ({ canvas, canvasElement }) => {
    const second = canvas.getByRole("button", { name: "Go to line" });
    await waitFor(() => expect(highlight(canvasElement)).toBeVisible());

    await userEvent.tab();
    await userEvent.tab();
    await expect(second).toHaveFocus();
    await waitFor(() =>
      expect(highlight(canvasElement).getBoundingClientRect().top).toBeCloseTo(
        second.getBoundingClientRect().top,
        0,
      ),
    );
  },
};

export const FollowsPointer: Story = {
  play: async ({ canvas, canvasElement }) => {
    const last = canvas.getByRole("button", { name: "Run tests" });
    await userEvent.hover(last);
    await waitFor(() =>
      expect(highlight(canvasElement).getBoundingClientRect().top).toBeCloseTo(
        last.getBoundingClientRect().top,
        0,
      ),
    );
  },
};

export const IgnoresPointer: Story = {
  args: { followPointer: false },
  play: async ({ canvas, canvasElement }) => {
    const first = canvas.getByRole("button", { name: "Open file" });
    await userEvent.hover(canvas.getByRole("button", { name: "Run tests" }));
    await waitFor(() =>
      expect(highlight(canvasElement).getBoundingClientRect().top).toBeCloseTo(
        first.getBoundingClientRect().top,
        0,
      ),
    );
  },
};
