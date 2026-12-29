import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  ServerOption,
  ServerSelectView,
} from "../../../../src/renderer/pages/home/ui/ServerSelectView";

const meta = {
  title: "Home/Server select",
  component: ServerSelectView,
  args: {
    value: "local",
    name: "This computer",
    disabled: false,
    onValueChange: fn(),
    children: (
      <>
        <ServerOption local value="local" name="This computer" status="Connected" />
        <ServerOption value="studio" name="Studio Mac" status="Connected" />
        <ServerOption value="attic" name="Attic server" status="Offline" disabled />
      </>
    ),
  },
} satisfies Meta<typeof ServerSelectView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ThisComputer: Story = {
  play: async ({ canvas, args }) => {
    const trigger = canvas.getByRole("combobox", { name: "Server" });

    await expect(trigger).toHaveTextContent("This computer");
    await userEvent.click(trigger);

    await expect(await screen.findByRole("option", { name: /Attic server/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await userEvent.click(screen.getByRole("option", { name: /Studio Mac/ }));
    await expect(args.onValueChange).toHaveBeenCalledWith("studio");
  },
};

export const OtherServer: Story = { args: { value: "studio", name: "Studio Mac" } };

export const Disabled: Story = { args: { disabled: true } };
