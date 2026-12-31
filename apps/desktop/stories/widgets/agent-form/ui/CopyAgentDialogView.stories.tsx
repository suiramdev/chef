import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  CheckFailedView,
  CheckingView,
  CopiedView,
  CopyAgentDialogView,
  CopyAgentItemView,
  CopyContentsView,
  CopyFormView,
  LeftOutView,
  TargetFieldView,
  TargetOption,
} from "../../../../src/renderer/widgets/agent-form/ui/CopyAgentDialogView";
import { TextInputView } from "../../../../src/renderer/widgets/agent-form/ui/TextInputView";

const pick = fn();
const copy = fn();
const retry = fn();
const open = fn();
const archive = fn();

const fields = (
  <>
    <TargetFieldView id="copy-target" value="kitchen" name="Kitchen" onValueChange={pick}>
      <TargetOption value="kitchen" name="Kitchen" status="Connected" />
      <TargetOption value="cellar" name="Cellar" status="Connected" />
      <TargetOption value="attic" name="Attic" status="Offline" disabled />
    </TargetFieldView>
    <TextInputView
      id="copy-name"
      label="Name"
      value="Dev"
      maxLength={40}
      placeholder="For example, Dev"
      onValueChange={fn()}
    />
  </>
);

const meta = {
  title: "Agents/Copy agent dialog",
  component: CopyAgentDialogView,
  subcomponents: { CopyAgentItemView },
  argTypes: { open: { control: false } },
  args: {
    open: true,
    title: "Copy Dev to a server",
    description: "The two agents are independent: later changes to one don’t reach the other.",
    onClose: fn(),
    children: (
      <CopyFormView busy={false} ready onCancel={fn()} onCopy={copy}>
        {fields}
        <CopyContentsView source="This computer" memories={3} />
        <LeftOutView
          server="Kitchen"
          model="anthropic/claude-opus"
          skills="deploy, release-notes"
          connectors="linear"
          memories="Over 64 KB: 2025-01-31-meeting-notes.md."
        />
      </CopyFormView>
    ),
  },
} satisfies Meta<typeof CopyAgentDialogView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async () => {
    await expect(await screen.findByText(/3 memory files/)).toBeInTheDocument();
    await expect(screen.getByRole("list", { name: "Missing on Kitchen" })).toHaveTextContent(
      "Skills: deploy, release-notes",
    );

    await userEvent.click(screen.getByRole("combobox", { name: "Copy to" }));
    await expect(await screen.findByRole("option", { name: /^Attic/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await userEvent.click(screen.getByRole("option", { name: /^Cellar/ }));
    await expect(pick).toHaveBeenCalledWith("cellar");
    await userEvent.click(screen.getByRole("button", { name: "Copy agent" }));
    await expect(copy).toHaveBeenCalledOnce();
  },
};

export const Checking: Story = {
  args: {
    children: (
      <CopyFormView busy={false} ready={false} onCancel={fn()} onCopy={fn()}>
        {fields}
        <CopyContentsView source="This computer" />
        <CheckingView server="Kitchen" />
      </CopyFormView>
    ),
  },
  play: async () => {
    await expect(await screen.findByRole("button", { name: "Copy agent" })).toBeDisabled();
  },
};

export const CheckFailed: Story = {
  args: {
    children: (
      <CopyFormView busy={false} ready={false} onCancel={fn()} onCopy={fn()}>
        {fields}
        <CheckFailedView message="Kitchen isn’t responding." onRetry={retry} />
      </CopyFormView>
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await expect(retry).toHaveBeenCalledOnce();
  },
};

export const Failed: Story = {
  args: {
    children: (
      <CopyFormView busy={false} ready failure="Kitchen is offline." onCancel={fn()} onCopy={fn()}>
        {fields}
        <CopyContentsView source="This computer" memories={0} />
      </CopyFormView>
    ),
  },
};

export const Copied: Story = {
  args: {
    title: "Dev is on Kitchen",
    description:
      "Archiving the original removes it from your agents on This computer. Its missions stay, without an owner.",
    children: (
      <CopiedView
        name="Dev"
        opens
        archived={false}
        archiving={false}
        onOpen={open}
        onArchive={archive}
        onDone={fn()}
      />
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Archive original" }));
    await expect(archive).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "Open Dev" }));
    await expect(open).toHaveBeenCalledOnce();
  },
};
