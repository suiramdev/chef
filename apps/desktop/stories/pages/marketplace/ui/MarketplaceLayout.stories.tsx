import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Link } from "@tanstack/react-router";
import { expect, fn, userEvent } from "storybook/test";

import {
  BackLabel,
  ConnectorIcon,
  DetailPage,
  DetailSection,
  EntryAction,
  EntryAvatar,
  EntryRow,
  EntrySection,
  EntrySwitch,
  Fact,
  InstallEntryButton,
  LoadFailed,
  LoadingEntries,
  NothingInstalled,
  SkillEntryIcon,
  UpdateNotice,
  UpdateNotices,
  VersionFacts,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";

const install = fn();

const update = fn();

const toggle = fn();

const retry = fn();

const meta = {
  title: "Marketplace/Page layout",
  component: EntrySection,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "Agents",
    count: 4,
    children: (
      <>
        <EntryRow
          media={<EntryAvatar avatar="chef" />}
          name="Reviewer"
          description="Finds bugs before you merge."
          link={(label, className) => (
            <Link to="/marketplace/agents" className={className}>
              {label}
            </Link>
          )}
        >
          <EntryAction
            name="Reviewer"
            installed={false}
            update={false}
            busy={false}
            onInstall={install}
            onUpdate={fn()}
          />
        </EntryRow>
        <EntryRow
          media={<EntryAvatar avatar="toque-fba634-crown" />}
          name="Writer"
          description="Keeps the docs short."
        >
          <EntryAction
            name="Writer"
            installed
            update
            busy={false}
            onInstall={fn()}
            onUpdate={update}
          />
        </EntryRow>
        <EntryRow
          media={<SkillEntryIcon kind="pack" />}
          name="clear-writing"
          description="Plain, short text for people."
        >
          <EntryAction
            name="clear-writing"
            installed
            update={false}
            busy={false}
            onInstall={fn()}
            onUpdate={fn()}
          />
        </EntryRow>
        <EntryRow
          media={<SkillEntryIcon kind="skill" category="coding" />}
          name="code-review"
          description="Reviews a change for bugs and missing tests."
        >
          <EntryAction
            name="code-review"
            installed={false}
            update={false}
            busy
            onInstall={fn()}
            onUpdate={fn()}
          />
        </EntryRow>
      </>
    ),
  },
} satisfies Meta<typeof EntrySection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Grid: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Agents" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Install Reviewer" }));
    await expect(install).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Update Writer" }));
    await expect(update).toHaveBeenCalledOnce();
    await expect(canvas.getByRole("button", { name: "Install code-review" })).toBeDisabled();
  },
};

export const List: Story = {
  args: {
    title: "Added by you",
    description: "Only on this computer.",
    count: undefined,
    layout: "list",
    action: (
      <Button variant="ghost" size="sm">
        See all
      </Button>
    ),
    children: (
      <>
        <EntryRow
          layout="list"
          media={<ConnectorIcon logo="/assets/chef.png" />}
          name="Chef tools"
          badges={<Badge variant="outline">HTTP</Badge>}
          description="https://example.com/mcp"
          details="Connected · 3 tools"
        >
          <EntrySwitch name="Chef tools" enabled busy={false} onToggle={toggle} />
        </EntryRow>
        <EntryRow
          layout="list"
          media={<ConnectorIcon logo={undefined} />}
          name="github"
          description="Issues and pull requests"
        >
          <EntrySwitch name="github" enabled={false} busy onToggle={fn()} />
        </EntryRow>
      </>
    ),
  },
  play: async ({ canvas }) => {
    const enabled = canvas.getByRole("switch", { name: "Enable Chef tools" });

    await expect(enabled).toBeChecked();
    await userEvent.click(enabled);
    await expect(toggle).toHaveBeenCalledOnce();
  },
};

export const Details: Story = {
  render: () => (
    <DetailPage
      back={
        <Link to="/marketplace/skills">
          <BackLabel>Skills</BackLabel>
        </Link>
      }
      media={<SkillEntryIcon kind="skill" category="coding" large />}
      name="code-review"
      badges={<Badge variant="outline">Edited</Badge>}
      summary="Reviews a change for bugs and missing tests."
      actions={<InstallEntryButton installing={false} onInstall={fn()} />}
      notice={
        <UpdateNotice
          title="code-review 1.2.0 is available"
          action={
            <Button variant="outline" size="sm">
              Update
            </Button>
          }
        >
          You have 1.1.0.
        </UpdateNotice>
      }
      facts={
        <>
          <Fact label="Category">Coding</Fact>
          <VersionFacts installed="1.1.0" latest="1.2.0" />
        </>
      }
    >
      <DetailSection title="What it does">
        <p className="text-body">Reads the diff, then lists what could break.</p>
      </DetailSection>
    </DetailPage>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Skills" })).toBeVisible();
    await expect(canvas.getByText("Installed")).toBeVisible();
    await expect(canvas.getByText("Latest")).toBeVisible();
  },
};

export const Installing: Story = {
  render: () => <InstallEntryButton installing onInstall={fn()} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Install" })).toBeDisabled();
  },
};

export const Loading: Story = { render: () => <LoadingEntries /> };

export const CouldNotLoad: Story = {
  render: () => (
    <LoadFailed
      title="Couldn’t load the Marketplace"
      message="Chef couldn’t reach the server."
      retry={retry}
    />
  ),
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const NoneInstalled: Story = {
  render: () => (
    <>
      <UpdateNotices>{null}</UpdateNotices>
      <NothingInstalled>No agents yet. Install one from Browse, or make your own.</NothingInstalled>
    </>
  ),
};
