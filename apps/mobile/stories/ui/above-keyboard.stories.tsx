import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { fn } from "storybook/test";

import { AboveKeyboard } from "../../src/ui/above-keyboard";
import { Button } from "../../src/ui/controls";

const meta = {
  title: "UI/Above keyboard",
  component: AboveKeyboard,
  args: { children: <Button label="Save" onPress={fn()} /> },
} satisfies Meta<typeof AboveKeyboard>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
