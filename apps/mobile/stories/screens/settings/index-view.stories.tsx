import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AppearanceSheet,
  MachineNameSheet,
  ServerSettingsView,
  SettingsView,
} from "../../../src/screens/settings/index-view";

const openModels = fn();
const pickAppearance = fn();
const saveName = fn();

const meta = {
  title: "Screens/Settings",
  component: SettingsView,
  args: {
    appearance: "system",
    notifies: true,
    servers: 2,
    onAppearance: fn(),
    onNotifications: fn(),
    onServers: fn(),
    server: (
      <ServerSettingsView
        server="Studio"
        projects={4}
        machine="Studio"
        editable
        onChange={fn()}
        onProjects={fn()}
        onModels={openModels}
        onBehavior={fn()}
        onRephrase={fn()}
        onSourceControl={fn()}
        onDevices={fn()}
        onName={fn()}
      />
    ),
  },
} satisfies Meta<typeof SettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const WithServer: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Appearance/ }));
    await expect(args.onAppearance).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Models and accounts" }));
    await expect(openModels).toHaveBeenCalled();
  },
};

export const NoServer: Story = {
  args: { appearance: "dark", notifies: false, servers: 0, server: null },
};

export const ReadOnlyServer: Story = {
  args: {
    servers: 1,
    server: (
      <ServerSettingsView
        server="Studio"
        projects={0}
        editable={false}
        onProjects={fn()}
        onModels={fn()}
        onBehavior={fn()}
        onRephrase={fn()}
        onSourceControl={fn()}
        onDevices={fn()}
      />
    ),
  },
};

export const ChoosingAppearance: Story = {
  args: {
    sheets: <AppearanceSheet open value="light" onClose={fn()} onPick={pickAppearance} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Dark" }));
    await expect(pickAppearance).toHaveBeenCalledWith("dark");
  },
};

export const RenamingComputer: Story = {
  args: {
    sheets: <MachineNameSheet open name="Studio" onName={fn()} onClose={fn()} onSave={saveName} />,
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(saveName).toHaveBeenCalled();
  },
};

export const EmptyName: Story = {
  args: {
    sheets: <MachineNameSheet open name="" onName={fn()} onClose={fn()} onSave={fn()} />,
  },
};
