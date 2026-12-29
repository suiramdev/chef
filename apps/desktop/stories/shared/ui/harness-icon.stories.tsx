import type { Meta, StoryObj } from "@storybook/react-vite";

import { HarnessIcon } from "../../../src/renderer/shared/ui/harness-icon";

const meta = {
  title: "Shared/Harness icon",
  component: HarnessIcon,
  args: { harnessId: "pi", className: "size-6", "aria-hidden": true },
} satisfies Meta<typeof HarnessIcon>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Pi: Story = {};
