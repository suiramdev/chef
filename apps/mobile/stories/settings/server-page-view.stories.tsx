import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn } from "storybook/test";

import { ServerPageView } from "../../src/settings/server-page-view";
import { Group, Row } from "../../src/ui/list";

const meta = {
  title: "Settings/Server page",
  component: ServerPageView,
  args: {
    title: "Providers",
    server: "Studio",
    state: "editable",
    scope: "admin",
    onChooseServer: fn(),
    children: (
      <Group>
        <Row title="Anthropic" detail="2 accounts" trail="forward" onPress={fn()} />
        <Row title="OpenAI" detail="1 account" trail="forward" onPress={fn()} />
      </Group>
    ),
  },
} satisfies Meta<typeof ServerPageView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Editable: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("On Studio"));
    await expect(args.onChooseServer).toHaveBeenCalled();
  },
};

export const Offline: Story = { args: { state: "offline" } };

export const NeedsAdmin: Story = { args: { state: "read-only" } };

export const NeedsOperate: Story = { args: { state: "read-only", scope: "operate" } };

export const Unreachable: Story = {
  args: { state: "unreachable" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Can’t reach Studio")).toBeVisible();
    await expect(canvas.queryByText("Anthropic")).toBeNull();
  },
};

export const Unpaired: Story = {
  args: { state: "unpaired", server: undefined, onChooseServer: undefined },
};
