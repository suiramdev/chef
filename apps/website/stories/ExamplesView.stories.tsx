import type { Meta, StoryObj } from "@storybook/react-vite";

import { ExamplesView, ExampleView } from "../src/components/ExamplesView";

const meta = {
  title: "Examples",
  component: ExamplesView,
  args: {
    children: (
      <>
        <ExampleView name="Web access" detail="Search the web, and read pages and PDFs." />
        <ExampleView name="Antigravity" detail="Use your Google AI plan." />
      </>
    ),
  },
} satisfies Meta<typeof ExamplesView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
