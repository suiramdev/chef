import { Separator } from "@chef/ui/components/separator";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Separator",
  component: Separator,
  args: { orientation: "horizontal" },
  argTypes: {
    orientation: { control: "inline-radio", options: ["horizontal", "vertical"] },
  },
  render: (args) =>
    args.orientation === "vertical" ? (
      <div className="flex h-5 items-center gap-4 text-body">
        <span>Docs</span>
        <Separator {...args} />
        <span>Changelog</span>
        <Separator {...args} />
        <span>Support</span>
      </div>
    ) : (
      <div className="w-72 text-body">
        <div className="flex flex-col gap-1">
          <h4 className="weight-semibold">Design system</h4>
          <p className="text-muted-foreground">Shared components for every screen.</p>
        </div>
        <Separator {...args} className="my-4" />
        <p className="text-muted-foreground">Updated September 15, 2026</p>
      </div>
    ),
} satisfies Meta<typeof Separator>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Horizontal: Story = {};

export const Vertical: Story = { args: { orientation: "vertical" } };

export const Combined: Story = {
  render: () => (
    <div className="w-72 text-body">
      <div className="flex flex-col gap-1">
        <h4 className="weight-semibold">Design system</h4>
        <p className="text-muted-foreground">Shared components for every screen.</p>
      </div>
      <Separator className="my-4" />
      <div className="flex h-5 items-center gap-4">
        <span>Docs</span>
        <Separator orientation="vertical" />
        <span>Changelog</span>
        <Separator orientation="vertical" />
        <span>Support</span>
      </div>
    </div>
  ),
};
