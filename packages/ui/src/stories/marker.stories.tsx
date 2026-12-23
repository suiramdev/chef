import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { IconDone } from "@pixilui/icons/react/done";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconElapsed } from "@pixilui/icons/react/elapsed";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Marker",
  component: Marker,
  args: { variant: "default" },
  argTypes: {
    variant: { control: "select", options: ["default", "separator", "border"] },
    render: { control: false },
  },
  render: (args) => (
    <div className="w-96">
      <Marker {...args}>
        <MarkerIcon>
          <IconEdit />
        </MarkerIcon>
        <MarkerContent>Sam renamed the thread to “Launch checklist”</MarkerContent>
      </Marker>
    </div>
  ),
} satisfies Meta<typeof Marker>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const DaySeparator: Story = {
  render: () => (
    <div className="w-96">
      <Marker variant="separator">
        <MarkerContent>Tuesday, September 15</MarkerContent>
      </Marker>
    </div>
  ),
};

export const Timeline: Story = {
  render: () => (
    <div className="flex w-96 flex-col gap-4">
      <Marker variant="separator">
        <MarkerContent>Today</MarkerContent>
      </Marker>
      <Marker>
        <MarkerIcon>
          <IconElapsed />
        </MarkerIcon>
        <MarkerContent>Reminder set for 9:00 AM</MarkerContent>
      </Marker>
      <Marker variant="border">
        <MarkerIcon>
          <IconDone />
        </MarkerIcon>
        <MarkerContent>
          Mission completed · <a href="#details">View details</a>
        </MarkerContent>
      </Marker>
    </div>
  ),
};
