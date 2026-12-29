import type { Meta, StoryObj } from "@storybook/react-vite";

import { EffortExamplesView, EffortExampleView } from "../src/components/EffortExamplesView";

const meta = {
  title: "Effort examples",
  component: EffortExamplesView,
  args: {
    children: (
      <>
        <EffortExampleView request="Rename this button to “Servings”" effort="Low" level={1} />
        <EffortExampleView
          request="Login fails sometimes, and nobody knows why"
          effort="Extra high"
          level={4}
        />
      </>
    ),
  },
} satisfies Meta<typeof EffortExamplesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
