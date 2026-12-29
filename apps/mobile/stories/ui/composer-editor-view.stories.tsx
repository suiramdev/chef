import type { Meta, StoryObj } from "@storybook/react-native-web-vite";

import { ComposerEditorView } from "../../src/ui/composer-editor-view";

const meta = {
  title: "UI/Composer editor",
  component: ComposerEditorView,
  args: { placeholder: "Message Bug Fixer", waiting: true, children: null },
} satisfies Meta<typeof ComposerEditorView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const Ready: Story = { args: { waiting: false } };
