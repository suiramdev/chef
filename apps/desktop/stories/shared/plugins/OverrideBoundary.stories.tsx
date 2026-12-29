import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect, fn } from "storybook/test";

import { OverrideBoundary } from "../../../src/renderer/shared/plugins/OverrideBoundary";

function BrokenPart(): ReactNode {
  throw new Error("This plug-in stopped working");
}

const meta = {
  title: "Plug-ins/Override boundary",
  component: OverrideBoundary,
  args: {
    onFailure: fn(),
    fallback: "The part of Chef it replaced",
    children: "The plug-in’s part",
  },
} satisfies Meta<typeof OverrideBoundary>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Working: Story = {};

export const Failed: Story = {
  args: { children: <BrokenPart /> },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("The part of Chef it replaced")).toBeVisible();
    await expect(args.onFailure).toHaveBeenCalledOnce();
  },
};
