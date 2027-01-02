import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  FindingActionsView,
  FindingDetailsView,
  FindingRowView,
  FindingStatusView,
  LineFindingView,
  SendToAgentView,
} from "../../../../src/renderer/pages/contributions/ui/FindingView";
import { PersonAvatar } from "../../../../src/renderer/pages/contributions/ui/item-parts";
import { AgentOptionView } from "../../../../src/renderer/pages/contributions/ui/StartMissionView";

const sendToLead = fn();
const fix = fn();
const comment = fn();
const dismiss = fn();

const sendMenu = (
  <SendToAgentView what="this finding and the pull request">
    <AgentOptionView
      name="Lead"
      title="Team lead"
      icon={<PersonAvatar name="Lead" />}
      onSelect={sendToLead}
    />
  </SendToAgentView>
);

const meta = {
  title: "Contributions/Finding",
  component: FindingRowView,
  decorators: [
    (Story) => (
      <ul className="w-2xl max-w-full rounded-container border">
        <Story />
      </ul>
    ),
  ],
  args: {
    severity: "major",
    title: "Choosing System doesn’t update the page until a reload",
    place: "src/settings/ThemeSetting.tsx:23",
    status: <FindingStatusView>Confirmed</FindingStatusView>,
    open: true,
    selected: false,
    children: (
      <>
        <FindingDetailsView
          problem="`choose` skips `apply` when the choice is System."
          suggestion="Call `apply(next)` for every choice."
          evidence={'$ rg -n "apply" src\nsrc/theme.ts:18: apply(initialTheme())'}
        />
        <FindingActionsView
          title="Choosing System doesn’t update the page until a reload"
          sendMenu={sendMenu}
          forgeName="GitHub"
          onFix={fix}
          onComment={comment}
          onDismiss={dismiss}
        />
      </>
    ),
    onOpenChange: fn(),
    onSelectedChange: fn(),
    onShowPlace: fn(),
  },
} satisfies Meta<typeof FindingRowView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fix in a mission" }));
    await expect(fix).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Comment on GitHub…" }));
    await expect(comment).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss…" }));
    await expect(dismiss).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("checkbox"));
    await expect(args.onSelectedChange).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: /^Show src.* in Files$/ }));
    await expect(args.onShowPlace).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Send to an agent" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Lead/ }));
    await expect(sendToLead).toHaveBeenCalledOnce();
  },
};

export const Closed: Story = {
  args: { open: false },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { expanded: false }));
    await expect(args.onOpenChange).toHaveBeenCalledWith(true);
  },
};

export const Fixed: Story = {
  args: {
    open: false,
    closed: true,
    onSelectedChange: undefined,
    status: <FindingStatusView done>Fixed in 9c2e1f0</FindingStatusView>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("checkbox")).not.toBeInTheDocument();
  },
};

export const Dismissed: Story = {
  args: {
    severity: "minor",
    closed: true,
    onSelectedChange: undefined,
    status: <FindingStatusView>Dismissed: we dropped Safari 13</FindingStatusView>,
    children: (
      <FindingDetailsView
        problem="`addEventListener` is missing in Safari 13."
        suggestion="Fall back to `addListener`."
        rule="Support the last two versions of each browser."
        unverifiedReason="No Safari 13 here."
        dismissedReason="We dropped Safari 13."
      />
    ),
  },
};

export const InMission: Story = {
  args: {
    severity: "blocker",
    onSelectedChange: undefined,
    status: <FindingStatusView>Being fixed in a mission</FindingStatusView>,
    children: (
      <FindingActionsView
        title="Choosing System doesn’t update the page until a reload"
        missionId="apply-system"
        sendMenu={sendMenu}
        forgeName="GitHub"
      />
    ),
  },
};

export const OnItsLine: Story = {
  render: () => (
    <li>
      <LineFindingView
        agent="Reviewer"
        agentIcon={<PersonAvatar name="Reviewer" />}
        severity="major"
        title="Choosing System doesn’t update the page until a reload"
        status={<FindingStatusView>Not checked</FindingStatusView>}
      >
        <FindingDetailsView
          problem="`choose` skips `apply` when the choice is System."
          suggestion="Call `apply(next)` for every choice."
        />
      </LineFindingView>
    </li>
  ),
};
