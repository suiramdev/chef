import { SortableList } from "@chef/ui/components/sortable-list";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";

import {
  AccountRowView,
  ProviderAccountsView,
  ProviderGroup,
  RemoveAccountDialog,
} from "../../../../src/renderer/pages/settings/ui/ProviderAccountsView";
import { UsageMeter } from "../../../../src/renderer/pages/settings/ui/UsageMeter";

const pause = fn();
const signIn = fn();
const remove = fn();
const addAnother = fn();

const usage = (
  <>
    <UsageMeter label="5 hours" usedPercent={42} status="allowed" resetsAt={null} now={0} />
    <UsageMeter label="Week" usedPercent={86} status="warning" resetsAt={null} now={0} />
  </>
);

const meta = {
  title: "Settings/Provider accounts",
  component: ProviderAccountsView,
  args: {
    updated: "Updated just now",
    refreshing: false,
    onRefresh: fn(),
    children: (
      <>
        <ProviderGroup
          providerId="anthropic"
          name="Anthropic"
          accounts={2}
          source="Configured"
          onAdd={addAnother}
        >
          <SortableList
            aria-label="Anthropic accounts"
            ids={["Personal", "Work"]}
            itemLabel={(name) => name}
            onReorder={async () => {}}
          >
            {(name, handle, index) => (
              <AccountRowView
                handle={handle}
                position={index + 1}
                name={name}
                detail="Claude Max"
                status={null}
                inUse={index === 0}
                paused={false}
                signedOut={false}
                apiKey={false}
                usage={usage}
                onSignIn={fn()}
                onUseFirst={index === 0 ? undefined : fn()}
                onRename={fn()}
                onPause={pause}
                onRemove={fn()}
              />
            )}
          </SortableList>
        </ProviderGroup>
        <ProviderGroup
          providerId="openai"
          name="OpenAI"
          accounts={0}
          source="OPENAI_API_KEY"
          onAdd={fn()}
        />
      </>
    ),
  },
} satisfies Meta<typeof ProviderAccountsView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoProviders: Story = {
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Refresh usage" }));
    await expect(args.onRefresh).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Add another Anthropic account" }));
    await expect(addAnother).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "More actions for Work" }));
    await expect(await screen.findByRole("menuitem", { name: "Use first" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Pause" }));
    await expect(pause).toHaveBeenCalledOnce();
  },
};

export const Refreshing: Story = { args: { updated: null, refreshing: true } };

export const SetOutsideChef: Story = {
  args: {
    children: (
      <ProviderGroup
        providerId="claude"
        name="Claude"
        accounts={0}
        source="Configured"
        usage={usage}
      />
    ),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("meter", { name: "Week quota" })).toBeVisible();
    await expect(canvas.queryByText(/An account you add here/)).not.toBeInTheDocument();
  },
};

export const NeedsAttention: Story = {
  args: {
    children: (
      <ProviderGroup providerId="openai" name="OpenAI" accounts={2} source="Configured">
        <AccountRowView
          handle={null}
          position={1}
          name="Work"
          detail="API key"
          status="Key rejected"
          inUse={false}
          paused={false}
          signedOut
          apiKey
          usage={null}
          onSignIn={signIn}
          onUseFirst={undefined}
          onRename={fn()}
          onPause={fn()}
          onRemove={fn()}
        />
        <AccountRowView
          handle={null}
          position={2}
          name="Personal"
          detail="ChatGPT Plus"
          status="Paused"
          inUse={false}
          paused
          signedOut={false}
          apiKey={false}
          usage={null}
          onSignIn={fn()}
          onUseFirst={fn()}
          onRename={fn()}
          onPause={fn()}
          onRemove={fn()}
        />
      </ProviderGroup>
    ),
  },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Enter a new key" }));
    await expect(signIn).toHaveBeenCalledOnce();
  },
};

export const Removing: Story = {
  args: {
    dialogs: (
      <RemoveAccountDialog
        open
        name="Work"
        apiKey={false}
        pending={false}
        onClose={fn()}
        onRemove={remove}
      />
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Remove account" }));
    await expect(remove).toHaveBeenCalledOnce();
  },
};
