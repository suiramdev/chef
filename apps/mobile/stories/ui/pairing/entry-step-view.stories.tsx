import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { EntryStepView } from "../../../src/ui/pairing/entry-step-view";

const meta = {
  title: "UI/Pairing/Entry step",
  component: EntryStepView,
  args: {
    address: "",
    code: "",
    busy: false,
    onBack: fn(),
    onAddress: fn(),
    onCode: fn(),
    onCodeBlur: fn(),
    onConfirm: fn(),
    onPaste: fn(),
    onSubmit: fn(),
  },
} satisfies Meta<typeof EntryStepView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Address" }), "1");
    await expect(args.onAddress).toHaveBeenCalledWith("1");
    await userEvent.click(canvas.getByRole("button", { name: "Connect" }));
    await expect(args.onSubmit).toHaveBeenCalled();
    await userEvent.click(canvas.getByText("Paste a pairing link"));
    await expect(args.onPaste).toHaveBeenCalled();
  },
};

export const Encrypted: Story = {
  args: { address: "100.92.41.17:8787", code: "7KQM-4XPD", encryptedNetwork: "Tailscale" },
};

export const Unsafe: Story = { args: { address: "http://203.0.113.4:8787", unsafe: true } };

export const NeedsConfirmation: Story = {
  args: { address: "10.0.0.8:8787", unsafe: true, confirmable: "10.0.0.8" },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "This is my NetBird address" }));
    await expect(args.onConfirm).toHaveBeenCalledWith(true);
  },
};

export const MissingAddress: Story = { args: { problem: "address" } };

export const MissingCode: Story = { args: { address: "100.92.41.17:8787", problem: "code" } };

export const Busy: Story = {
  args: { address: "100.92.41.17:8787", code: "7KQM-4XPD", busy: true },
};
