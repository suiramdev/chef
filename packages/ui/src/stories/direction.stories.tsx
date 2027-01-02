import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import { DirectionProvider } from "@chef/ui/components/direction";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ComponentProps } from "react";
import { expect, userEvent } from "storybook/test";

function DirectionalLayout({ direction = "ltr" }: ComponentProps<typeof DirectionProvider>) {
  return (
    <div dir={direction} className="w-96 flex flex-col gap-4">
      <DirectionProvider direction={direction}>
        <Tabs defaultValue="overview">
          <TabsList aria-label="Project sections">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
            <TabsTrigger value="members">Members</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <div className="rounded-control border p-4">A summary of recent progress.</div>
          </TabsContent>
          <TabsContent value="activity">
            <div className="rounded-control border p-4">The latest changes, newest first.</div>
          </TabsContent>
          <TabsContent value="members">
            <div className="rounded-control border p-4">Everyone who can view this project.</div>
          </TabsContent>
        </Tabs>
        <ButtonGroup aria-label="Review">
          <Button variant="outline">Approve</Button>
          <Button variant="outline">Comment</Button>
          <Button variant="outline">Reject</Button>
        </ButtonGroup>
      </DirectionProvider>
    </div>
  );
}

const meta = {
  title: "Primitives/Direction",
  component: DirectionProvider,
  render: ({ direction }) => <DirectionalLayout direction={direction} />,
  args: { direction: "rtl" },
  argTypes: {
    direction: { control: "inline-radio", options: ["ltr", "rtl"] },
    children: { control: false },
  },
} satisfies Meta<typeof DirectionProvider>;

export default meta;

type Story = StoryObj<typeof meta>;

export const RightToLeft: Story = {
  play: async ({ canvas }) => {
    const overview = canvas.getByRole("tab", { name: "Overview" });
    await userEvent.click(overview);
    await userEvent.keyboard("{ArrowLeft}");
    await expect(canvas.getByRole("tab", { name: "Activity" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(overview).toHaveFocus();
  },
};

export const LeftToRight: Story = {
  args: { direction: "ltr" },
  play: async ({ canvas }) => {
    const overview = canvas.getByRole("tab", { name: "Overview" });
    await userEvent.click(overview);
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Activity" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(overview).toHaveFocus();
  },
};
