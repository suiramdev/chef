import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import { Button } from "../../src/ui/controls";
import { Row } from "../../src/ui/list";
import { Sheet } from "../../src/ui/sheet";

const meta = {
  title: "UI/Sheet",
  component: Sheet,
  args: {
    open: true,
    title: "Mission",
    onClose: fn(),
    children: (
      <>
        <Row title="Rename" onPress={fn()} />
        <Row title="Archive" onPress={fn()} />
      </>
    ),
  },
} satisfies Meta<typeof Sheet>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, userEvent }) => {
    await expect(await screen.findByRole("heading", { name: "Mission" })).toBeInTheDocument();
    const [scrim] = screen.getAllByRole("button", { name: "Close" });

    if (scrim) await userEvent.click(scrim);
    await expect(args.onClose).toHaveBeenCalled();
  },
};

export const WithFooter: Story = {
  args: { footer: <Button label="Save" onPress={fn()} /> },
};

export const WithoutTitle: Story = { args: { title: undefined } };
