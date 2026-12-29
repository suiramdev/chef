import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import "@chef/ui/styles.css";
import { ComposerEditorDomView } from "../../src/ui/composer-editor.dom-view";

const meta = {
  title: "UI/Composer editor in the web view",
  component: ComposerEditorDomView,
  args: {
    open: true,
    wave: "idle",
    onEmptyClick: fn(),
    onFocused: fn(),
    children: <textarea aria-label="Prompt" defaultValue="Fix the scaling test" />,
  },
} satisfies Meta<typeof ComposerEditorDomView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("textbox", { name: "Prompt" }));
    await expect(args.onFocused).toHaveBeenCalledWith(true);
  },
};

export const Closed: Story = { args: { open: false } };

export const Rephrasing: Story = { args: { wave: "working" } };

export const Rephrased: Story = { args: { wave: "landed" } };
