import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";
import { Button } from "@chef/ui/components/button";
import { Kbd } from "@chef/ui/components/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@chef/ui/components/tooltip";
import type { Meta, StoryObj } from "@storybook/react-vite";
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
          <IconSettingsGear2 />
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
