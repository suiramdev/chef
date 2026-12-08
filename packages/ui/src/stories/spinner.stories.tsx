import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { loaders } from "@chef/ui/components/dot-matrix-loader";
import { Spinner, SpinningLoader } from "@chef/ui/components/spinner";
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

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Spinner className="size-3" />
      <Spinner />
      <Spinner className="size-6" />
      <Spinner className="size-8" />
    </div>
  ),
};

export const InButton: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Button disabled>
        <Spinner data-icon="inline-start" aria-label="Saving" />
        Saving…
      </Button>
      <Button variant="outline" disabled>
        <Spinner data-icon="inline-start" aria-label="Uploading" />
        Uploading
      </Button>
      <Badge variant="secondary">
        <Spinner data-icon="inline-start" aria-label="Syncing" />
        Syncing
      </Badge>
    </div>
  ),
  play: async ({ canvas }) => {
    for (const name of ["Saving", "Uploading"]) {
      const spinner = canvas.getByLabelText(name);
      const button = spinner.closest("button");

      await expect(button).not.toBeNull();
      await expect(getComputedStyle(spinner).color).toBe(button && getComputedStyle(button).color);
    }
  },
};

export const LoadingRow: Story = {
  render: () => (
    <div className="flex w-80 items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
      <Spinner aria-label="Loading messages" />
      <span className="text-muted-foreground">Loading messages…</span>
    </div>
  ),
  play: async ({ canvas }) => {
    const label = canvas.getByText("Loading messages…");

    await expect(getComputedStyle(canvas.getByLabelText("Loading messages")).color).toBe(
      getComputedStyle(label).color,
    );

    await expect(getComputedStyle(label).color).not.toBe(getComputedStyle(document.body).color);
  },
};

export const AllLoaders: Story = {
  render: () => (
    <ul className="grid grid-cols-4 gap-3">
      {loaders.map(({ name, title, Component }) => (
        <li
          key={name}
          className="flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-center"
        >
          <Component fit dotSize={4} cellPadding={2} aria-label={title} className="size-8" />
          <span className="text-sm">{title}</span>
          <span className="font-mono text-xs text-muted-foreground">{name}</span>
        </li>
      ))}
    </ul>
  ),
};

function Rerendering() {
  const [renders, setRenders] = useState(0);

  return (
    <div className="flex items-center gap-3">
      <Spinner aria-label="First pan" />
      <Spinner aria-hidden="true" role={undefined} />
      <SpinningLoader aria-label="First loader" />
      {renders > 0 && <Spinner aria-label="Second pan" />}
      {renders > 0 && <SpinningLoader aria-label="Second loader" />}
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
    const pan = canvas.getByLabelText("First pan");
    const hidden = canvasElement.querySelector('[data-slot="spinner"][aria-hidden="true"]');
    const loader = canvas.getByLabelText("First loader");
    const before = { pan: schedule(pan), loader: schedule(loader) };

    await expect(before.pan).toHaveLength(6);
    await expect(before.loader).toHaveLength(1);
    await expect(hidden && schedule(hidden)).toEqual(before.pan);
    await userEvent.click(canvas.getByRole("button", { name: /Re-render/ }));
    await expect(canvas.getByRole("button", { name: "Re-render (1)" })).toBeInTheDocument();

    await expect(schedule(pan)).toEqual(before.pan);
    await expect(schedule(loader)).toEqual(before.loader);

    const [first] = timing(pan);
    const [second] = timing(canvas.getByLabelText("Second pan"));

    await expect(Math.abs(Number(second?.active) - Number(first?.active))).toBeLessThan(1);
  },
};
