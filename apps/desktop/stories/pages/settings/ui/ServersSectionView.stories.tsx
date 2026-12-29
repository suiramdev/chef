import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent } from "storybook/test";

import { ServerRowView } from "../../../../src/renderer/pages/settings/ui/ServerRowView";
import {
  ServerList,
  ServersLoading,
  ServersSectionView,
} from "../../../../src/renderer/pages/settings/ui/ServersSectionView";

const meta = {
  title: "Settings/Servers section",
  component: ServersSectionView,
  args: {
    onAdd: fn(),
    children: (
      <ServerList>
        <ServerRowView
          name="MacBook Pro"
          editableName="MacBook Pro"
          local
          tone="online"
          details={["Connected", "2 missions"]}
          fix={null}
          enabled
          hasAddress={false}
          working={false}
          rename={async () => {}}
          remove={async () => {}}
          onRetry={fn()}
          onPairAgain={fn()}
          onEnabledChange={fn()}
          onCopyAddress={fn()}
        />
        <ServerRowView
          name="Studio"
          editableName="Studio"
          local={false}
          tone="offline"
          details={["Turned off", "Still paired"]}
          fix="turn-on"
          enabled={false}
          hasAddress
          working={false}
          rename={async () => {}}
          remove={async () => {}}
          onRetry={fn()}
          onPairAgain={fn()}
          onEnabledChange={fn()}
          onCopyAddress={fn()}
        />
      </ServerList>
    ),
  },
} satisfies Meta<typeof ServersSectionView>;

export default meta;

type Story = StoryObj<typeof meta>;

export const TwoServers: Story = {
  play: async ({ args, canvas }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(canvas.getByRole("button", { name: "Add server" }));
    await expect(args.onAdd).toHaveBeenCalledOnce();
  },
};

export const Loading: Story = {
  args: { children: <ServersLoading /> },
};
