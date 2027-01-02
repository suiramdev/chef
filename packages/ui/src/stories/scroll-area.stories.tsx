import { ScrollArea, ScrollBar } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Fragment } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

const releases = Array.from({ length: 40 }, (_, index) => `Version 1.${40 - index}.0`);

const swatches = [
  "Slate",
  "Stone",
  "Red",
  "Orange",
  "Amber",
  "Lime",
  "Emerald",
  "Teal",
  "Sky",
  "Indigo",
  "Violet",
  "Rose",
];

const meta = {
  title: "Primitives/Scroll Area",
  component: ScrollArea,
} satisfies Meta<typeof ScrollArea>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Releases: Story = {
  render: (args) => (
    <div className="h-72 w-56 overflow-hidden rounded-control border">
      <ScrollArea
        {...args}
        className="size-full"
        viewportProps={{ role: "region", "aria-label": "Releases" }}
      >
        <div className="p-4">
          <h4 className="mb-4 text-subtitle weight-semibold">Releases</h4>
          {releases.map((release) => (
            <Fragment key={release}>
              <div className="text-body">{release}</div>
              <Separator className="my-2" />
            </Fragment>
          ))}
        </div>
      </ScrollArea>
    </div>
  ),
  play: async ({ canvas }) => {
    const viewport = canvas.getByRole("region", { name: "Releases" });

    await userEvent.tab();
    await expect(viewport).toHaveFocus();
    viewport.scrollTop = viewport.scrollHeight;
    await waitFor(() => expect(canvas.getByText("Version 1.1.0")).toBeVisible());
  },
};

export const Horizontal: Story = {
  render: (args) => (
    <div className="w-96 overflow-hidden rounded-control border">
      <ScrollArea {...args} className="w-full whitespace-nowrap">
        <div className="flex w-max gap-4 p-4">
          {swatches.map((name) => (
            <figure key={name} className="shrink-0">
              <div className="flex size-28 items-center justify-center rounded-control bg-muted text-display weight-bold text-muted-foreground">
                {name.slice(0, 2)}
              </div>
              <figcaption className="pt-2 text-caption text-muted-foreground">{name}</figcaption>
            </figure>
          ))}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </div>
  ),
};
