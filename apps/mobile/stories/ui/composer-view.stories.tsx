import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { ComposerEditorView } from "../../src/ui/composer-editor-view";
import { AttachSheetView, ComposerView } from "../../src/ui/composer-view";
import { Row } from "../../src/ui/list";
import { MentionPickerView } from "../../src/ui/mention-picker-view";

const pickPhotos = fn();

const meta = {
  title: "UI/Composer",
  component: ComposerView,
  args: {
    open: true,
    editorHeight: 48,
    written: true,
    canSend: true,
    model: "Claude Opus 5.5",
    rephrase: "ready",
    onAttach: fn(),
    onRephrase: fn(),
    onModel: fn(),
    onSend: fn(),
    children: (
      <ComposerEditorView placeholder="Message Bug Fixer" waiting>
        {null}
      </ComposerEditorView>
    ),
  },
} satisfies Meta<typeof ComposerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Send message" }));
    await expect(args.onSend).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Rephrase prompt" }));
    await expect(args.onRephrase).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Attach files" }));
    await expect(args.onAttach).toHaveBeenCalled();
  },
};

export const Closed: Story = {
  args: { open: false, written: false, canSend: false, rephrase: "hidden" },
};

export const Tall: Story = { args: { tall: true, context: "42%", sendLabel: "Start mission" } };

export const Rephrasing: Story = {
  args: { rephrase: "working", canSend: false },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Stop rephrasing" })).toBeVisible();
  },
};

export const Rephrased: Story = {
  args: { onUndo: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(args.onUndo).toHaveBeenCalled();
  },
};

export const AgentWorking: Story = {
  args: { working: true, written: false, canSend: false, rephrase: "hidden", onStop: fn() },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Stop agent" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Send message" })).toBeNull();
  },
};

export const Sending: Story = { args: { sending: true } };

export const Disabled: Story = { args: { disabled: true, canSend: false, onModel: undefined } };

export const Mentioning: Story = {
  args: {
    picker: (
      <MentionPickerView>
        <Row icon="file" title="scale.ts" detail="src/recipes" onPress={fn()} />
      </MentionPickerView>
    ),
  },
};

export const Attaching: Story = {
  args: { sheet: <AttachSheetView open onClose={fn()} onPhotos={pickPhotos} onFiles={fn()} /> },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Photos" }));
    await expect(pickPhotos).toHaveBeenCalled();
  },
};
