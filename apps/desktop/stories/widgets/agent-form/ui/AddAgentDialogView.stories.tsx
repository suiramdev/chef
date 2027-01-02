import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent, waitFor } from "storybook/test";

import { SettingsCard } from "../../../../src/renderer/shared/ui/settings-card";
import {
  AddAgentDialogView,
  AlwaysAskRowView,
  EmptyChoicesView,
  FailedSkillsView,
  IdentityStepView,
  LoadingSkillsView,
} from "../../../../src/renderer/widgets/agent-form/ui/AddAgentDialogView";
import {
  AvatarOptions,
  RandomAvatarButton,
} from "../../../../src/renderer/widgets/agent-form/ui/AvatarPicker";
import { TextInputView } from "../../../../src/renderer/widgets/agent-form/ui/TextInputView";

const alwaysAsk = fn();

const meta = {
  title: "Agents/Add agent dialog",
  component: AddAgentDialogView,
  decorators: [
    (Story) => (
      <div onSubmit={(event) => event.preventDefault()}>
        <Story />
      </div>
    ),
  ],
  argTypes: { open: { control: false } },
  args: {
    open: true,
    step: 0,
    busy: false,
    customized: false,
    discarding: false,
    onLeave: fn(),
    onBack: fn(),
    onCreate: fn(),
    onSubmit: fn(),
    onDiscardingChange: fn(),
    onDiscard: fn(),
    children: (
      <IdentityStepView
        avatar="toque-fba634-crown"
        randomize={
          <RandomAvatarButton value="toque-fba634-crown" taken={[]} onValueChange={fn()} />
        }
        options={<AvatarOptions value="toque-fba634-crown" onValueChange={fn()} />}
      >
        <TextInputView
          id="new-agent-name"
          label="Name"
          hint="What you type after @ to address it."
          value=""
          maxLength={40}
          placeholder="For example, Dev"
          onValueChange={fn()}
        />
      </IdentityStepView>
    ),
  },
} satisfies Meta<typeof AddAgentDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Identity: Story = {
  play: async ({ args }) => {
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Name" })).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await expect(args.onSubmit).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(args.onLeave).toHaveBeenCalledOnce();
  },
};

export const Purpose: Story = {
  args: {
    step: 1,
    children: (
      <TextInputView
        id="new-agent-description"
        label="Description"
        value=""
        multiline={{ rows: 2 }}
        maxLength={500}
        placeholder="For example, Implements features and fixes bugs across the codebase."
        onValueChange={fn()}
      />
    ),
  },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Use defaults and add" }));
    await expect(args.onCreate).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await expect(args.onBack).toHaveBeenCalledOnce();
  },
};

export const Capabilities: Story = {
  args: {
    step: 2,
    children: (
      <>
        <SettingsCard>
          <AlwaysAskRowView
            id="new-agent-always-ask"
            checked={false}
            disabled={false}
            onCheckedChange={alwaysAsk}
          />
        </SettingsCard>
        <SettingsCard>
          <EmptyChoicesView>No projects yet. It will work in the ones you add.</EmptyChoicesView>
          <LoadingSkillsView />
          <FailedSkillsView message="The local service didn’t answer." onRetry={fn()} />
        </SettingsCard>
      </>
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("switch", { name: "Always ask before acting" }));

    await expect(alwaysAsk).toHaveBeenCalledWith(true);
  },
};

export const Adding: Story = {
  args: { step: 2, busy: true, children: null },
  play: async () => {
    const add = await screen.findByRole("button", { name: "Add agent" });

    await expect(add).toBeDisabled();
    await expect(add).toHaveAttribute("aria-busy", "true");
  },
};

export const Failed: Story = { args: { failure: "The local service didn’t answer." } };

export const Discarding: Story = {
  args: { discarding: true },
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await expect(args.onDiscard).toHaveBeenCalledOnce();
  },
};
