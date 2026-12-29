import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { CompactingView } from "../../src/ui/compacting-view";

const meta = {
  title: "UI/Compacting",
  component: CompactingView,
} satisfies Meta<typeof CompactingView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
