import type { Meta, StoryObj } from "@storybook/react-vite";

import { Lockup } from "../src/components/Lockup";

import footer from "../src/components/Footer.module.css";

const meta = {
  title: "Lockup",
  component: Lockup,
} satisfies Meta<typeof Lockup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Light: Story = {
  args: { light: true },
  decorators: [
    (Story) => (
      <div className={footer.footer}>
        <Story />
      </div>
    ),
  ],
};
