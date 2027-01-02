import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  MissionReceiptDialogView,
  ReceiptRowView,
  ReceiptTextView,
  ReceiptView,
} from "../../../../src/renderer/pages/mission/ui/MissionReceiptDialogView";

const copy = fn();
const save = fn();
const hideNames = fn();

const text = (
  <ReceiptTextView name="Shorten the menu" servedBy="Dev" date="March 2, 2026">
    <ReceiptRowView label="Tokens in" value="12,400" />
    <ReceiptRowView label="Total" value="$0.42" />
  </ReceiptTextView>
);

const meta = {
  title: "Mission/Receipt dialog",
  component: MissionReceiptDialogView,
  argTypes: { open: { control: false } },
  args: {
    open: true,
    onOpenChange: fn(),
    children: (
      <ReceiptView
        image="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='352' height='480'%3E%3Crect width='352' height='480' fill='%23fdfcf7'/%3E%3C/svg%3E"
        width={352}
        hideNames={false}
        onHideNamesChange={hideNames}
        onSave={save}
        onCopy={copy}
      >
        {text}
      </ReceiptView>
    ),
  },
} satisfies Meta<typeof MissionReceiptDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async () => {
    await expect(await screen.findByRole("region", { name: "Receipt" })).toHaveTextContent(
      "Served by Dev",
    );

    await userEvent.click(screen.getByRole("button", { name: "Copy image" }));
    await expect(copy).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Save image" }));
    await expect(save).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("switch", { name: "Hide names" }));
    await expect(hideNames).toHaveBeenCalledOnce();
  },
};

export const Drawing: Story = {
  args: {
    children: (
      <ReceiptView width={352} hideNames={false} onHideNamesChange={fn()}>
        {text}
      </ReceiptView>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Copy image" })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: {
    children: (
      <ReceiptView width={352} failed hideNames={false} onHideNamesChange={fn()}>
        {text}
      </ReceiptView>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't draw the receipt.");
  },
};
