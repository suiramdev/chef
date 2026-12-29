import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { GenerativeUiBlock } from "../../../../src/renderer/widgets/chat-transcript/ui/GenerativeUiBlock";
import "../../../../src/renderer/widgets/chat-transcript/ui/GenerativeUi";

const meta = {
  title: "Chat transcript/Generative interface block",
  component: GenerativeUiBlock,
  decorators: [
    (Story) => (
      <div className="w-xl">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Test results",
    program: [
      "root = Stack([title, actions])",
      'title = TextContent("Two suites ran", "large-heavy")',
      'actions = Buttons([Button("Rerun desktop", @ToAssistant("Rerun the desktop suite"), "primary")])',
    ].join("\n"),
    streaming: false,
    onPrompt: fn(),
  },
} satisfies Meta<typeof GenerativeUiBlock>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Shown: Story = {
  play: async ({ args, canvas }) => {
    await expect(
      await canvas.findByRole("region", { name: "Test results" }, { timeout: 10_000 }),
    ).toBeVisible();

    await userEvent.click(await canvas.findByRole("button", { name: "Rerun desktop" }));
    await expect(args.onPrompt).toHaveBeenCalledWith("Rerun the desktop suite");
  },
};

export const Building: Story = {
  args: { program: "", streaming: true },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Building interface…", {}, { timeout: 10_000 }),
    ).toBeVisible();
  },
};

export const Unreadable: Story = {
  args: { program: "The suites ran." },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("The suites ran.", {}, { timeout: 10_000 })).toBeVisible();
  },
};
