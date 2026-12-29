import { IconStack } from "@chef/ui/components/icon-stack";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Primitives/Icon Stack",
  component: IconStack,
} satisfies Meta<typeof IconStack>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const WithIcon: Story = { args: { children: <IconKnowledge className="size-5" /> } };
