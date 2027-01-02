import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  AddSpeechModelDialogView,
  FoundSpeechModelView,
} from "../../../../src/renderer/pages/settings/ui/AddSpeechModelDialogView";

const addModel = fn();

const meta = {
  title: "Settings/Add speech model dialog",
  component: AddSpeechModelDialogView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    title: "Add a listening model",
    example: "whisper small",
    searching: false,
    searched: false,
    onOpenChange: fn(),
    onSearch: fn(),
  },
} satisfies Meta<typeof AddSpeechModelDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args }) => {
    await userEvent.type(await screen.findByRole("textbox", { name: "Model" }), " whisper {Enter}");
    await expect(args.onSearch).toHaveBeenCalledWith("whisper");
  },
};

export const Results: Story = {
  args: {
    searched: true,
    children: (
      <>
        <FoundSpeechModelView
          name="openai/whisper-small"
          details="6.5M downloads a month · License: apache-2.0"
          problem="Chef can't run this format. Look for a version with ONNX files, or run the model on a speech server."
          added={false}
          disabled={false}
          onAdd={addModel}
        />
        <FoundSpeechModelView
          name="onnx-community/whisper-small"
          details="241.3 MB · 298K downloads a month · No license given"
          added={false}
          disabled={false}
          onAdd={addModel}
        />
        <FoundSpeechModelView
          name="onnx-community/whisper-base"
          details="77.3 MB · 362K downloads a month · License: apache-2.0"
          added
          disabled={false}
          onAdd={addModel}
        />
      </>
    ),
  },
  play: async () => {
    await userEvent.click(
      await screen.findByRole("button", { name: "Download onnx-community/whisper-small" }),
    );

    await expect(addModel).toHaveBeenCalledOnce();
    await expect(
      screen.queryByRole("button", { name: "Download openai/whisper-small" }),
    ).toBeNull();
  },
};

export const NoResults: Story = { args: { searched: true } };

export const Failed: Story = {
  args: { error: "Couldn't reach Hugging Face. Check your connection, then try again." },
};
