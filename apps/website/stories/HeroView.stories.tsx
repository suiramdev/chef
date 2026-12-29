import type { Meta, StoryObj } from "@storybook/react-vite";

import dusk from "../src/assets/dusk.png";
import { HeroView } from "../src/components/HeroView";

const meta = {
  title: "Hero",
  component: HeroView,
  args: { desktop: dusk, desktopSmall: dusk, phone: dusk },
} satisfies Meta<typeof HeroView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
