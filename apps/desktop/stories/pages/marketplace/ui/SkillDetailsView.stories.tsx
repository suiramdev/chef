import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  EntrySwitch,
  InstallEntryButton,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import {
  InstalledSkillActions,
  PackSectionTab,
  PackSkillRow,
  PackSkillsView,
  SkillDetailsView,
  SkillFileDialogView,
  SkillFileRow,
  SkillFilesView,
  SkillSource,
} from "../../../../src/renderer/pages/marketplace/ui/SkillDetailsView";
import { InstalledEntryMenuView } from "../../../../src/renderer/pages/marketplace/ui/SkillsSectionView";

const act = fn();
const view = fn();

const files = (
  <SkillFilesView count={2}>
    <SkillFileRow skill="review-pr" file="SKILL.md" onView={view} />
    <SkillFileRow skill="review-pr" file="references/checklist.md" onView={act} />
  </SkillFilesView>
);

const meta = {
  title: "Marketplace/Skill details",
  component: SkillDetailsView,
  parameters: { layout: "fullscreen" },
  args: {
    slug: "review-pr",
    kind: "skill",
    category: "coding",
    categoryLabel: "Coding",
    edited: false,
    summary: "Reviews a pull request for correctness and style.",
    description: "Reads the diff, checks it against the issue and lists what to fix first.",
    installedVersion: undefined,
    version: "1.2.0",
    author: "Chef",
    license: "MIT",
    actions: <InstallEntryButton installing={false} onInstall={act} />,
    children: files,
  },
} satisfies Meta<typeof SkillDetailsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotInstalled: Story = {
  args: {
    source: (
      <SkillSource
        repository="https://github.com/chef/skills"
        commit="4f2a9c81d0"
        path="review-pr"
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "chef/skills at 4f2a9c8" })).toHaveAttribute(
      "href",
      "https://github.com/chef/skills/tree/4f2a9c81d0/review-pr",
    );

    await userEvent.click(canvas.getByRole("button", { name: "View SKILL.md" }));
    await expect(view).toHaveBeenCalledOnce();
  },
};

export const Installed: Story = {
  args: {
    edited: true,
    installedVersion: "1.1.0",
    actions: (
      <InstalledSkillActions upToDate>
        <InstalledEntryMenuView slug="review-pr" folderLabel="Show in Finder" onRemove={act} />
      </InstalledSkillActions>
    ),
  },
};

function PackSkills() {
  const [section, setSection] = useState("Planning");
  const [query, setQuery] = useState("");
  const nothing = query.trim() === "poetry";

  return (
    <PackSkillsView
      pack="chef-pack"
      tabs={
        <>
          <PackSectionTab label="Planning" count={9} />
          <PackSectionTab label="Checking" count={2} />
        </>
      }
      section={section}
      onSectionChange={setSection}
      query={query}
      onQueryChange={setQuery}
      count={nothing ? 0 : section === "Planning" ? 9 : 2}
      more={!nothing && section === "Planning"}
      onShowAll={act}
    >
      <PackSkillRow name="write-plan" description="Turns an idea into steps.">
        <EntrySwitch name="write-plan" enabled busy={false} onToggle={act} />
      </PackSkillRow>
      <PackSkillRow name="review-pr" description="Reviews a pull request." />
    </PackSkillsView>
  );
}

export const Pack: Story = {
  args: {
    slug: "chef-pack",
    kind: "pack",
    summary: "Skills for planning and checking the work.",
    description: "Everything an agent needs to plan, write and check a change.",
    children: <PackSkills />,
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show all 9" }));
    await expect(act).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("tab", { name: /Checking/ }));
    await expect(await canvas.findByRole("heading", { name: "Checking" })).toBeInTheDocument();
    await expect(canvas.queryByRole("button", { name: /Show all/ })).toBeNull();
  },
};

export const NothingInThePack: Story = {
  args: { slug: "chef-pack", kind: "pack", children: <PackSkills /> },
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search this pack" }), "poetry");
    await expect(canvas.getByText("Nothing in this pack matches “poetry”.")).toBeInTheDocument();
  },
};

export const File: Story = {
  render: () => (
    <SkillFileDialogView
      skill="review-pr"
      file="SKILL.md"
      content={"# Review a pull request\n\n1. Read the diff.\n2. List what to fix first."}
      error={undefined}
      onClose={act}
    />
  ),
  play: async () => {
    await expect(await screen.findByText(/List what to fix first/)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await expect(act).toHaveBeenCalledOnce();
  },
};

export const LoadingAFile: Story = {
  render: () => (
    <SkillFileDialogView
      skill="review-pr"
      file="SKILL.md"
      content={undefined}
      error={undefined}
      onClose={act}
    />
  ),
};

export const FileFailed: Story = {
  render: () => (
    <SkillFileDialogView
      skill="review-pr"
      file="SKILL.md"
      content={undefined}
      error="Chef can’t read this file."
      onClose={act}
    />
  ),
};
