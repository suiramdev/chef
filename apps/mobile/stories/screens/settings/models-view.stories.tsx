import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, screen } from "storybook/test";

import {
  AccountRowView,
  AccountSheet,
  ModelsView,
  OrderedModelSheet,
  OrderedModelView,
  PolicyRowView,
  UsageView,
  UsageWindowView,
} from "../../../src/screens/settings/models-view";
import { Row } from "../../../src/ui/list";

const openModel = fn();
const move = fn();
const pause = fn();
const saveName = fn();

const meta = {
  title: "Screens/Settings/Models and accounts",
  component: ModelsView,
  args: {
    editable: true,
    models: [
      <OrderedModelView
        key="opus"
        provider="claude"
        name="Claude Opus 4.5"
        detail="Work account"
        effort="Auto"
        inUse
        usable
        onPress={openModel}
      />,
      <OrderedModelView
        key="gpt"
        provider="codex"
        name="GPT-5"
        detail="Used up until 18:00"
        effort="High"
        inUse={false}
        usable={false}
        onPress={fn()}
      />,
    ],
    accounts: [
      <AccountRowView
        key="work"
        provider="claude"
        name="Work"
        detail="Claude Code · Max plan"
        used={62.4}
        onPress={fn()}
      />,
      <AccountRowView
        key="personal"
        provider="codex"
        name="Personal"
        detail="Codex · Plus plan"
        state="used-up"
        used={100}
        onPress={fn()}
      />,
      <AccountRowView
        key="environment"
        provider="antigravity"
        name="Antigravity"
        detail="Set outside Chef. An account you add here is used instead."
      />,
    ],
    policies: [
      <PolicyRowView
        key="accounts"
        policy="switchAccounts"
        value
        editable
        onChange={async () => true}
      />,
      <PolicyRowView
        key="models"
        policy="switchModels"
        value={false}
        editable
        onChange={async () => true}
      />,
      <PolicyRowView key="billed" policy="billedLast" value editable onChange={async () => true} />,
    ],
    titleModel: "Same as first model",
    explorationModel: "Same as the agent",
    effortLimit: "High",
    picker: "6 of 14 models",
    onAddModel: fn(),
    onAddAccount: fn(),
    onRefreshUsage: fn(),
    onRetry: fn(),
    onTitleModel: fn(),
    onExplorationModel: fn(),
    onEffortLimit: fn(),
    onPicker: fn(),
  },
} satisfies Meta<typeof ModelsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Accounts: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Claude Opus/ }));
    await expect(openModel).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Refresh usage" }));
    await expect(args.onRefreshUsage).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Add an account" }));
    await expect(args.onAddAccount).toHaveBeenCalled();
  },
};

export const NothingSetUp: Story = {
  args: { models: undefined, accounts: undefined, firstModel: true, effortLimit: undefined },
};

export const NoAgentInstalled: Story = {
  args: {
    models: undefined,
    accounts: undefined,
    firstModel: true,
    noAgent: true,
    effortLimit: undefined,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/found no coding agent on this server/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Add an account" })).toBeNull();
  },
};

export const LoadingAccounts: Story = { args: { loading: true } };

export const AccountsFailed: Story = {
  args: { problem: "The server took too long to answer.", loading: true },
};

export const ReadOnly: Story = {
  args: {
    editable: false,
    onAddModel: undefined,
    models: (
      <OrderedModelView provider="claude" name="Claude Opus 4.5" effort="Auto" inUse usable />
    ),
  },
};

export const ModelOptions: Story = {
  args: {
    sheets: (
      <OrderedModelSheet
        open
        name="GPT-5"
        index={2}
        count={4}
        efforts={[
          <Row key="same" title="Same effort" onPress={fn()} />,
          <Row key="low" title="Low" onPress={fn()} />,
          <Row key="high" title="High" trail="check" onPress={fn()} />,
        ]}
        onMove={move}
        onRemove={fn()}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Move up" }));
    await expect(move).toHaveBeenCalledWith(1);
    await userEvent.click(screen.getByRole("button", { name: "Use first" }));
    await expect(move).toHaveBeenCalledWith(0);
  },
};

export const AccountOptions: Story = {
  args: {
    sheets: (
      <AccountSheet
        open
        account="Work"
        name="Work laptop"
        editable
        index={0}
        count={2}
        usage={
          <UsageView>
            <UsageWindowView label="5 hours" used={62.4} status="allowed" resets="18:00" />
            <UsageWindowView label="Weekly" used={94} status="warning" />
            <UsageWindowView
              label="Weekly (Opus)"
              used={null}
              status="reached"
              resets="Mon 18:00"
            />
          </UsageView>
        }
        onName={fn()}
        onSaveName={saveName}
        onMove={fn()}
        onSignIn={fn()}
        onPause={pause}
        onRemove={fn()}
        onClose={fn()}
      />
    ),
  },
  play: async ({ userEvent }) => {
    await userEvent.click(await screen.findByRole("button", { name: "Save name" }));
    await expect(saveName).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    await expect(pause).toHaveBeenCalled();
  },
};

export const SignedOutAccount: Story = {
  args: {
    sheets: (
      <AccountSheet
        open
        account="Work"
        name="Work"
        state="signed-out"
        method="api_key"
        editable
        index={0}
        count={1}
        onName={fn()}
        onSaveName={fn()}
        onMove={fn()}
        onSignIn={fn()}
        onPause={fn()}
        onRemove={fn()}
        onClose={fn()}
      />
    ),
  },
};
