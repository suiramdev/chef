import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import GenerativeUiDom from "../../src/ui/generative-ui.dom";

const meta = {
  title: "UI/Generative UI in the web view",
  component: GenerativeUiDom,
  args: {
    program: 'root = Card([title])\ntitle = TextContent("Two servings need 250 g of flour")',
    streaming: false,
    dark: false,
    background: "white",
    onPrompt: async () => {},
    onOpenUrl: async () => {},
    onHeight: fn(),
  },
} satisfies Meta<typeof GenerativeUiDom>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Light: Story = {
  play: async ({ args, canvas }) => {
    await expect(await canvas.findByText("Two servings need 250 g of flour")).toBeVisible();
    await expect(args.onHeight).toHaveBeenCalled();
  },
};

export const Dark: Story = { args: { dark: true, background: "black" } };

export const Streaming: Story = { args: { streaming: true, program: "root = Card([title])" } };
