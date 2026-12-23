import { Button } from "@chef/ui/components/button";
import { Kbd } from "@chef/ui/components/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@chef/ui/components/tooltip";
import { IconSettings } from "@pixilui/icons/react/settings";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const meta = {
  title: "Primitives/Tooltip",
  component: TooltipContent,
  args: { side: "top", align: "center" },
  argTypes: {
    side: { control: "select", options: ["top", "right", "bottom", "left"] },
    align: { control: "select", options: ["start", "center", "end"] },
  },
  render: (args) => (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Button variant="outline" size="icon" aria-label="Settings" />}>
          <IconSettings />
        </TooltipTrigger>
        <TooltipContent {...args}>
          <span>Open settings</span>
          <Kbd>⌘ ,</Kbd>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
} satisfies Meta<typeof TooltipContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const IconButton: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const button = canvas.getByRole("button", { name: "Settings" });

    await userEvent.hover(button);
    await waitFor(() => expect(page.getByText("Open settings")).toBeVisible());
    await userEvent.unhover(button);
    await waitFor(() => expect(page.queryByText("Open settings")).not.toBeInTheDocument());

    await userEvent.tab();
    await expect(button).toHaveFocus();
    await waitFor(() => expect(page.getByText("Open settings")).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByText("Open settings")).not.toBeInTheDocument());
    await expect(button).toHaveFocus();

    await userEvent.tab({ shift: true });
    await userEvent.tab();
    await waitFor(() => expect(page.getByText("Open settings")).toBeVisible());
    await userEvent.tab();
    await waitFor(() => expect(page.queryByText("Open settings")).not.toBeInTheDocument());
  },
};

const providerDelay = 400;

export const AdjacentTriggers: Story = {
  render: (args) => (
    <TooltipProvider delay={providerDelay}>
      <div className="flex gap-2">
        {["Copy", "Share", "Archive"].map((label) => (
          <Tooltip key={label}>
            <TooltipTrigger render={<Button variant="outline">{label}</Button>} />
            <TooltipContent {...args}>{`${label} this mission`}</TooltipContent>
          </Tooltip>
        ))}
      </div>
    </TooltipProvider>
  ),
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const opensAfterDelay = async (label: string) => {
      const hovered = performance.now();

      await userEvent.hover(canvas.getByRole("button", { name: label }));
      await waitFor(() => expect(page.getByText(`${label} this mission`)).toBeVisible());
      await expect(performance.now() - hovered, label).toBeGreaterThanOrEqual(providerDelay - 50);
    };

    await opensAfterDelay("Copy");
    await opensAfterDelay("Share");
    await waitFor(() => expect(page.queryByText("Copy this mission")).not.toBeInTheDocument());

    await userEvent.unhover(canvas.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(page.queryByText("Share this mission")).not.toBeInTheDocument());
    await opensAfterDelay("Archive");
  },
};

export const Shortcut: Story = {
  render: (args) => (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Button variant="outline">Close panel</Button>} />
        <TooltipContent {...args} shortcut="Esc">
          Close the side panel
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);

    await userEvent.hover(canvas.getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(page.getByText("Close the side panel")).toBeVisible());
    await expect(page.getByText("Esc")).toBeVisible();
  },
};

function ControlledTooltip(args: Story["args"]) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col items-center gap-6">
      <Button variant="outline" onClick={() => setOpen((current) => !current)}>
        {open ? "Hide hint" : "Show hint"}
      </Button>
      <Tooltip open={open}>
        <TooltipTrigger render={<Button variant="ghost">Mission status</Button>} />
        <TooltipContent {...args}>Running for 4 minutes</TooltipContent>
      </Tooltip>
    </div>
  );
}

export const Controlled: Story = {
  render: (args) => (
    <TooltipProvider>
      <ControlledTooltip {...args} />
    </TooltipProvider>
  ),
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: "Show hint" }));
    await waitFor(() => expect(page.getByText("Running for 4 minutes")).toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: "Hide hint" }));
    await waitFor(() => expect(page.queryByText("Running for 4 minutes")).not.toBeInTheDocument());
  },
};
