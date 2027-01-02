import { Avatar, AvatarFallback } from "@chef/ui/components/avatar";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@chef/ui/components/hover-card";
import { IconCalendar } from "@pixilui/icons/react/calendar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";

const meta = {
  title: "Primitives/Hover Card",
  component: HoverCardContent,
  args: { side: "bottom", align: "center" },
  argTypes: {
    side: { control: "select", options: ["top", "right", "bottom", "left"] },
    align: { control: "select", options: ["start", "center", "end"] },
  },
  render: (args) => (
    <p className="text-body">
      Maintained by{" "}
      <HoverCard>
        <HoverCardTrigger href="#profile" delay={100} closeDelay={100}>
          <span className="weight-semibold underline underline-offset-4">@design-team</span>
        </HoverCardTrigger>
        <HoverCardContent {...args}>
          <div className="flex gap-3">
            <Avatar>
              <AvatarFallback>DT</AvatarFallback>
            </Avatar>
            <div className="flex flex-col gap-1">
              <p className="weight-semibold">Design Team</p>
              <p>Owns the shared components and their documentation.</p>
              <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
                <IconCalendar className="size-3.5" />
                Joined September 2026
              </p>
            </div>
          </div>
        </HoverCardContent>
      </HoverCard>
      .
    </p>
  ),
} satisfies Meta<typeof HoverCardContent>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Profile: Story = {
  play: async ({ canvas, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const link = canvas.getByRole("link", { name: "@design-team" });

    await userEvent.hover(link);
    await waitFor(() => expect(page.getByText("Joined September 2026")).toBeVisible());
    await userEvent.unhover(link);
    await waitFor(() => expect(page.queryByText("Joined September 2026")).not.toBeInTheDocument());

    await userEvent.tab();
    await expect(link).toHaveFocus();
    await waitFor(() => expect(page.getByText("Design Team")).toBeVisible());
    await userEvent.tab();
    await waitFor(() => expect(page.queryByText("Design Team")).not.toBeInTheDocument());
  },
};
