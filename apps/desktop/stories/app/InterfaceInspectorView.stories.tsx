import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import {
  InterfacePartView,
  InterfacePickerView,
  PartsDialogView,
} from "../../src/renderer/app/InterfaceInspectorView";

const copyAddress = fn();
const copyStarter = fn();

const meta = {
  title: "App/Interface inspector",
  component: PartsDialogView,
  subcomponents: { InterfacePartView, InterfacePickerView },
  args: { empty: false, onClose: fn() },
} satisfies Meta<typeof PartsDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Parts: Story = {
  args: {
    children: (
      <>
        <InterfacePartView
          name="SendButton"
          kind="component"
          address="widgets/prompt-composer/ui/PromptComposer.tsx#SendButton"
          onCopyAddress={copyAddress}
          onCopyStarter={copyStarter}
        />
        <InterfacePartView
          name="Layout/header"
          kind="element"
          address="app/Layout.tsx#Layout/header"
          onCopyAddress={fn()}
          onCopyStarter={fn()}
        />
      </>
    ),
  },
  play: async ({ args }) => {
    await userEvent.click(
      await screen.findByRole("button", { name: "Copy the address of SendButton" }),
    );

    await expect(copyAddress).toHaveBeenCalledOnce();

    await userEvent.click(
      screen.getByRole("button", { name: "Copy a starter override for SendButton" }),
    );

    await expect(copyStarter).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(args.onClose).toHaveBeenCalledOnce());
  },
};

export const NothingToOverride: Story = { args: { empty: true } };

export const Pointing: Story = { render: () => <InterfacePickerView /> };

export const OverPart: Story = { render: () => <InterfacePickerView name="SendButton" /> };
