import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Elevated } from "@chef/ui/fluid/elevated";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

const meta = {
  title: "Foundations/Elevated",
  component: Elevated,
  args: { offset: 2 },
} satisfies Meta<typeof Elevated>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Nested: Story = {
  render: ({ offset }) => (
    <Elevated offset={offset} className="w-80 rounded-container p-4">
      <p className="mb-4 text-body">Card, 2 levels above the page</p>
      <Elevated offset={offset} className="rounded-container p-4">
        <p className="mb-4 text-body">Panel, 2 levels above the card</p>
        <Select defaultValue="week">
          <SelectTrigger aria-label="Period">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="week">This week</SelectItem>
            <SelectItem value="month">This month</SelectItem>
          </SelectContent>
        </Select>
      </Elevated>
    </Elevated>
  ),
};

export const AsList: Story = {
  render: ({ offset }) => (
    <Elevated
      offset={offset}
      shadowLevel={2}
      className="w-80 divide-y rounded-container"
      render={<ul aria-label="Servers" />}
    >
      <li className="px-4 py-3 text-body">This computer</li>
      <li className="px-4 py-3 text-body">Studio</li>
    </Elevated>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Servers" })).toBeVisible();
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
  },
};
