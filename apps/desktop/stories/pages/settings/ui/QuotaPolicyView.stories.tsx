import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { QuotaPolicyView } from "../../../../src/renderer/pages/settings/ui/QuotaPolicyView";

const meta = {
  title: "Settings/Quota policy",
  component: QuotaPolicyView,
  args: { switchAccounts: true, switchModels: true, billedLast: false, onChange: fn() },
} satisfies Meta<typeof QuotaPolicyView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(
      canvas.getByRole("switch", { name: "Keep accounts billed per use for last" }),
    );

    await expect(args.onChange).toHaveBeenCalledWith("billedLast", true);
  },
};

export const NeverSwitch: Story = {
  args: { switchAccounts: false, switchModels: false },
};
