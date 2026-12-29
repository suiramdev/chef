import type { Meta, StoryObj } from "@storybook/react-vite";

import { FactsView, FactView } from "../src/components/FactsView";

const meta = {
  title: "Facts",
  component: FactsView,
  args: {
    title: "It runs on your machine",
    children: (
      <>
        <FactView
          name="Close the window"
          detail="Agents and terminals keep running in the background."
        />
        <FactView
          name="Or on your server"
          detail="Install Chef’s daemon on a Linux server, then choose where each mission runs."
        />
      </>
    ),
  },
} satisfies Meta<typeof FactsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
