import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { RephraseView } from "../../../src/screens/settings/rephrase-view";

const meta = {
  title: "Screens/Settings/Rephrase",
  component: RephraseView,
  args: {
    enabled: true,
    automatic: false,
    images: false,
    model: "Claude Haiku 4.5, Low",
    editable: true,
    instructions: "",
    changed: false,
    onEnabled: async () => true,
    onAutomatic: async () => true,
    onImages: async () => true,
    onModel: fn(),
    onInstructions: fn(),
    onSave: fn(),
  },
} satisfies Meta<typeof RephraseView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Instructions" }), "B");
    await expect(args.onInstructions).toHaveBeenCalledWith("B");
    await userEvent.click(canvas.getByRole("button", { name: /Model/ }));
    await expect(args.onModel).toHaveBeenCalled();
  },
};

export const Off: Story = {
  args: { enabled: false },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: /Model/ })).toBeNull();
  },
};

export const UnsavedInstructions: Story = {
  args: { instructions: "Write in English.", changed: true },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Save instructions" }));
    await expect(args.onSave).toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: { editable: false, instructions: "Write in English." },
};
