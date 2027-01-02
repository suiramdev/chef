import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import {
  ToolCardsView,
  ToolCardView,
} from "../../../../src/renderer/widgets/chat-transcript/ui/ToolCardsView";

const meta = {
  title: "Chat transcript/Tool cards",
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  component: ToolCardsView,
  args: {
    children: (
      <>
        <ToolCardView pluginName="Weather" toolName="forecast">
          <p className="text-body">Sunny in Paris, 24 °C.</p>
        </ToolCardView>
        <ToolCardView pluginName="Calendar" toolName="next_event">
          <p className="text-body">Design review at 14:00.</p>
        </ToolCardView>
      </>
    ),
  },
} satisfies Meta<typeof ToolCardsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoCards: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Weather: forecast" })).toBeVisible();
    await expect(canvas.getByRole("region", { name: "Calendar: next_event" })).toBeVisible();
  },
};
