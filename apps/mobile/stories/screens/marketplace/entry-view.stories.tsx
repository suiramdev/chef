import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AgentEntryView,
  ConnectorEntryView,
  ConnectorServerView,
  EntryHeadView,
  EntryIconView,
  EntryLogoView,
  EntryNoticeView,
  EntryStatusView,
  InstallAgentView,
  InstallPluginView,
  MissingEntryView,
  OwnSkillView,
  PluginEntryView,
  RemoveEntryView,
  SkillEntryView,
  SkillFileView,
  UpdateSheetView,
} from "../../../src/screens/marketplace/entry-view";
import { SwitchRow } from "../../../src/settings/parts";
import { AvatarView } from "../../../src/ui/avatar-view";
import { Button } from "../../../src/ui/controls";
import { Row } from "../../../src/ui/list";

const installAgent = fn();
const update = fn();
const keep = fn();
const remove = fn();
const openFile = fn();
const signIn = fn();
const signOut = fn();
const toggle = fn();

const logo =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='56'%3E%3Ccircle cx='28' cy='28' r='28' fill='teal'/%3E%3C/svg%3E";

const meta = {
  title: "Screens/Marketplace/Entry",
  component: AgentEntryView,
  args: {
    head: (
      <EntryHeadView
        media={<AvatarView avatar="fox" size={92} />}
        title="Bug Fixer"
        detail="Finds out why it breaks"
      >
        <Button label="Install" onPress={installAgent} />
      </EntryHeadView>
    ),
    about: "Reproduces a bug, then fixes its **cause**.",
    version: "1.2.0",
    author: "Chef",
    skills: "diagnosing-bugs",
    instructions: "Write a failing test before the fix.",
  },
} satisfies Meta<typeof AgentEntryView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Agent: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Install" }));
    await expect(installAgent).toHaveBeenCalled();
    await expect(canvas.queryByRole("button", { name: "Remove" })).toBeNull();
  },
};

export const InstalledAgent: Story = {
  args: {
    skills: "",
    notice: (
      <EntryNoticeView
        icon="upgrade"
        title="1.3.0 is available"
        detail="You have 1.2.0."
        action="Update"
        onAction={update}
      />
    ),
    onEdit: fn(),
    onRemove: fn(),
  },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Update" }));
    await expect(update).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await expect(args.onEdit).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await expect(args.onRemove).toHaveBeenCalled();
  },
};

export const InstallingAgent: Story = {
  render: () => (
    <InstallAgentView
      open
      agent="Bug Fixer"
      name="Bug Fixer"
      taken={false}
      alsoAdds="diagnosing-bugs"
      onName={fn()}
      onInstall={installAgent}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    await expect(installAgent).toHaveBeenCalled();
  },
};

export const AgentNameTaken: Story = {
  render: () => (
    <InstallAgentView
      open
      agent="Bug Fixer"
      name="Dev"
      taken
      onName={fn()}
      onInstall={fn()}
      onClose={fn()}
    />
  ),
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Install" })).toBeDisabled();
  },
};

export const UpdateOverChanges: Story = {
  render: () => (
    <UpdateSheetView
      open
      version="1.3.0"
      edited="its instructions"
      agent
      onKeep={keep}
      onReplace={fn()}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: /Keep my changes/ }));
    await expect(keep).toHaveBeenCalled();
  },
};

export const Removing: Story = {
  render: () => (
    <RemoveEntryView
      open
      title="Remove Bug Fixer?"
      detail="Its chat with you is deleted too. Its replies stay in your missions."
      busy={false}
      onClose={fn()}
      onRemove={remove}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const Skill: Story = {
  render: () => (
    <SkillEntryView
      head={
        <EntryHeadView
          media={<EntryIconView icon="skill" />}
          title="diagnosing-bugs"
          detail="A loop for hard bugs."
        />
      }
      about="Builds a check that fails, then finds the cause."
      version="2.0.0"
      author="Chef"
      license="MIT"
      usedBy="Bug Fixer"
      source="https://github.com/suiramdev/chef"
      contents="Files"
      count={2}
      toggle={<SwitchRow title="Use this skill" value onChange={fn()} />}
      onSource={fn()}
      onRemove={fn()}
    >
      <Row icon="file" title="SKILL.md" trail="forward" onPress={openFile} />
      <Row icon="file" title="scripts/loop.sh" trail="forward" onPress={fn()} />
    </SkillEntryView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "SKILL.md" }));
    await expect(openFile).toHaveBeenCalled();
  },
};

export const SkillFile: Story = {
  render: () => (
    <SkillFileView
      path="SKILL.md"
      text="Start with a check that fails."
      onRetry={fn()}
      onClose={fn()}
    />
  ),
};

export const SkillFileLoading: Story = {
  render: () => <SkillFileView path="SKILL.md" onRetry={fn()} onClose={fn()} />,
};

export const SkillFileFailed: Story = {
  render: () => (
    <SkillFileView path="SKILL.md" error="Studio didn’t answer." onRetry={fn()} onClose={fn()} />
  ),
};

export const OwnSkill: Story = {
  render: () => (
    <OwnSkillView
      head={
        <EntryHeadView
          media={<EntryIconView icon="skill" />}
          title="write-release-notes"
          detail="When a release needs notes for its users"
        />
      }
      toggle={<SwitchRow title="Use this skill" value onChange={fn()} />}
      folder="~/.chef/skills/write-release-notes"
      instructions="Read the merged pull requests."
      origin="mine"
      onEdit={fn()}
      onUpdate={fn()}
      onRemove={remove}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const SharedSkill: Story = {
  render: () => (
    <OwnSkillView
      head={<EntryHeadView media={<EntryIconView icon="skill" />} title="react-rules" />}
      toggle={<SwitchRow title="Use this skill" value={false} onChange={fn()} />}
      folder="~/.chef/skills/react-rules"
      project="chef"
      origin="shared"
      onUpdate={update}
      onRemove={fn()}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Update from skills.sh" }));
    await expect(update).toHaveBeenCalled();
  },
};

export const Connector: Story = {
  render: () => (
    <ConnectorEntryView
      head={
        <EntryHeadView
          media={<EntryLogoView source={logo} />}
          title="Linear"
          detail="Reads and updates issues."
        >
          <Button label="Connect" onPress={fn()} />
        </EntryHeadView>
      }
      setup="You sign in with your Linear account."
      about="Agents can read, create and close issues."
      author="Linear"
      address="https://mcp.linear.app/mcp"
    />
  ),
};

export const ConnectedConnector: Story = {
  render: () => (
    <ConnectorEntryView
      head={<EntryHeadView media={<EntryIconView icon="tool" />} title="Linear" />}
      about="Agents can read, create and close issues."
      author="Linear"
    >
      <ConnectorServerView
        toggle={<SwitchRow title="Use this connector" value onChange={toggle} />}
        status="Connected"
        address="https://mcp.linear.app/mcp"
        toolCount={2}
        tools={
          <>
            <Row title="list_issues" />
            <Row title="create_issue" />
          </>
        }
        onSignOut={signOut}
        onRemove={fn()}
      />
    </ConnectorEntryView>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Use this connector" }));
    await expect(toggle).toHaveBeenCalledWith(false);
    await userEvent.click(canvas.getByRole("button", { name: "Sign out" }));
    await expect(signOut).toHaveBeenCalled();
  },
};

export const ConnectorNotices: Story = {
  render: () => (
    <ConnectorServerView
      notices={
        <>
          <EntryNoticeView
            tone="bad"
            icon="warning"
            title="Couldn’t connect"
            detail="The address didn’t answer."
            action="Retry"
            secondary
            onAction={fn()}
          />
          <EntryNoticeView
            tone="warn"
            icon="lock"
            title="Sign in to use it"
            detail="If the last page doesn’t load on this phone, sign in from Chef on Studio."
            action="Sign in"
            onAction={signIn}
          />
        </>
      }
      toggle={<SwitchRow title="Use this connector" value disabled onChange={fn()} />}
      status="Needs sign-in"
      address="https://mcp.linear.app/mcp"
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(signIn).toHaveBeenCalled();
  },
};

export const Plugin: Story = {
  render: () => (
    <PluginEntryView
      head={
        <EntryHeadView
          media={<EntryIconView icon="artifact" />}
          title="Web search"
          detail="Lets agents search the web."
        />
      }
      notices={
        <EntryNoticeView
          tone="bad"
          icon="warning"
          title="It doesn’t work on Studio"
          detail="It needs a newer version of Chef."
        />
      }
      about="Adds one tool to every agent."
      toggles={
        <SwitchRow
          title="Use this plug-in"
          detail="Applies to Studio at once"
          value
          onChange={fn()}
        />
      }
      source="npm:pi-web-search"
      version="0.4.1"
      parts={<Row title="Server" value="Running" />}
      access="It runs with full access on the server."
      onRemove={remove}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove" }));
    await expect(remove).toHaveBeenCalled();
  },
};

export const BundledPlugin: Story = {
  render: () => (
    <PluginEntryView
      head={<EntryHeadView media={<EntryIconView icon="artifact" />} title="Claude bridge" />}
      toggles={<SwitchRow title="Use this plug-in" value={false} onChange={fn()} />}
      access="It runs with full access on the server."
    />
  ),
};

export const InstallingPlugin: Story = {
  render: () => (
    <InstallPluginView
      open
      title="Web search"
      detail="Installing it turns it on at once. Install only plug-ins you trust."
      onInstall={update}
      onClose={fn()}
    />
  ),
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Install" }));
    await expect(update).toHaveBeenCalled();
  },
};

export const Loading: Story = { render: () => <EntryStatusView onRetry={fn()} /> };

export const Failed: Story = {
  render: () => <EntryStatusView error="Studio didn’t answer." onRetry={fn()} />,
};

export const MissingAgent: Story = { render: () => <MissingEntryView kind="agent" /> };

export const MissingPlugin: Story = { render: () => <MissingEntryView kind="plugin" /> };
