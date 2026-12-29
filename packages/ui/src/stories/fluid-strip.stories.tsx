import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

import { FluidHoverHighlight } from "../components/fluid/fluid-hover-highlight";
import { useShape } from "../components/fluid/lib/shape-context";
import { HeldBackgrounds, useFluidStrip } from "../components/ui/fluid-strip";

const views = ["List", "Board", "Timeline"];

const heldAttributes = ["aria-pressed"];

const isPressed = (element: HTMLElement) => element.getAttribute("aria-pressed") === "true";

function ViewStrip({ glide }: { glide: boolean }) {
  const shape = useShape();
  const [view, setView] = useState("List");
  const strip = useFluidStrip<HTMLDivElement>({
    itemSelector: "button",
    containerSelector: "[role=group]",
    heldAttributes,
    isHeld: isPressed,
  });

  return (
    <div
      ref={strip.setRef}
      role="group"
      aria-label="View"
      className="relative flex"
      {...strip.handlers}
    >
      <HeldBackgrounds
        items={strip.heldItems}
        glide={glide}
        slot="held-view"
        className={shape.bg}
      />
      <FluidHoverHighlight
        rect={strip.highlightRect}
        session={strip.session}
        className={shape.bg}
      />
      {views.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={name === view}
          onClick={() => setView(name)}
          className="relative h-9 px-3 text-body"
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const meta = {
  title: "Fluid/Strip",
  component: ViewStrip,
  args: { glide: true },
} satisfies Meta<typeof ViewStrip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const HeldItem: Story = {
  play: async ({ canvas, canvasElement }) => {
    const board = canvas.getByRole("button", { name: "Board" });
    await userEvent.click(board);
    await waitFor(() =>
      expect(
        canvasElement.querySelector("[data-slot=held-view]")!.getBoundingClientRect().left,
      ).toBeCloseTo(board.getBoundingClientRect().left, 0),
    );
  },
};

export const HoveredItem: Story = {
  play: async ({ canvas, canvasElement }) => {
    const timeline = canvas.getByRole("button", { name: "Timeline" });
    await userEvent.hover(timeline);
    await waitFor(() =>
      expect(
        canvasElement.querySelector("[data-slot=fluid-hover-highlight]")!.getBoundingClientRect()
          .left,
      ).toBeCloseTo(timeline.getBoundingClientRect().left, 0),
    );
  },
};
