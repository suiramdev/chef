import { Button } from "@chef/ui/components/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@chef/ui/components/drawer";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconMinus } from "@pixilui/icons/react/minus";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

const STEP = 500;

function StepGoal({
  swipeDirection = "down",
  showSwipeHandle = false,
}: Pick<ComponentProps<typeof Drawer>, "swipeDirection" | "showSwipeHandle">) {
  const [open, setOpen] = useState(false);
  const [goal, setGoal] = useState(8000);
  const [draft, setDraft] = useState(goal);

  return (
    <div className="flex flex-col items-start gap-4 p-8">
      <p role="status">Daily goal: {goal.toLocaleString("en-US")} steps</p>
      <Drawer
        open={open}
        onOpenChange={(next) => {
          setOpen(next);

          if (next) setDraft(goal);
        }}
        swipeDirection={swipeDirection}
        showSwipeHandle={showSwipeHandle}
      >
        <DrawerTrigger render={<Button variant="outline" />}>Set goal</DrawerTrigger>
        <DrawerContent>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
            <DrawerHeader>
              <DrawerTitle>Daily goal</DrawerTitle>
              <DrawerDescription>Set how many steps you aim for each day.</DrawerDescription>
            </DrawerHeader>
            <div className="flex items-center justify-center gap-4 p-4">
              <WithTooltip label="Decrease">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Decrease"
                  disabled={draft <= STEP}
                  onClick={() => setDraft(draft - STEP)}
                >
                  <IconMinus />
                </Button>
              </WithTooltip>
              <output
                aria-label="Steps per day"
                className="min-w-32 text-center text-display weight-bold tabular-nums"
              >
                {draft.toLocaleString("en-US")}
              </output>
              <WithTooltip label="Increase">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Increase"
                  onClick={() => setDraft(draft + STEP)}
                >
                  <IconAdd />
                </Button>
              </WithTooltip>
            </div>
            <DrawerFooter>
              <Button
                onClick={() => {
                  setGoal(draft);
                  setOpen(false);
                }}
              >
                Save goal
              </Button>
              <DrawerClose render={<Button variant="outline" />}>Cancel</DrawerClose>
            </DrawerFooter>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

const meta = {
  title: "Primitives/Drawer",
  component: Drawer,
  args: { swipeDirection: "down", showSwipeHandle: true },
  argTypes: {
    swipeDirection: { control: "select", options: ["down", "up", "left", "right"] },
    showSwipeHandle: { control: "boolean" },
  },
  render: ({ swipeDirection, showSwipeHandle }) => (
    <StepGoal swipeDirection={swipeDirection} showSwipeHandle={showSwipeHandle} />
  ),
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Drawer>;

export default meta;

type Story = StoryObj<typeof meta>;

export const StepGoalEditor: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "Set goal" });
    const status = canvas.getByRole("status");

    await userEvent.click(trigger);
    const drawer = within(await page.findByRole("dialog", { name: "Daily goal" }));
    await userEvent.click(drawer.getByRole("button", { name: "Increase" }));
    await userEvent.click(drawer.getByRole("button", { name: "Increase" }));
    await expect(drawer.getByLabelText("Steps per day")).toHaveTextContent("9,000");
    await userEvent.click(drawer.getByRole("button", { name: "Save goal" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(status).toHaveTextContent("Daily goal: 9,000 steps");

    await userEvent.keyboard("{Enter}");
    const reopened = within(await page.findByRole("dialog", { name: "Daily goal" }));
    await expect(reopened.getByLabelText("Steps per day")).toHaveTextContent("9,000");
    await userEvent.click(reopened.getByRole("button", { name: "Decrease" }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(status).toHaveTextContent("Daily goal: 9,000 steps");

    await userEvent.keyboard("{Enter}");
    const cancelled = within(await page.findByRole("dialog", { name: "Daily goal" }));
    await userEvent.click(cancelled.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const FromRight: Story = { args: { swipeDirection: "right", showSwipeHandle: false } };
