import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { GenerativeUiView, WithdrawnInterfaceView } from "../../src/ui/generative-ui-view";
import { Row } from "../../src/ui/list";

const meta = {
  title: "UI/Generative UI",
  component: GenerativeUiView,
  args: {
    title: "Servings",
    height: 120,
    onToggle: fn(),
    children: <Row title="Two servings" value="250 g" />,
  },
} satisfies Meta<typeof GenerativeUiView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Short: Story = {};

export const Untitled: Story = { args: { title: null } };

export const Tall: Story = {
  args: { tall: true, height: 420 },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Expand" }));
    await expect(args.onToggle).toHaveBeenCalled();
  },
};

export const Expanded: Story = { args: { tall: true, expanded: true, height: 600 } };

export const Withdrawn: Story = { render: () => <WithdrawnInterfaceView title="Servings" /> };
