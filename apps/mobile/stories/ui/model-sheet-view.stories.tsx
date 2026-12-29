import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { Chip } from "../../src/ui/controls";
import { ModelRowView, ModelSheetView } from "../../src/ui/model-sheet-view";

const pick = fn();

const meta = {
  title: "UI/Model sheet",
  component: ModelSheetView,
  args: {
    open: true,
    title: "Model",
    onQuery: fn(),
    onRetry: fn(),
    onClose: fn(),
    children: (
      <>
        <ModelRowView
          name="Claude Opus 5.5"
          detail="For the hardest work"
          provider="anthropic"
          favorite
          chosen
          onPress={fn()}
        />
        <ModelRowView name="GPT-6.3 Astra" detail="openai" provider="openai" onPress={pick} />
      </>
    ),
  },
} satisfies Meta<typeof ModelSheetView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Models: Story = {
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: /GPT-6.3 Astra/ }));
    await expect(pick).toHaveBeenCalled();
  },
};

export const WithEffort: Story = {
  args: {
    searchable: true,
    efforts: (
      <>
        <Chip label="Default" active onPress={fn()} />
        <Chip label="Auto" onPress={fn()} />
        <Chip label="High" onPress={fn()} />
      </>
    ),
  },
};

export const AutoEffort: Story = {
  args: { auto: true, efforts: <Chip label="Auto" active onPress={fn()} /> },
};

export const Loading: Story = { args: { loading: true, children: null } };

export const Failed: Story = {
  args: { problem: "The computer didn’t answer.", children: null },
  play: async ({ args, userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const NoMatch: Story = {
  args: { searchable: true, query: "soup", empty: "No models match", children: null },
};
