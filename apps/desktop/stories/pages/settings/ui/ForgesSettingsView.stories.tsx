import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  CliVersionBadge,
  ForgeHostList,
  ForgeHostRow,
  ForgeHostsNotice,
  ForgeHostsView,
  ForgeNotFound,
  ForgeRow,
  ForgeSettingsView,
  GitTool,
  RefreshSourceControl,
  SourceControlSettingsView,
  ToolsNotice,
  UnavailableCli,
} from "../../../../src/renderer/pages/settings/ui/ForgesSettingsView";

const refresh = fn();
const showHost = fn();
const actions = <RefreshSourceControl checking={false} onRefresh={refresh} />;

const forges = (
  <>
    <ForgeRow
      forge="github"
      label="GitHub"
      summary="1 host signed in"
      badge={<CliVersionBadge cli="gh" release="2.62.0" version="gh version 2.62.0" />}
    />
    <ForgeRow forge="gitlab" label="GitLab" summary="Not signed in" badge={null} />
  </>
);

const meta = {
  title: "Settings/Source control settings",
  component: SourceControlSettingsView,
  args: {
    signedIn: 1,
    actions,
    git: <GitTool status="installed" version="git version 2.47.0" />,
    children: forges,
  },
} satisfies Meta<typeof SourceControlSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Overview: Story = {
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Refresh source control" }));
    await expect(refresh).toHaveBeenCalledOnce();
  },
};

export const LookingForTools: Story = {
  args: {
    actions: <RefreshSourceControl checking onRefresh={fn()} />,
    notice: <ToolsNotice loading error={undefined} />,
    git: undefined,
  },
};

export const GitMissing: Story = {
  args: { git: <GitTool status="missing" version={undefined} /> },
};

export const GitBroken: Story = {
  args: {
    notice: <ToolsNotice loading={false} error="The local service didn’t answer." />,
    git: <GitTool status="error" version={undefined} />,
  },
};

export const SignedInHosts: Story = {
  render: () => (
    <ForgeSettingsView forge="github" label="GitHub" cli="gh" actions={actions}>
      <ForgeHostsView
        badge={<CliVersionBadge cli="gh" release={undefined} version="gh development build" />}
      >
        <ForgeHostList title="GitHub">
          <ForgeHostRow
            forge="github"
            hostname="github.com"
            login="sam"
            signInCommand="gh auth login"
            enabled
            onEnabledChange={showHost}
          />
          <ForgeHostRow
            forge="github"
            hostname="git.example.com"
            login={null}
            signInCommand="gh auth login --hostname git.example.com"
            enabled={false}
            onEnabledChange={fn()}
          />
        </ForgeHostList>
      </ForgeHostsView>
    </ForgeSettingsView>
  ),
  play: async ({ canvas }) => {
    await userEvent.click(
      canvas.getByRole("switch", { name: "Show github.com in the repository picker" }),
    );

    await expect(showHost).toHaveBeenCalledWith(false);
  },
};

export const HostStates: Story = {
  render: () => (
    <ForgeSettingsView forge="gitlab" label="GitLab" cli="glab" actions={actions}>
      <ForgeHostsView>
        <ForgeHostsNotice
          state="checking"
          title="GitLab"
          cli="glab"
          signInCommand="glab auth login"
        />
        <ForgeHostsNotice
          state="missing"
          title="GitLab"
          cli="glab"
          signInCommand="glab auth login"
        />
        <ForgeHostsNotice
          state="failed"
          title="GitLab"
          cli="glab"
          signInCommand="glab auth login"
        />
        <ForgeHostsNotice
          state="signed-out"
          title="GitLab"
          cli="glab"
          signInCommand="glab auth login"
        />
      </ForgeHostsView>
    </ForgeSettingsView>
  ),
};

export const UnavailableTools: Story = {
  render: () => (
    <ForgeSettingsView forge="gitea" label="Gitea / Codeberg" cli="tea" actions={actions}>
      <ForgeHostsView>
        <UnavailableCli status="missing" title="Gitea" cli="tea" signInCommand="tea login add" />
        <UnavailableCli status="error" title="Forgejo" cli="fj" signInCommand="fj auth login" />
      </ForgeHostsView>
    </ForgeSettingsView>
  ),
};

export const NotFound: Story = { render: () => <ForgeNotFound /> };
