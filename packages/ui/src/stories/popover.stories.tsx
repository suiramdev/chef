import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

function Dimensions(props: Pick<ComponentProps<typeof PopoverContent>, "side" | "align">) {
  const [width, setWidth] = useState("320");
  const [height, setHeight] = useState("240");

  return (
    <div className="flex flex-col items-start gap-4">
      <p role="status" className="text-body text-muted-foreground">
        Size: {width} × {height} px
      </p>
      <Popover>
        <PopoverTrigger render={<Button variant="outline" />}>Dimensions</PopoverTrigger>
        <PopoverContent {...props}>
          <PopoverHeader>
            <PopoverTitle>Dimensions</PopoverTitle>
            <PopoverDescription>Set the size of the frame.</PopoverDescription>
          </PopoverHeader>
          <div className="grid grid-cols-3 items-center gap-2">
            <Label htmlFor="popover-width">Width</Label>
            <Input
              className="col-span-2"
              id="popover-width"
              inputMode="numeric"
              value={width}
              onChange={(event) => setWidth(event.target.value)}
            />
            <Label htmlFor="popover-height">Height</Label>
            <Input
              className="col-span-2"
              id="popover-height"
              inputMode="numeric"
              value={height}
              onChange={(event) => setHeight(event.target.value)}
            />
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

const meta = {
  title: "Primitives/Popover",
  component: PopoverContent,
  args: { side: "bottom", align: "center" },
  argTypes: {
    side: { control: "select", options: ["top", "right", "bottom", "left"] },
    align: { control: "select", options: ["start", "center", "end"] },
  },
  render: ({ side, align }) => <Dimensions side={side} align={align} />,
} satisfies Meta<typeof PopoverContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const EditDimensions: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Dimensions" });

    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const popover = within(await page.findByRole("dialog", { name: "Dimensions" }));
    const width = popover.getByLabelText("Width");
    await userEvent.click(width);
    await userEvent.clear(width);
    await userEvent.type(width, "640");
    await expect(canvas.getByRole("status")).toHaveTextContent("Size: 640 × 240 px");

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.getByRole("status")).toHaveTextContent("Size: 640 × 240 px");
  },
};
