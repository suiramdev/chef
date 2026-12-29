import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AgentDetailsView,
  AgentSkillRow,
  AgentSkills,
  InstallAgentButton,
  InstalledAgentActions,
} from "../../../../src/renderer/pages/marketplace/ui/AgentDetailsView";
import {
  AgentMenuView,
  AgentUpdateNoticeView,
} from "../../../../src/renderer/pages/marketplace/ui/AgentsSectionView";

const install = fn();

const instructions =
  "Read the whole change before you comment. Say what breaks, and how to fix it.";

const meta = {
  title: "Marketplace/Agent details",
  component: AgentDetailsView,
  parameters: { layout: "fullscreen" },
  args: {
    avatar: "chef",
    installing: false,
    name: "Reviewer",
    edited: false,
    title: "Code reviewer",
    category: "Coding",
    installedVersion: undefined,
    version: "1.2.0",
    author: "Chef",
    license: "MIT",
    description: "Reads your pull requests and points out bugs and missing tests.",
    ownInstructions: false,
    instructions,
    actions: <InstallAgentButton installing={false} onInstall={install} />,
    children: (
      <AgentSkills installed={false}>
        <AgentSkillRow
          slug="code-review"
          kind="skill"
          category="coding"
          summary="Reviews a change for bugs and missing tests."
          installed={false}
        />
        <AgentSkillRow
          slug="clear-writing"
          kind="pack"
          category="writing"
          summary="Plain, short text for people."
          installed
        />
      </AgentSkills>
    ),
  },
} satisfies Meta<typeof AgentDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotInstalled: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Installed with it" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Install" }));
    await expect(install).toHaveBeenCalledOnce();
  },
};

export const Installing: Story = {
  args: {
    installing: true,
    actions: <InstallAgentButton installing onInstall={fn()} />,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Installing…" })).toBeDisabled();
  },
};

export const InstalledWithUpdate: Story = {
  args: {
    edited: true,
    ownInstructions: true,
    installedVersion: "1.1.0",
    notice: (
      <AgentUpdateNoticeView
        name="Reviewer"
        version="1.2.0"
        installedVersion="1.1.0"
        edited="instructions"
        onUpdate={fn()}
      />
    ),
    actions: (
      <InstalledAgentActions agentId="reviewer">
        <AgentMenuView agentId="reviewer" name="Reviewer" onRemove={fn()} />
      </InstalledAgentActions>
    ),
    children: undefined,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Your instructions" })).toBeVisible();
    await expect(canvas.getByText("Latest")).toBeVisible();
  },
};

export const LongInstructions: Story = {
  args: { instructions: `${instructions}\n`.repeat(12), children: undefined },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show all" }));
    await expect(canvas.getByRole("button", { name: "Show less" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  },
};
