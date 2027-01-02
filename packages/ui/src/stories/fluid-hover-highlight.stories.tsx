import {
  FluidHoverHighlight,
  type FluidHoverHighlightProps,
} from "@chef/ui/fluid/fluid-hover-highlight";
import { useFluidHover, type UseFluidHoverReturn } from "@chef/ui/fluid/use-fluid-hover";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useRef } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

const pages = ["General", "Appearance", "Shortcuts"];

const highlight = (element: HTMLElement) =>
  element.querySelector<HTMLElement>("[data-slot=fluid-hover-highlight]");

function PageRow({
  index,
  registerItem,
  children,
}: {
  index: number;
  registerItem: UseFluidHoverReturn["registerItem"];
  children: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    registerItem(index, ref.current);

    return () => registerItem(index, null);
  }, [index, registerItem]);

  return (
    <button ref={ref} type="button" className="relative h-9 px-3 text-left text-body">
      {children}
    </button>
  );
}

function PageList({
  hidden,
  className,
}: Pick<FluidHoverHighlightProps, "className"> & { hidden: boolean }) {
  const listRef = useRef<HTMLDivElement>(null);
  const hover = useFluidHover(listRef);

  return (
    <div ref={listRef} className="relative flex w-56 flex-col" {...hover.handlers}>
      <FluidHoverHighlight hover={hover} hidden={hidden} className={className} />
      {pages.map((page, index) => (
        <PageRow key={page} index={index} registerItem={hover.registerItem}>
          {page}
        </PageRow>
      ))}
    </div>
  );
}

const meta = {
  title: "Fluid/Hover Highlight",
  component: PageList,
  args: { hidden: false, className: "rounded-control" },
} satisfies Meta<typeof PageList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const FollowsPointer: Story = {
  play: async ({ canvas, canvasElement }) => {
    const appearance = canvas.getByRole("button", { name: "Appearance" });
    await expect(highlight(canvasElement)).toBeNull();

    await userEvent.hover(canvas.getByRole("button", { name: "General" }));
    await waitFor(() => expect(highlight(canvasElement)).toBeVisible());

    await userEvent.hover(appearance);
    await waitFor(() =>
      expect(highlight(canvasElement)!.getBoundingClientRect().top).toBeCloseTo(
        appearance.getBoundingClientRect().top,
        0,
      ),
    );
  },
};

export const Hidden: Story = {
  args: { hidden: true },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.hover(canvas.getByRole("button", { name: "General" }));
    await expect(highlight(canvasElement)).toBeNull();
  },
};
