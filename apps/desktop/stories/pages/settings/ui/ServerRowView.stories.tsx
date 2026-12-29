import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { ServerRowView } from "../../../../src/renderer/pages/settings/ui/ServerRowView";
import { SettingsCard } from "../../../../src/renderer/pages/settings/ui/SettingsLayout";

const meta = {
  title: "Settings/Server row",
  component: ServerRowView,
  decorators: [
    (Story) => (
      <div className="w-2xl">
        <SettingsCard render={<ul aria-label="Servers" />}>
          <Story />
        </SettingsCard>
      </div>
    ),
  ],
  args: {
    name: "Studio",
    editableName: "Studio",
    local: false,
    tone: "online",
    details: ["Connected", "Linux", "4 missions"],
    fix: null,
    enabled: true,
    hasAddress: true,
    working: false,
    rename: async () => {},
    remove: async () => {},
    onRetry: fn(),
    onPairAgain: fn(),
    onEnabledChange: fn(),
    onCopyAddress: fn(),
  },
} satisfies Meta<typeof ServerRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Studio" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Copy address" }));
    await expect(args.onCopyAddress).toHaveBeenCalledOnce();
  },
};

export const ThisComputer: Story = {
  args: { name: "MacBook Pro", local: true, details: ["Connected", "2 missions"] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("This computer")).toBeVisible();
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const Unreachable: Story = {
  args: {
    tone: "offline",
    details: ["Offline", "Chef connects again when it's back"],
    fix: "retry",
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again to connect to Studio" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

export const Retrying: Story = {
  args: {
    tone: "offline",
    details: ["Offline", "Chef connects again when it's back"],
    fix: "retry",
    working: true,
  },
};

export const AccessRemoved: Story = {
  args: { tone: "blocked", details: ["No access"], fix: "pair" },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Pair Studio again" }));
    await expect(args.onPairAgain).toHaveBeenCalledOnce();
  },
};

export const NeedsUpdate: Story = {
  args: {
    tone: "blocked",
    details: ["Can't connect", "It runs a newer version than this app"],
    fix: "update",
  },
};

export const TurnedOff: Story = {
  args: {
    tone: "offline",
    details: ["Turned off", "Still paired"],
    fix: "turn-on",
    enabled: false,
  },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Turn on Studio" }));
    await expect(args.onEnabledChange).toHaveBeenCalledWith(true);
  },
};

export const Renaming: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Studio" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    await waitFor(() =>
      expect(canvas.getByRole("textbox", { name: "Name for Studio" })).toHaveFocus(),
    );
  },
};

export const Removing: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Studio" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove server…" }));
    await waitFor(() =>
      expect(screen.getByRole("alertdialog", { name: "Remove Studio?" })).toBeVisible(),
    );
  },
};
