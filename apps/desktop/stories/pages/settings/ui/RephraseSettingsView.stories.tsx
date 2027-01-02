import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  RephraseFormView,
  RephraseSettingsView,
} from "../../../../src/renderer/pages/settings/ui/RephraseSettingsView";

const meta = {
  title: "Settings/Rephrase settings",
  component: RephraseFormView,
  decorators: [
    (Story) => (
      <RephraseSettingsView>
        <Story />
      </RephraseSettingsView>
    ),
  ],
  args: {
    id: "rephrase",
    enabled: true,
    automatic: false,
    includeImages: true,
    modelSelector: (
      <Button type="button" variant="outline">
        Default
      </Button>
    ),
    levels: ["low", "medium", "high"],
    effort: null,
    instructions: "Always write the prompt in English.",
    instructionsLimit: 2000,
    saving: false,
    error: undefined,
    onEnabledChange: fn(),
    onAutomaticChange: fn(),
    onIncludeImagesChange: fn(),
    onEffortChange: fn(),
    onInstructionsChange: fn(),
    onInstructionsFocus: fn(),
    onInstructionsBlur: fn(),
  },
} satisfies Meta<typeof RephraseFormView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const On: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Rephrase when you send" }));
    await expect(args.onAutomaticChange).toHaveBeenCalledWith(true);
    await userEvent.click(canvas.getByRole("switch", { name: "Include attached images" }));
    await expect(args.onIncludeImagesChange).toHaveBeenCalledWith(false);
    await userEvent.click(canvas.getByRole("combobox", { name: "Effort" }));
    await userEvent.click(await screen.findByRole("option", { name: "Low" }));
    await expect(args.onEffortChange).toHaveBeenCalledWith("low");
  },
};

export const Off: Story = {
  args: { enabled: false, instructions: "" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: "Custom instructions" })).toBeDisabled();
  },
};

export const WithoutEffort: Story = { args: { levels: [] } };

export const Saving: Story = { args: { saving: true } };

export const Failed: Story = { args: { error: "Couldn’t save the change. Try again." } };
