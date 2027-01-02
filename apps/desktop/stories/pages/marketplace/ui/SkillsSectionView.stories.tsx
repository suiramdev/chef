import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  EntrySection,
  EntrySwitch,
} from "../../../../src/renderer/pages/marketplace/ui/MarketplaceLayout";
import {
  AddSkillMenuView,
  BuiltInSkillView,
  FoundSkillView,
  InstalledEntryMenuView,
  InstalledEntryView,
  OwnSkillView,
  PackBannerView,
  SkillsCliMissing,
  SkillsUpdateView,
  UpdateAllButton,
} from "../../../../src/renderer/pages/marketplace/ui/SkillsSectionView";

const act = fn();
const remove = fn();

const enabledSwitch = <EntrySwitch name="review-pr" enabled busy={false} onToggle={act} />;

const meta = {
  title: "Marketplace/Skills section",
  component: OwnSkillView,
  parameters: { layout: "padded" },
  args: {
    name: "review-pr",
    description: "Reviews a pull request for correctness and style.",
    origin: undefined,
    cliMissing: false,
    updating: false,
    onUpdate: fn(),
    onEdit: fn(),
    onRemove: fn(),
    children: enabledSwitch,
  },
  render: (args) => (
    <EntrySection title="Added by you" layout="list">
      <OwnSkillView {...args} />
    </EntrySection>
  ),
} satisfies Meta<typeof OwnSkillView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Local: Story = {
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Edit review-pr" }));
    await expect(args.onEdit).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More actions for review-pr" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete…" }));
    await expect(args.onRemove).toHaveBeenCalledOnce();
  },
};

export const FromSkillsSh: Story = {
  args: { origin: "vercel-labs/agent-skills" },
  render: (args) => (
    <EntrySection
      title="Added by you"
      layout="list"
      action={<UpdateAllButton disabled={false} updating={false} onUpdate={act} />}
    >
      <OwnSkillView {...args} />
    </EntrySection>
  ),
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Update review-pr" }));
    await expect(args.onUpdate).toHaveBeenCalledOnce();
  },
};

export const Updating: Story = {
  args: { origin: "vercel-labs/agent-skills", updating: true },
  render: (args) => (
    <EntrySection
      title="Added by you"
      layout="list"
      action={<UpdateAllButton disabled={false} updating onUpdate={act} />}
    >
      <OwnSkillView {...args} />
    </EntrySection>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Update review-pr" })).toBeDisabled();
  },
};

export const WithoutNode: Story = {
  args: { origin: "vercel-labs/agent-skills", cliMissing: true, description: "" },
  render: (args) => (
    <div className="flex flex-col gap-6">
      <SkillsCliMissing />
      <EntrySection
        title="Added by you"
        layout="list"
        action={<UpdateAllButton disabled updating={false} onUpdate={act} />}
      >
        <OwnSkillView {...args} />
      </EntrySection>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No description")).toBeVisible();

    await expect(canvas.getByRole("button", { name: "More actions for review-pr" })).toBeDisabled();
  },
};

export const FromMarketplace: Story = {
  render: () => (
    <EntrySection title="From the Marketplace" layout="list">
      <InstalledEntryView
        slug="chef-essentials"
        kind="pack"
        category={undefined}
        edited
        outdated
        retired={false}
        description="Planning, writing less code and checking the work. · Used by Reviewer"
        listed
      >
        <InstalledEntryMenuView
          slug="chef-essentials"
          folderLabel="Show in Finder"
          onShowFolder={act}
          onRemove={remove}
        />
      </InstalledEntryView>
      <InstalledEntryView
        slug="write-changelog"
        kind="skill"
        category="writing"
        edited={false}
        outdated={false}
        retired
        description="Writes a changelog from merged pull requests."
        listed={false}
      >
        <InstalledEntryMenuView
          slug="write-changelog"
          folderLabel="Show in Finder"
          onRemove={remove}
        />
      </InstalledEntryView>
    </EntrySection>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "chef-essentials" })).toHaveAttribute(
      "href",
      "/marketplace/skills/chef-essentials",
    );

    await expect(canvas.queryByRole("link", { name: "write-changelog" })).toBeNull();

    await userEvent.click(canvas.getByRole("button", { name: "More actions for chef-essentials" }));

    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove…" }));
    await expect(remove).toHaveBeenCalledOnce();
  },
};

export const FoundOnDisk: Story = {
  render: () => (
    <div className="flex flex-col gap-6">
      <EntrySection title="From your projects" layout="list">
        <FoundSkillView
          name="release"
          project="Website"
          description="Publishes a release."
          directory="~/code/website/.agents/skills/release"
        >
          <EntrySwitch name="release" enabled busy={false} onToggle={act} />
        </FoundSkillView>
      </EntrySection>
      <EntrySection title="From your home folder" layout="list">
        <FoundSkillView
          name="notes"
          project={undefined}
          description=""
          directory="~/.claude/skills/notes"
        >
          <EntrySwitch name="notes" enabled={false} busy={false} onToggle={act} />
        </FoundSkillView>
      </EntrySection>
      <EntrySection title="Built into Chef" layout="list">
        <BuiltInSkillView name="manage-agents" description="Creates and edits Chef agents.">
          <EntrySwitch name="manage-agents" enabled busy={false} onToggle={act} />
        </BuiltInSkillView>
      </EntrySection>
    </div>
  ),
};

export const PackBanner: Story = {
  render: () => <PackBannerView slug="chef-essentials" skills={12} />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "chef-essentials" })).toHaveTextContent(
      "12 skills for planning",
    );
  },
};

export const Updates: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <SkillsUpdateView
        slug="chef-essentials"
        version="2.1.0"
        installedVersion="2.0.0"
        edited={false}
        packSkills={12}
        busy={false}
        onUpdate={act}
      />
      <SkillsUpdateView
        slug="review-pr"
        version="1.3.0"
        installedVersion="1.2.0"
        edited
        packSkills={undefined}
        busy={false}
        onUpdate={act}
      />
      <SkillsUpdateView
        slug="write-changelog"
        version="1.1.0"
        installedVersion="1.0.0"
        edited={false}
        packSkills={undefined}
        busy
        onUpdate={act}
      />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Review update" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Update", busy: true })).toBeDisabled();
  },
};

export const AddMenu: Story = {
  render: () => <AddSkillMenuView skillsCli={false} onAdd={act} />,
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add skill" }));

    await expect(
      await screen.findByRole("menuitem", { name: "From skills.sh or Git" }),
    ).toHaveAttribute("aria-disabled", "true");

    await userEvent.click(screen.getByRole("menuitem", { name: "Write a skill" }));
    await expect(act).toHaveBeenCalledWith("write");
  },
};
