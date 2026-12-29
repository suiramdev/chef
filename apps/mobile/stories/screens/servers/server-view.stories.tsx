import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  RemoveServerSheet,
  ServerNameSheet,
  ServerView,
  UnknownServerView,
} from "../../../src/screens/servers/server-view";

const saveName = fn();
const remove = fn();

const meta = {
  title: "Screens/Server",
  component: ServerView,
  args: {
    name: "Studio",
    state: "connected",
    enabled: true,
    address: "studio.local:7420",
    network: "Home network",
    version: "0.9.2",
    scopes: ["read", "operate", "git"],
    onRecover: fn(),
    onEnabled: fn(),
    onName: fn(),
    onSettings: fn(),
    onPair: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof ServerView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Use this server" }));
    await expect(args.onEnabled).toHaveBeenCalledWith(false);
    await userEvent.click(canvas.getByRole("button", { name: "Remove server" }));
    await expect(args.onRemove).toHaveBeenCalled();
  },
};

export const NotAnswering: Story = {
  args: { state: "offline", problem: "The connection timed out.", version: undefined },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(args.onRecover).toHaveBeenCalled();
  },
};

export const OtherVersion: Story = {
  args: { state: "incompatible", problem: "It runs an older version of Chef." },
};

export const LostAccess: Story = {
  args: { state: "revoked", version: undefined, scopes: undefined },
};

export const TurnedOff: Story = {
  args: { state: "idle", enabled: false, version: undefined, scopes: undefined },
};

export const NotPaired: Story = { render: () => <UnknownServerView /> };

export const Renaming: Story = {
  args: {
    sheets: <ServerNameSheet open name="Studio" onName={fn()} onClose={fn()} onSave={saveName} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(saveName).toHaveBeenCalled();
  },
};

export const Removing: Story = {
  args: {
    sheets: <RemoveServerSheet open name="Studio" onClose={fn()} onRemove={remove} />,
  },
  play: async ({ userEvent }) => {
    await screen.findByText("Remove Studio?");
    await userEvent.click(screen.getAllByRole("button", { name: "Remove server" }).at(-1)!);
    await expect(remove).toHaveBeenCalled();
  },
};
