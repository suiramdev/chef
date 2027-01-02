import type { Meta, StoryObj } from "@storybook/react-vite";

import { ExamplesView, ExampleView } from "../src/components/ExamplesView";
import { Feature, Features } from "../src/components/Features";

const meta = {
  title: "Features",
  component: Features,
  args: {
    title: "Add what you need",
    lead: "The Marketplace is inside the app, so a new tool is ready for your agents in the same place.",
    children: (
      <>
        <Feature
          title="Plug-ins"
          text="New pages, tools and rules for Chef and your agents. Get one from the Marketplace, npm, Git or a folder."
        >
          <ExamplesView>
            <ExampleView name="Web access" detail="Search the web, and read pages and PDFs." />
          </ExamplesView>
        </Feature>
        <Feature
          title="Skills"
          text="Ways of working that agents load when a task calls for them."
          note="Write your own, or start with these."
        >
          <ExamplesView>
            <ExampleView name="Theme factory" detail="One theme across a page or a deck." />
          </ExamplesView>
        </Feature>
      </>
    ),
  },
} satisfies Meta<typeof Features>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
