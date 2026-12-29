import { ComposerEditor } from "@chef/ui/components/composer-editor";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import {
  AppliedView,
  AskAiActionsView,
  AskAiBarView,
  AskAiHintView,
} from "../../../../src/renderer/pages/drafts/ui/AskAiBarView";
import {
  PromptComposerView,
  PromptSubmitView,
} from "../../../../src/renderer/shared/ui/prompt-composer-view";

const undo = fn();
const close = fn();

function AskComposer({
  text,
  working = false,
  issue,
}: {
  text: string;
  working?: boolean;
  issue?: string;
}) {
  return (
    <PromptComposerView
      id="ask"
      formLabel="Ask AI about the draft"
      header={<AskAiHintView working={working} target="the draft" />}
      editor={
        <ComposerEditor
          id="ask-prompt"
          value={{ text, mentions: [] }}
          onChange={fn()}
          busy={working}
          placeholder="What should change?"
          aria-label="Instruction"
        />
      }
      issue={issue}
      actions={null}
      end={
        <AskAiActionsView onClose={close}>
          <PromptSubmitView
            mode={working ? "stop" : "send"}
            label={working ? "Stop" : "Ask AI"}
            disabled={!working && !text}
            onStop={fn()}
          />
        </AskAiActionsView>
      }
      wave={working ? "working" : "idle"}
      dragging={false}
      hasRepositories
      suggesting={false}
      rephraseAvailable={false}
      status=""
      onSubmit={fn()}
      onPick={fn()}
    />
  );
}

const meta = {
  title: "Drafts/Ask AI bar",
  component: AskAiBarView,
  decorators: [
    (Story) => (
      <div className="w-2xl max-w-full">
        <Story />
      </div>
    ),
  ],
  args: {
    working: false,
    onStop: fn(),
    onClose: fn(),
    children: <AskComposer text="" />,
  },
} satisfies Meta<typeof AskAiBarView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getByRole("button", { name: "Ask AI" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: "Close" }));
    await expect(close).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
    await expect(args.onStop).not.toHaveBeenCalled();
  },
};

export const Working: Story = {
  args: { working: true, children: <AskComposer text="Cover the edge cases" working /> },
  play: async ({ args, canvas }) => {
    await expect(canvas.getByText("Working on the draft…")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Close" }));
    await userEvent.keyboard("{Escape}");
    await expect(args.onStop).toHaveBeenCalledOnce();
    await expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { children: <AskComposer text="Cover the edge cases" issue="No agent answered." /> },
};

export const Applied: Story = {
  args: {
    children: (
      <AppliedView
        instruction="Cover the edge cases"
        target="the draft"
        retitled
        onUndo={undo}
        onClose={fn()}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(
      "Applied “Cover the edge cases” to the draft and title",
    );

    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(undo).toHaveBeenCalledOnce();
  },
};
