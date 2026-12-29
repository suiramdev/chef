import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AgentMemoryView,
  NoMemory,
} from "../../../../src/renderer/pages/settings/ui/AgentMemoryView";
import {
  AgentNotFound,
  AgentSettingsView,
  ApprovalsSectionView,
  AvailabilitySectionView,
  ConnectorsSectionView,
  InstructionsSectionView,
  ModelSectionView,
  ProfileSectionView,
  SkillsSectionView,
} from "../../../../src/renderer/pages/settings/ui/AgentSettingsView";
import { AgentAvatarBadge } from "../../../../src/renderer/shared/ui/agent-avatar";
import { AvatarPicker } from "../../../../src/renderer/widgets/agent-form/ui/AvatarPicker";
import {
  CheckListItemView,
  CheckListView,
  SkillsError,
} from "../../../../src/renderer/widgets/agent-form/ui/CheckListView";
import { EffortRowView } from "../../../../src/renderer/widgets/agent-form/ui/ModelRowsView";
import { TextInputView } from "../../../../src/renderer/widgets/agent-form/ui/TextInputView";

const alwaysAsk = fn();

const meta = {
  title: "Settings/Agent",
  component: AgentSettingsView,
  decorators: [
    (Story) => (
      <div className="w-3xl">
        <Story />
      </div>
    ),
  ],
  args: {
    agentId: "dev",
    name: "Dev",
    title: "Software developer",
    saveStatus: "Saved",
    avatar: (
      <AgentAvatarBadge avatar="triangle-ff8a00-round" mood="idle" className="size-10 shrink-0" />
    ),
    memory: (
      <AgentMemoryView agentName="Dev">
        <NoMemory agentName="Dev" />
      </AgentMemoryView>
    ),
    onDelete: fn(),
    fields: (
      <>
        <ProfileSectionView
          avatarPicker={
            <AvatarPicker value="triangle-ff8a00-round" taken={[]} onValueChange={fn()} />
          }
        >
          <TextInputView
            id="agent-name"
            value="Dev"
            label="Name"
            hint="What you type after @ to address it."
            maxLength={40}
            placeholder="For example, Dev"
            onValueChange={fn()}
            onBlur={fn()}
            onEnter={fn()}
          />
        </ProfileSectionView>
        <InstructionsSectionView>
          <TextInputView
            id="agent-instructions"
            value="Run the tests before you say it’s done."
            label="Instructions"
            hiddenLabel
            multiline={{ rows: 4 }}
            maxLength={4000}
            placeholder="How it works, what it should always or never do."
            onValueChange={fn()}
            onBlur={fn()}
            onEnter={fn()}
          />
        </InstructionsSectionView>
        <ModelSectionView>
          <EffortRowView
            value={null}
            levels={["low", "medium", "high"]}
            defaultLabel="Default"
            onValueChange={fn()}
          />
        </ModelSectionView>
        <ApprovalsSectionView alwaysAsk={false} disabled={false} onAlwaysAskChange={alwaysAsk} />
        <AvailabilitySectionView empty />
        <SkillsSectionView state="ready">
          <CheckListView
            label="Skills"
            checked={1}
            total={1}
            disabled={false}
            summary="All"
            onCheckAll={fn()}
          >
            <CheckListItemView
              id="skill-docs"
              label="Write docs"
              checked
              disabled={false}
              onCheckedChange={fn()}
            />
          </CheckListView>
        </SkillsSectionView>
        <ConnectorsSectionView empty />
      </>
    ),
  },
} satisfies Meta<typeof AgentSettingsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Page: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("switch", { name: "Always ask before acting" }));
    await expect(alwaysAsk).toHaveBeenCalledWith(true);
    await expect(canvas.getByRole("form", { name: "Dev settings" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Delete agent" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};

export const LoadingSkills: Story = {
  args: { saveStatus: "Saving…", fields: <SkillsSectionView state="loading" /> },
};

export const SkillsFailed: Story = {
  args: {
    fields: (
      <SkillsSectionView state="error">
        <SkillsError message="The local service didn’t answer." onRetry={fn()} />
      </SkillsSectionView>
    ),
  },
};

export const NoSkills: Story = {
  args: {
    fields: (
      <>
        <SkillsSectionView state="empty" />
        <ApprovalsSectionView alwaysAsk disabled={false} onAlwaysAskChange={fn()} />
      </>
    ),
  },
};

export const NotFound: Story = {
  render: () => <AgentNotFound />,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Agent not found" })).toBeVisible();
  },
};
