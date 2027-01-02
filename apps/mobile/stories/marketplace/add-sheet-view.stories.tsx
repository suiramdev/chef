import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  ConnectorSheetView,
  PluginSheetView,
  SkillSheetView,
} from "../../src/marketplace/add-sheet-view";

const addPlugin = fn();
const kind = fn();

const meta = {
  title: "Marketplace/Add sheet",
  component: SkillSheetView,
  args: {
    kind: "source",
    text: "",
    name: "",
    description: "",
    descriptionLimit: 1024,
    content: "",
    disabled: true,
    onKind: fn(),
    onText: fn(),
    onName: fn(),
    onDescription: fn(),
    onContent: fn(),
    onSave: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof SkillSheetView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const SkillFromSource: Story = {
  play: async ({ args, userEvent }) => {
    await userEvent.click(await screen.findByText("Write"));
    await expect(args.onKind).toHaveBeenCalledWith("write");
    await expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  },
};

export const SkillWithoutNpx: Story = { args: { text: "vercel/skills", missingNpx: true } };

export const SkillFromFolder: Story = {
  args: { kind: "folder", text: "~/skills/release-notes", disabled: false },
};

export const WriteSkill: Story = { args: { kind: "write" } };

export const EditSkill: Story = {
  args: {
    editing: "write-release-notes",
    kind: "write",
    name: "write-release-notes",
    description: "When a release needs notes for its users",
    content: "Read the merged pull requests, then say what changed.",
    disabled: false,
  },
  play: async ({ args, userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    await expect(args.onSave).toHaveBeenCalled();
    await expect(screen.queryByLabelText("Name")).toBeNull();
  },
};

export const Plugin: Story = {
  render: () => (
    <PluginSheetView
      source="npm:chef-web-search"
      startsAtOnce
      onSource={fn()}
      onAdd={addPlugin}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Add" }));
    await expect(addPlugin).toHaveBeenCalled();
  },
};

export const AddingPlugin: Story = {
  render: () => (
    <PluginSheetView
      source="npm:chef-web-search"
      busy
      onSource={fn()}
      onAdd={fn()}
      onClose={fn()}
    />
  ),
};

export const ConnectorAddress: Story = {
  render: () => (
    <ConnectorSheetView
      kind="http"
      name="linear"
      description="Reads and updates issues"
      address="https://mcp.linear.app/mcp"
      args=""
      secretName="Authorization"
      secret=""
      onKind={kind}
      onName={fn()}
      onDescription={fn()}
      onAddress={fn()}
      onArgs={fn()}
      onSecretName={fn()}
      onSecret={fn()}
      onAdd={fn()}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await expect(await screen.findByLabelText("Value")).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByText("Command"));
    await expect(kind).toHaveBeenCalledWith("stdio");
  },
};

export const ConnectorCommand: Story = {
  render: () => (
    <ConnectorSheetView
      kind="stdio"
      name="files"
      description=""
      address="npx"
      args={"-y\n@modelcontextprotocol/server-filesystem"}
      secretName=""
      secret=""
      onKind={fn()}
      onName={fn()}
      onDescription={fn()}
      onAddress={fn()}
      onArgs={fn()}
      onSecretName={fn()}
      onSecret={fn()}
      onAdd={fn()}
      onClose={fn()}
    />
  ),
};
