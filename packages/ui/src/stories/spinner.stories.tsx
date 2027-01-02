import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { LoadingText, Spinner } from "@chef/ui/components/spinner";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent } from "storybook/test";

const meta = {
  title: "Primitives/Spinner",
  component: Spinner,
} satisfies Meta<typeof Spinner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const InButton: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Button loading>Save</Button>
      <Button variant="outline" loading>
        Upload
      </Button>
      <Badge variant="secondary">
        <Spinner data-icon="inline-start" aria-label="Syncing" />
        Syncing
      </Badge>
    </div>
  ),
  play: async ({ canvas }) => {
    for (const name of ["Save", "Upload"]) {
      const button = canvas.getByRole("button", { name });
      const spinner = button.querySelector("[data-slot=spinner]");

      await expect(button).toHaveAttribute("aria-busy", "true");
      await expect(spinner && getComputedStyle(spinner).color).toBe(getComputedStyle(button).color);
    }
  },
};

export const WithText: Story = {
  render: () => (
    <div role="status" className="text-body">
      <LoadingText>Loading messages…</LoadingText>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Loading messages…");
    await expect(canvas.getAllByRole("status")).toHaveLength(1);
  },
};

function Rerendering() {
  const [renders, setRenders] = useState(0);

  return (
    <div className="flex items-center gap-3">
      <Spinner aria-label="First spinner" />
      <Spinner aria-hidden="true" role={undefined} />
      {renders > 0 && <Spinner aria-label="Second spinner" />}
      <Button variant="outline" onClick={() => setRenders((count) => count + 1)}>
        Re-render ({renders})
      </Button>
    </div>
  );
}

const timing = (element: Element) =>
  element.getAnimations({ subtree: true }).map((animation) => {
    const { localTime, delay = 0 } = animation.effect?.getComputedTiming() ?? {};

    return {
      name: animation instanceof CSSAnimation ? animation.animationName : "",
      startTime: animation.startTime,
      delay,
      active: Number(localTime) - delay,
    };
  });

const schedule = (element: Element) =>
  timing(element).map(({ name, startTime, delay }) => ({ name, startTime, delay }));

export const SteadyAcrossRenders: Story = {
  render: () => <Rerendering />,
  play: async ({ canvas, canvasElement }) => {
    const spinner = canvas.getByLabelText("First spinner");
    const hidden = canvasElement.querySelector('[data-slot="spinner"][aria-hidden="true"]');
    const before = schedule(spinner);

    await expect(before.length).toBeGreaterThan(0);
    await expect(hidden && schedule(hidden)).toEqual(before);
    await userEvent.click(canvas.getByRole("button", { name: /Re-render/ }));
    await expect(canvas.getByRole("button", { name: "Re-render (1)" })).toBeInTheDocument();

    await expect(schedule(spinner)).toEqual(before);

    const [first] = timing(spinner);
    const [second] = timing(canvas.getByLabelText("Second spinner"));

    await expect(Math.abs(Number(second?.active) - Number(first?.active))).toBeLessThan(1);
  },
};
