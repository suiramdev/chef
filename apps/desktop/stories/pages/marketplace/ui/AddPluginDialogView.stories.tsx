import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { AddPluginDialogView } from "../../../../src/renderer/pages/marketplace/ui/AddPluginDialogView";

const meta = {
  title: "Marketplace/Add plug-in dialog",
  component: AddPluginDialogView,
  args: {
    source: "",
    invalid: undefined,
    error: undefined,
    pending: false,
    onSourceChange: fn(),
    onSubmit: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof AddPluginDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args }) => {
    await userEvent.type(await screen.findByRole("textbox", { name: "Source" }), "n");
    await expect(args.onSourceChange).toHaveBeenCalledWith("n");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const Filled: Story = {
  args: { source: "npm:pi-claude-bridge" },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

export const Invalid: Story = {
  args: {
    source: "pi claude bridge",
    invalid: "Enter npm:name, an npmjs.com or Git link, or the full path to a folder.",
  },
  play: async () => {
    const source = await screen.findByRole("textbox", { name: "Source" });

    await waitFor(() => expect(source).toHaveFocus());
    await expect(source).toHaveAttribute("aria-invalid", "true");
  },
};

export const Installing: Story = {
  args: { source: "npm:pi-claude-bridge", pending: true },
  play: async ({ args }) => {
    await expect(await screen.findByRole("status")).toHaveTextContent(
      "Installing npm:pi-claude-bridge…",
    );

    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: {
    source: "npm:pi-claude-bridge",
    error: "npm couldn’t find pi-claude-bridge. Check the name, then try again.",
  },
};
